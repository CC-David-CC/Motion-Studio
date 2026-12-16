import { icon } from './icons.mjs';
import { createStage } from './stage.mjs';
import { sizes, workflows, dimensions, validate } from './project.mjs';
import { checkOptions, designPrompt, models, projectFromAI } from './creative.mjs';

export const examples = {
  'Architecture':'Pine House builds sustainable cabins. Make a welcoming forest green ad inviting people to lift the roof.',
  'Audio':'Introduce Echo Mini, a violet pocket speaker. Invite listeners to see inside with a playful bounce.',
  'Solar':'Show how sunlight charges a battery for Sun Path. Use a warm golden background and a gentle reveal.',
};
const choices = entries => entries.map(([id,title])=>`<option value="${id}">${title}</option>`).join('');
export function aiMarkup() {
  return `<dialog data-ai aria-label="Create with AI">
    <div class="dialog-bar"><h2>${icon('spark',22)}Create with AI</h2>
      <button data-cmd="close" aria-label="Close AI dialog">${icon('close')}</button></div>
    <section data-unavailable hidden>
      <h2>Editing and exports work offline</h2>
      <p>AI needs a connection. Open the private AI launcher on your computer or use Motion Studio in a WebOS account with GPU access. You can still open a saved design or start with a template here.</p>
      <button class="outline" data-cmd="close">Back to templates</button>
    </section>
    <fieldset data-brief>
      <label>Describe your animation
        <textarea data-idea maxlength="500" rows="3" placeholder="A modern ad for Pine House, a sustainable architecture studio. Use forest green."></textarea>
      </label>
      <div class="ideas"><small>Try an idea</small>${Object.keys(examples).map(label=>`<button data-idea-example>${label}</button>`).join('')}</div>
      <div class="ai-choices">
        <label>Animation type<select data-genre><option value="auto">Choose for me</option>${choices(Object.entries(workflows).map(([key,item])=>[key,item.label]))}</select></label>
        <label>Canvas size<select data-dimensions>${choices(sizes.map(size=>[size,size.replace('x',' × ')]))}</select></label>
        <label>Duration<select data-seconds>${choices(Array.from({length:9},(_,i)=>[i+2,i+2+' seconds']))}</select></label>
        <label data-model-wrap>Model<select data-model>${choices(models.map(model=>[model,model.includes('49')?'llm-49 · GPU':'llm-60 · GPU']))}</select></label>
      </div>
      <p>AI writes the text and selects colors and motion for a house, speaker or solar illustration. Only your brief and design instructions go to the model.</p>
    </fieldset>
    <div data-result hidden>
      <div class="ai-mat"><div data-sample></div></div>
      <div class="preview-help"><span data-summary></span><button data-replay class="outline">${icon('undoAll',15)}Replay</button></div>
      <p data-usage></p>
    </div>
    <div data-running hidden><progress aria-label="Creating animation"></progress><p>Stopping the wait may still incur a charge.</p></div>
    <p data-notice></p>
    <p data-feedback role="status" aria-live="polite"></p>
    <div data-protect hidden>
      <h2>Keep your current work?</h2>
      <p>Opening the generated design will discard unsaved edits to your current project. You can download a copy first.</p>
      <button class="outline" data-keep>${icon('download',16)}Download current project</button>
    </div>
    <div class="dialog-actions">
      <button data-back>Cancel</button>
      <button data-generate class="primary">Generate</button>
      <button data-use class="primary" hidden>Edit animation</button>
    </div>
  </dialog>`;
}

const localErrors = {
  400:'Check your brief and animation settings.',
  401:'The local API credential was rejected. Restart with a valid key.',
  402:'There is not enough credit for this request.',
  403:'Open the private launcher for the current server session.',
  409:'A request is already running or has been submitted.',
  422:'The model returned an unusable design. This request may have been billed. Try a simpler brief.',
  429:'The service is busy. Check usage before trying again.',
  503:'The selected model is unavailable. Try the other model.',
};

