import bundle from 'studio:bundle';
import { clamp, dimensions, maxBytes, newProject, parseProject, safeLink, serialize, workflows } from './project.mjs';
import { loadMedia, decodeAsset, importImage } from './media.mjs';
import { artwork } from './art.mjs';
import { mix } from './render.mjs';
import { createStage } from './stage.mjs';
import { timeline } from './timeline.mjs';
import { downloads } from './downloads.mjs';
import { workspace, WorkspaceError } from './files.mjs';
import { aiDialog } from './ai-dialog.mjs';
import { markup } from './view.mjs';

export function mount(host) {
  const own = new AbortController();
  const signal=own.signal;
  const files=host.storage ? workspace(host,signal) : null;
  const element=document.createElement('section');
  element.className='window-content motion-studio';
  element.setAttribute('aria-label','Motion Studio');
  const shadow=element.attachShadow({mode:'open'});
  const style=document.createElement('style');
  style.textContent=bundle.css+'\n'+bundle.stageStyle;
  const root=document.createElement('div');
  root.style.display='contents';
  root.innerHTML=markup(!!files);
  shadow.append(style,root);
  const find=s=>root.querySelector(s);
  const all=s=>[...root.querySelectorAll(s)];
  const cmd=name=>find(`[data-cmd="${name}"]`);
  const on=(name,fn)=>{ cmd(name).onclick=fn; };
  const shell=find('.shell'), inspector=find('.inspector'), library=find('.library');
  const board=find('.artboard'), area=find('.workspace');
  const output=find('[role=status]'), menu=find('[data-menu]');
  const preview=find('[data-preview]'), guide=find('[data-help]');
  const source=find('[data-source]'), sourceError=find('[data-source-error]');
  const upload=find('[data-open-image]'), load=find('[data-open-project]');
  const subscriptions=new Set();
  let state={p:newProject(),image:null}, saved=state, binding=null, savedName='New project';
  let ai, plates, stage, tracks, player, zoom=null, timer, observer;
  let revision=0, busy=true, paused=false, typing='', sourceDirty=false;
  const past=[], future=[];
  const exporter=downloads(root,host,bundle,signal,notify,check);
  const dirty=()=>saved!==state || sourceDirty;
  const pending=()=>busy || exporter.pending || !!ai?.pending;
  const snapshot=()=>({revision,dirty:dirty(),pending:pending()});
  function check() { signal.throwIfAborted(); files?.check(); }
  function notify() {
    if (signal.aborted) return;
    revision++;
    element.setAttribute('aria-busy',String(pending()));
    find('[data-state]').textContent=dirty()?'Unsaved changes':savedName;
    cmd('undo').disabled=!past.length || sourceDirty;
    cmd('redo').disabled=!future.length || sourceDirty;
    for(const subscriber of subscriptions) subscriber();
  }
  function toast(message, error=false) {
    clearTimeout(timer);
    output.classList.toggle('error',error);
    output.hidden=false;
    output.textContent=message;
    timer=setTimeout(()=>{output.hidden=true;},error?7000:3200);
  }
  function report(error) {
    if (signal.aborted || error?.name==='AbortError') return;
    const internal = error instanceof WorkspaceError || /^(Choose |Use |The |Enter |Project |Check |Unknown |Missing |This |Apply |Save |File |Cannot )/.test(error.message);
    toast(internal ? error.message : 'Could not finish the operation. Your current draft is still here.', true);
  }
  async function operate(fn) {
    if (pending() || paused || signal.aborted) return;
    try {
      check();
      busy=true;
      shell.inert=true;
      stage.pause();
      notify();
      await fn();
    } catch (error) { report(error); }
    finally {
      busy=false;
      shell.inert=paused;
      notify();
    }
  }
  function discard() {
    if (!dirty()) return true;
    const text='Discard unsaved changes to this project?';
    return host.ui?.confirm ? host.ui.confirm(text,{title:'Unsaved changes',confirmLabel:'Discard',danger:true,signal})
      : window.confirm(text);
  }
  function verifySource() { if (sourceDirty) throw Error('Apply or reset the JSON edits first.'); }
  function fit() {
    if (!stage || !area.clientWidth) return;
    const [w,h]=dimensions(state.p.size);
    const padding=getComputedStyle(find('.mat'));
    const maxWidth=area.clientWidth-2*parseFloat(padding.paddingLeft);
    const maxHeight=area.clientHeight-2*parseFloat(padding.paddingTop);
    const factor=zoom ?? Math.max(.08,Math.min(1,maxWidth/w,maxHeight/h));
    board.style.width=`${Math.round(factor*w)}px`;
    cmd('fit').textContent=Math.round(factor*100)+'%';
    cmd('fit').dataset.factor=String(factor);
    cmd('fit').setAttribute('aria-label',cmd('fit').textContent+' · Fit to canvas');
  }
  function panel(which='') {
    const previous=shell.dataset.panel;
    const drawer=which && ((which==='templates' && element.clientWidth<=1040) ||
        (which==='inspector' && element.clientWidth<=800));
    shell.dataset.panel=drawer?which:'';
    find('.shade').hidden=!drawer;
    for (const panel of [library,inspector,find('header'),find('main'),find('.timeline')]) {
      panel.inert=!!drawer && panel!==(which==='templates'?library:inspector);
    }
    if (previous !== shell.dataset.panel) {
      const opened=which==='templates'?library:inspector;
      const target=drawer ? opened.querySelector('.close-panel') : cmd(previous);
      target?.focus({preventScroll:true});
    }
  }
  const sourceText=()=>JSON.stringify({...state.p,asset:state.p.asset ? {name:state.p.asset.name} : null},null,2);
  function changeTab(tab,show=true) {
    if (tab!=='source' && sourceDirty) {
      toast('Apply or reset the JSON edits first.',true);
      return;
    }
    if (tab!==shell.dataset.tab) inspector.scrollTop=0;
    shell.dataset.tab=tab;
    for (const button of all('nav [data-tab]')) button.setAttribute('aria-pressed',String(tab===button.dataset.tab));
    for (const pane of all('[data-pane]')) pane.hidden=pane.dataset.pane!==tab;
    if (show) panel('inspector');
    if (tab==='source' && !sourceDirty) source.value=sourceText();
  }
  function sync(seconds=stage.time) {
    const {p,image}=state;
    for (const field of all('[data-field]')) {
      const k=field.dataset.field;
      if (field.value!==String(p[k])) field.value=p[k];
      const out=find(`[data-out="${k}"]`);
      if (out) out.textContent=field.type==='color'?p[k].toUpperCase():p[k]+(k==='duration'?' s':'%');
    }
    find('[data-field=name]').style.width=clamp(p.name.length+2,5,26)+'ch';
    const invalid=!!(p.url&&!safeLink(p.url));
    find('[data-field=url]').setAttribute('aria-invalid',String(invalid));
    find('[data-url-error]').hidden=!invalid;
    find('[data-local-link]').hidden=!!p.url;
    find('[data-caption]').hidden=dimensions(p.size)[1]===600 || p.size==='970x250';
    for(const b of all('[data-template]')) b.setAttribute('aria-current',String(b.dataset.template===p.template));
    find('.asset-label').hidden=!p.asset;
    find('.asset-label span').textContent=p.asset?.name ?? '';
    if (!sourceDirty && shell.dataset.tab==='source') source.value=sourceText();
    tracks.render(p);
    stage.set(p,image,seconds);
    fit();
    notify();
  }
  function finish() { typing=''; }
  function edit(changes, group='', seconds, image=state.image) {
    if (busy || paused || sourceDirty || signal.aborted) return;
    const p={...state.p,...changes};
    if(Object.keys(changes).every(k=>Object.is(p[k],state.p[k]))) return;
    if (!group || typing!==group) {
      past.push(state);
      // Keep a bounded history even if every edit brings in a new photograph.
      while(past.length>60 || new Set(past.map(x=>x.image).filter(Boolean)).size>6) past.shift();
    }
    typing=group;
    future.length=0;
    const before=state.p;
    state={p,image};
    if (before.size!==p.size) zoom=null;
    sync(seconds ?? stage.time/before.duration*p.duration);
  }
  function history(from,to) {
    if(!from.length || sourceDirty || pending() || paused) return;
    finish();
    to.push(state);
    state=from.pop();
    zoom=null;
    sync();
  }
  function replace(project,image,file=null,origin='New project',unsaved=false) {
    check();
    state={p:project,image};
    binding=file;
    files?.bind(file);
    saved=unsaved?null:state;
    savedName=origin;
    sourceDirty=false;
    sourceError.textContent='';
    finish();
    past.length=future.length=0;
    zoom=null;
    panel();
    changeTab('design',false);
    sync(project.template==='solar'?project.duration*.72:project.keys[1][0]*project.duration);
  }
  function save(as=false) {
    operate(async()=>{
      verifySource();
      serialize(state.p);
      if (!files) {
        exporter.save(state.p);
        savedName='Downloaded';
        saved=state;
        toast('Project downloaded. Reopen it from your device.');
      } else {
        const next=await files.save(state.p,as?null:binding);
        check();
        if (!next) return;
        binding=next;
        files.bind(next);
        saved=state;
        savedName='Saved in My Files';
        toast('Saved in My Files · '+next.path);
      }
    });
  }
  function open(local) {
    operate(async()=>{
      if (!await discard()) return;
      check();
      if (local && local.size>maxBytes) throw Error('Project exceeds 2 MiB.');
      const item=local ? {project:parseProject(await local.arrayBuffer())} : await files.open('project');
      check();
      if (!item) return;
      const image=await decodeAsset(item.project.asset);
      replace(item.project,image,item.binding,local?'Opened from device':'Saved in My Files');
      toast('Opened '+item.project.name);
    });
  }
  function addImage(file) {
    operate(async()=>{
      verifySource();
      const input=file || await files.open('image');
      check();
      if (!input) return;
      const {asset,image}=await importImage(input);
      check();
      busy=false;
      edit({asset,x:0,y:0,scale:100},'',undefined,image);
      panel();
      toast('Image added. Click to animate it, or drag to move.');
    });
  }
  function showPreview() {
    try {
      verifySource();
      serialize(state.p);
      stage.pause();
      const [w,h]=dimensions(state.p.size);
      const root=find('[data-player]');
      root.style.width=Math.max(70,Math.min(w,innerWidth-98,(innerHeight-190)*w/h))+'px';
      player=createStage(root,plates);
      const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
      player.set(state.p,state.image,reduced?state.p.duration:0);
      preview.showModal();
      if(!reduced) player.play();
    } catch(error) { report(error); }
  }
  function thumbnails() {
    for (const b of all('[data-template]')) {
      const canvas=b.querySelector('canvas');
      const p=newProject(b.dataset.template);
      const w=canvas.width=400,h=canvas.height=206;
      const c=canvas.getContext('2d');
      const gradient=c.createLinearGradient(0,0,w,h);
      gradient.addColorStop(0,mix(p.paper,'#ffffff',.42));
      gradient.addColorStop(1,mix(p.paper,p.accent,.12));
      c.fillStyle=gradient; c.fillRect(0,0,w,h);
      if (p.template==='cardboard') {
        c.fillStyle=p.ink+'13';
        for(let i=0;i<w;i+=24) c.fillRect(i,0,1,h);
        for(let i=0;i<h;i+=24) c.fillRect(0,i,w,1);
      } else {
        c.fillStyle='#ffffff52';
        c.beginPath();c.arc(w/2,h/2,98,0,Math.PI*2);c.fill();
      }
      artwork(c,p,plates,null,[15,6,w-30,h-12],p.template==='solar'?.84:p.template==='speaker'?.35:0,false);
    }
  }
  function events() {
    for (const b of all('[data-template]')) b.onclick=()=>operate(async()=>{
      if(await discard()) replace(newProject(b.dataset.template,state.p.size),null);
    });
    for (const field of all('[data-field]')) {
      field.oninput=()=>{
        if (sourceDirty) {
          field.value=state.p[field.dataset.field];
          toast('Apply or reset the JSON edits first.',true);
          return;
        }
        const key=field.dataset.field;
        edit({[key]:field.type==='range'?Number(field.value):field.value},key);
      };
      field.onchange=field.onblur=finish;
    }
    for(const b of all('nav [data-tab]')) b.onclick=()=>changeTab(b.dataset.tab);
    source.oninput=()=>{
      sourceDirty=source.value!==sourceText();
      sourceError.textContent='';
      notify();
    };
    on('apply',()=>{
      try {
        const candidate=JSON.parse(source.value);
        if (JSON.stringify(candidate?.asset)!==JSON.stringify(state.p.asset?{name:state.p.asset.name}:null))
          throw Error('Change artwork with Import image.');
        const next=parseProject(JSON.stringify({...candidate,asset:state.p.asset}));
        sourceDirty=false;
        edit(next);
        source.value=sourceText();
        sourceError.textContent='';
        notify();
        toast('JSON applied');
      } catch (error) { sourceError.textContent=error instanceof SyntaxError?'Check the JSON syntax.':error.message; }
    });
    on('revert',()=>{sourceDirty=false;source.value=sourceText();sourceError.textContent='';notify();});
    on('undo',()=>history(past,future));
    on('redo',()=>history(future,past));
    on('templates',()=>panel('templates'));
    on('inspector',()=>changeTab(shell.dataset.tab));
    on('design-tab',()=>changeTab('design'));
    on('motion-tab',()=>changeTab('motion'));
    on('reset-art',()=>edit({scale:100,x:0,y:0}));
    on('open',()=>{menu.hidden=!menu.hidden;cmd('open').setAttribute('aria-expanded',String(!menu.hidden));});
    cmd('open').setAttribute('aria-expanded','false');
    cmd('open').setAttribute('aria-haspopup','true');
    const closeMenu=()=>{ menu.hidden=true;cmd('open').setAttribute('aria-expanded','false'); };
    root.addEventListener('click',e=>{
      const action=e.target.closest('[data-cmd]')?.dataset.cmd;
      if(action!=='open') closeMenu();
      if(action==='hide') panel();
      if(action==='close') {
        const dialog=e.target.closest('dialog');
        if(dialog.hasAttribute('data-export') && exporter.pending) exporter.stop();
        else dialog.close();
      }
    });
    root.addEventListener('focusin',e=>{if(!e.target.closest('.file-menu')) closeMenu();});
    on('local-open',()=>load.click());
    load.onchange=()=>{ if (load.files[0]) open(load.files[0]); load.value=''; };
    if (files) {
      on('workspace-open',()=>open());
      on('workspace-image',()=>addImage());
      on('save-as',()=>save(true));
    }
    on('image',()=>upload.click());
    upload.onchange=()=>{ if(upload.files[0]) addImage(upload.files[0]); upload.value=''; };
    on('remove-image',()=>{
      edit({asset:null,x:0,y:0,scale:100},'',undefined,null);
    });
    root.ondragover=e=>{
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      cmd('image').classList.add('drag');
    };
    root.ondragleave=()=>cmd('image').classList.remove('drag');
    root.ondrop=e=>{
      e.preventDefault(); cmd('image').classList.remove('drag');
      const file=e.dataTransfer.files[0];
      if(!file || find('dialog[open]')) return;
      if (file.name.toLowerCase().endsWith('.json')) open(file); else addImage(file);
    };
    on('save',()=>save());
    on('download',()=>{
      try {
        verifySource();
        exporter.save(state.p);
        toast('Downloaded a project copy.');
      } catch(error){report(error);}
    });
    ai=aiDialog(root,host,plates,{signal,check,notify,dirty,
      keep:()=>exporter.save(state.p),
      accept:project=>{
        check();
        replace(project,null,null,'New project',true);
        toast('New animation ready. Save to keep a copy.');
        cmd('play').focus();
      },
    });
    on('ai',()=>{
      try {
        verifySource();
        check();
        stage.pause();
        ai.open(state.p);
      } catch(error) { report(error); }
    });
    on('preview',showPreview);
    preview.onclose=()=>{player?.dispose();player=null;};
    on('preview-replay',()=>player.play(true));
    on('help',()=>{panel();guide.showModal();});
    on('export',()=>{
      try {
        verifySource();
        stage.pause();
        exporter.open(state.p,plates,state.image,stage.pose);
      } catch(error){report(error);}
    });
    on('zoom-in',()=>{ zoom=clamp(+cmd('fit').dataset.factor*1.2,.1,3); fit(); });
    on('zoom-out',()=>{ zoom=clamp(+cmd('fit').dataset.factor/1.2,.1,3); fit(); });
    on('fit',()=>{ zoom=null;fit(); });
    root.addEventListener('keydown',e=>{
      if (e.defaultPrevented || e.isComposing || find('dialog[open]')) return;
      const key=e.key.toLowerCase();
      if (key==='escape' && (shell.dataset.panel || !menu.hidden)) {
        e.stopPropagation();
        e.preventDefault();
        if (!menu.hidden) cmd('open').focus();
        closeMenu();panel();return;
      }
      const modifier=e.ctrlKey || e.metaKey;
      if (modifier && key==='s') {e.preventDefault();save(e.shiftKey);return;}
      if (e.target.matches('textarea,input,select')) return;
      if (modifier && ['z','y'].includes(key)) {
        e.preventDefault();
        if (key==='y'||e.shiftKey) history(future,past);
        else history(past,future);
      }
      if (key===' ' && !e.target.closest('button,a') && !e.repeat) {
        e.preventDefault();cmd('play').click();
      }
    });
  }

  async function init() {
    shell.inert=true;
    plates=await loadMedia(bundle.media);
    check();
    stage=createStage(find('[data-stage]'),plates,info=>tracks.tick(info),(x,y,done)=>{
      edit({x:clamp(Math.round(x),-40,40),y:clamp(Math.round(y),-40,40)},'move');
      if (done) finish();
    });
    tracks=timeline(root,stage,{get:()=>state.p,edit,finish,inspect:()=>changeTab('motion',false),alert:msg=>toast(msg,true)});
    thumbnails();
    events();
    observer=new ResizeObserver(()=>{
      if (shell.dataset.panel) panel(shell.dataset.panel);
      fit();
    });
    observer.observe(area);
    shell.tabIndex=-1;
    let selected, image, openError;
    if (files && host.w?.launchContext) {
      try {
        selected=await files.launch();
        image=await decodeAsset(selected.project.asset);
      } catch (error) { selected=null; openError=error; }
    }
    check();
    busy=false;
    shell.inert=false;
    const phone=element.clientWidth>0 && element.clientWidth<540 && element.clientHeight>610;
    if (selected) replace(selected.project,image,selected.binding,'Saved in My Files');
    else replace(phone ? newProject('cardboard','300x600') : state.p,null);
    if (openError) report(openError instanceof WorkspaceError ? openError :
      new WorkspaceError('Cannot open that file. The template is a new project.'));
    element.dataset.ready='true';
  }

  function dispose() {
    if(signal.aborted) return;
    own.abort();
    observer?.disconnect();
    clearTimeout(timer);
    stage?.dispose();
    player?.dispose();
    subscriptions.clear();
    past.length=future.length=0;
    state=saved=plates=binding=null;
    shadow.replaceChildren();
  }
  host.signal?.addEventListener('abort',dispose,{once:true});
  return {
    element,
    ready:init().catch(error=>{
      if (!signal.aborted) {
        busy=false;
        root.textContent='Could not load Motion Studio. Reopen it to retry.';
        throw error;
      }
    }),
    focus() { if(!signal.aborted) shell.focus({preventScroll:true}); },
    inspect() { return {...snapshot(), size:state?.p.size, template:state?.p.template}; },
    requestClose() { return !pending() && discard(); },
    lifecycle:{
      snapshot,
      subscribe(callback) { subscriptions.add(callback); return ()=>subscriptions.delete(callback); },
      quiesce() {
        if (pending() || paused) throw Error('Finish the current operation first.');
        paused=true;
        stage.pause();
        shell.inert=true;
        return {release() {paused=false;if (!signal.aborted) shell.inert=false;}};
      },
    },
    dispose,
  };
}