export function aiDialog(root,host,plates,{signal,check,notify,dirty,keep,accept}) {
  const dialog=root.querySelector('[data-ai]');
  const find=key=>dialog.querySelector('[data-'+key+']');
  const idea=find('idea'), genre=find('genre'), size=find('dimensions'), seconds=find('seconds');
  const notice=find('notice'), message=find('feedback'), generate=find('generate'), use=find('use');
  const back=find('back'), brief=find('brief'), sample=find('sample'), model=find('model');
  const hosted=!!host.storage;
  const capable=hosted ? !!host.compute : !!host.localDesign;
  let controller, working=false, allowed=false, resume=false, draft, player, protecting=false, editing=false;
  // Users can go back to the last paid preview without another request.
  let prior;
  const input=()=>({template:genre.value,size:size.value,duration:+seconds.value});
  function feedback(label='',error=false) {
    message.classList.toggle('bad',error);
    message.textContent=label;
  }
  function draw() {
    const unavailable=!capable;
    find('unavailable').hidden=!unavailable;
    brief.hidden=unavailable || (!!draft && !editing) || protecting || resume;
    brief.disabled=working;
    find('model-wrap').hidden=hosted;
    find('protect').hidden=!protecting;
    find('result').hidden=!draft || protecting || working || editing;
    find('running').hidden=!working;
    notice.hidden=unavailable || protecting || working;
    back.parentElement.hidden=unavailable;
    back.textContent=working?'Stop waiting':protecting?'Back':editing?'Back to preview':draft?'Edit prompt':'Cancel';
    use.hidden=!draft || working || editing;
    use.textContent=protecting?'Discard and open':'Edit animation';
    generate.hidden=unavailable || working || protecting;
    generate.classList.toggle('primary',!draft || editing);
    generate.classList.toggle('outline',!!draft && !editing);
    generate.textContent=resume?'Check request':draft?'Regenerate':'Generate';
    generate.disabled=working || (!resume && (!allowed || !idea.value.trim()));
  }
  function clearPreview() {
    player?.dispose();
    player=null;
    draft=null;
    protecting=editing=false;
    prior=null;
  }
  function preview(p,detail) {
    clearPreview();
    draft=p;
    prior={...input(),idea:idea.value,model:model.value};
    const [w,h]=dimensions(p.size);
    sample.style.width=`min(100%,${w}px,${Math.round(34*w/h)}dvh)`;
    player=createStage(sample,plates);
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    player.set(p,null,reduced?p.duration:0);
    if (!reduced) player.play();
    find('summary').textContent=`${workflows[p.template].label} · ${w} × ${h} · ${p.duration}s`;
    find('usage').textContent=detail;
    dialog.scrollTop=0;
  }
  function stop() {
    guard.disconnect();
    controller?.abort();
    clearPreview();
    working=false;
    if (!signal.aborted) notify();
  }
  function close() {
    stop();
    dialog.close();
  }
  // A stopped wait leaves the signed request ID with WebOS. Only the display
  // choices are needed to interpret a later result, never the brief or file.
  const optionKey=id=>'motion-options:'+host.storage.workspaceOwner()+':'+id;
  async function quote(run) {
    if (!hosted) {
      allowed=true;
      notice.textContent='Metered KSU API · Each generation bills the account connected to this local server.';
    } else {
      allowed=false;
      notice.textContent='Checking your WebOS balance…';
      draw();
      try {
        const client=await host.compute('llm',run);
        run.throwIfAborted();
        check();
        resume=!!client.pending();
        if (resume) {
          notice.textContent='A request is pending. Check its status without paying again.';
        } else {
          const cost=await client.quote();
          run.throwIfAborted();
          check();
          notice.textContent=cost.canSubmit ? client.priceText(cost) :
            'KSU has paused AI generation. You can still edit a template, open a project and export a video.';
          allowed=cost.canSubmit && BigInt(cost.available)>=BigInt(cost.price);
        }
      } catch {
        if (run.aborted) return;
        notice.textContent='GPU service unavailable. Reopen this dialog to check again.';
      }
    }
    draw();
  }
  async function generateDraft() {
    if (working || generate.disabled || !dialog.open) return;
    const run=controller.signal;
    let client, id;
    working=true;
    player?.pause();
    feedback(resume?'Checking your request…':'Designing your animation…');
    draw();
    back.focus();
    notify();
    try {
      check();
      let p, detail;
      if (hosted) {
        client=await host.compute('llm',run);
        run.throwIfAborted();
        check();
        const progress=text=>{if(!run.aborted) feedback(text);};
        let settings, job;
        if (resume) {
          id=client.pending();
          if (!id) throw Error('No pending request.');
          // The stored dimensions also survive a reload within this WebOS tab.
          try { settings=checkOptions(JSON.parse(sessionStorage.getItem(optionKey(id)))); }
          catch { settings=input(); }
          genre.value=settings.template;
          size.value=settings.size;
          seconds.value=String(settings.duration);
          job=await client.resume(progress);
        } else {
          settings=input();
          const prompt=designPrompt({...settings,brief:idea.value});
          if (client.pending()) throw Error('Another request is pending.');
          const submission=client.submit({prompt},progress);
          id=client.pending();
          if (id) {
            try { sessionStorage.setItem(optionKey(id),JSON.stringify(settings)); }
            catch { /* A storage quota cannot cancel an already submitted job. */ }
          }
          job=await submission;
        }
        run.throwIfAborted();
        check();
        resume=false;
        p=projectFromAI(job.text,checkOptions(settings));
        detail='Generated with WebOS. See Ledger for this request.';
      } else {
        const response=await host.localDesign({...input(),brief:idea.value,model:model.value},run);
        run.throwIfAborted();
        check();
        p=validate(response.project);
        if (p.url || p.asset) throw Error('Unexpected content.');
        detail=`${model.selectedOptions[0].textContent}${response.counts.total_tokens ? ' · '+response.counts.total_tokens+' tokens' : ''}`;
      }
      feedback();
      preview(p,detail);
    } catch (error) {
      if (run.aborted) return;
      const msg=hosted
        ? (error.message==='Invalid animation design.' || error.message?.startsWith('Check ')
          ? 'The model returned an unusable design. Check Ledger before trying again.'
          : /^(The worker|The stored result|No job found|The request was declined|Sign in again)/.test(error.message)
            ? error.message : 'Could not confirm the result. Check the request or Ledger before generating again.')
        : localErrors[error.status] || 'No confirmed result. Check API usage before trying again.';
      feedback(msg,true);
    } finally {
      if (!run.aborted) {
        if (id && !client.pending()) sessionStorage.removeItem(optionKey(id));
        working=false;
        draw();
        notify();
        if (draft && !editing) use.focus();
        await quote(run);
      }
    }
  }
  idea.oninput=draw;
  for(const b of dialog.querySelectorAll('[data-idea-example]')) b.onclick=()=>{
    idea.value=examples[b.textContent];
    draw();
    idea.focus();
  };
  generate.onclick=generateDraft;
  find('replay').onclick=()=>player.play(true);
  find('keep').onclick=()=>{keep();feedback('Project copy downloaded.');};
  back.onclick=()=>{
    if (working || (!draft && !protecting)) return close();
    if (protecting) protecting=false;
    else if (editing) {
      idea.value=prior.idea;
      genre.value=prior.template;
      size.value=prior.size;
      seconds.value=String(prior.duration);
      model.value=prior.model;
      editing=false;
    } else {
      editing=true;
      player.pause();
    }
    feedback();
    draw();
    (editing?idea:use).focus();
  };
  use.onclick=()=>{
    if (dirty() && !protecting) {
      protecting=true;
      player.pause();
      draw();
      back.focus();
      return;
    }
    check();
    const p=draft;
    close();
    accept(p);
  };
  dialog.addEventListener('click',event=>{
    if (event.target.closest('[data-cmd=close]')) {
      event.stopPropagation();
      close();
    }
  });
  dialog.oncancel=e=>{e.preventDefault();close();};
  // A modal dialog escapes ancestor inertness. Dismiss it immediately if
  // WebOS revokes this window's preview admission.
  const guard=new MutationObserver(entries=>{
    if (entries.some(entry=>entry.target.inert)) close();
  });
  signal.addEventListener('abort',stop,{once:true});
  return {
    get pending(){ return working; },
    open(p) {
      const win=root.getRootNode().host.closest('.window');
      if (win?.inert) return;
      if (win) guard.observe(win,{attributes:true,attributeFilter:['inert']});
      controller=new AbortController();
      allowed=resume=false;
      size.value=p.size;
      seconds.value=String(Math.round(p.duration));
      feedback();
      draw();
      dialog.showModal();
      if (!brief.hidden) idea.focus();
      if (capable) quote(controller.signal);
    },
  };
}
