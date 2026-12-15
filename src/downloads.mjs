import { zipSync } from 'fflate';
import { filename, serialize, sizes, slug } from './project.mjs';
import { movie, snapshot, standalone } from './export.mjs';
import { formats } from './view.mjs';

export function downloads(root, host, bundle, signal, changed, check) {
  const dialog = root.querySelector('[data-export]');
  const find = s => dialog.querySelector(s);
  const options = find('.export-options'), batch = find('[data-batch]');
  const job = find('.export-job'), progress = find('progress');
  const cancel = find('[data-cmd=cancel]'), run = find('[data-cmd=render]');
  const title = find('[data-job-title]'), detail = find('[data-job-detail]');
  let controller, context, type='html';
  const urls = new Map();
  function release(url) {
    URL.revokeObjectURL(url);
    clearTimeout(urls.get(url));
    urls.delete(url);
  }
  function download(blob, name) {
    check();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download=name;
    link.href=url;
    urls.set(url,setTimeout(() => release(url),60_000));
    link.click();
  }
  function save(p) {
    download(new Blob([serialize(p)],{type:'application/json'}),filename(p,'json'));
  }
  function select(next) {
    if (controller) return;
    type = next;
    options.hidden = false;
    run.hidden = false;
    cancel.hidden = true;
    job.hidden = true;
    job.classList.remove('error');
    for (const b of dialog.querySelectorAll('[data-format]')) b.setAttribute('aria-pressed',String(b.dataset.format===next));
    batch.parentElement.hidden = next === 'json';
    const all = next !== 'json' && batch.value === 'all';
    run.querySelector('span').textContent = (next === 'mp4' ? 'Render ' : 'Download ') + (all ? '7 sizes' : next.toUpperCase());
  }
  function open(project,plates,image,pose) {
    serialize(project);
    context={project,plates,image,pose};
    batch.options[0].textContent='Current · '+project.size.replace('x',' × ')+' px';
    batch.value='one';
    select(type);
    dialog.showModal();
  }
  async function start() {
    if (controller || !context) return;
    const {project,plates,image,pose} = context;
    const all = type !== 'json' && batch.value === 'all';
    const queue = all ? sizes : [project.size];
    controller = new AbortController();
    const stopped = controller.signal;
    options.hidden=true;
    job.hidden=false;
    progress.hidden=false;
    run.hidden=true;
    cancel.hidden=false;
    cancel.disabled=false;
    cancel.textContent='Cancel export';
    changed();
    let result, name;
    const entries={};
    try {
      for (const [i,size] of queue.entries()) {
        const p = {...project,size};
        name=filename(p,type);
        title.textContent=`${formats[type][1]} · ${size.replace('x',' × ')}${all ? ' · '+(i+1)+'/7' : ''}`;
        const update = ({phase,done,count,bytes}) => {
          if (stopped.aborted) return;
          progress.value=100*(i+(phase === 'Encoding' ? .77 : .68*done/count))/queue.length;
          detail.textContent = phase==='Encoding' ? 'Encoding in this browser · '+(bytes/2**20).toFixed(1)+' MiB of frames'
            : `Drawing frame ${done} of ${count}`;
        };
        progress.value=i/queue.length*100;
        detail.textContent='Preparing file…';
        if (type === 'mp4') result=await movie(p,plates,image,host.tools?.createFFmpeg?.bind(host.tools),stopped,update);
        else if (type === 'png') result=await snapshot(p,plates,image,pose,true);
        else if (type === 'html') result=standalone(p,bundle);
        else result=new Blob([serialize(p)],{type:'application/json'});
        stopped.throwIfAborted();
        if (all) entries[name]=new Uint8Array(await result.arrayBuffer());
        stopped.throwIfAborted();
      }
      if (all) {
        name=slug(project)+'-'+type+'.zip';
        result=new Blob([zipSync(entries,{level:0})],{type:'application/zip'});
      }
      signal.throwIfAborted();
      download(result,name);
      progress.value=100;
      title.textContent='Export ready';
      detail.textContent=`${name} · ${(result.size/1024).toFixed(0)} KiB · Check your downloads.`;
      cancel.hidden=false;
      cancel.textContent='Done';
    } catch (error) {
      if (signal.aborted) return;
      if (stopped.aborted) {
        title.textContent='Export canceled';
        detail.textContent='Your project is unchanged.';
      } else {
        job.classList.add('error');
        title.textContent='Could not export';
        detail.textContent=error.message || 'Try a smaller size or shorter duration.';
      }
      progress.hidden = true;
      cancel.textContent='Back';
    } finally {
      cancel.disabled=false;
      controller=null;
      changed();
    }
  }
  function stop() {
    if (controller) {
      cancel.disabled=true;
      controller.abort();
      return;
    }
    if (cancel.textContent === 'Back') select(type);
    else dialog.close();
  }
  for(const b of options.querySelectorAll('[data-format]')) b.onclick = () => select(b.dataset.format);
  batch.onchange=()=>select(type);
  cancel.onclick=stop;
  run.onclick=start;
  dialog.oncancel=e => { if(controller){e.preventDefault();stop();} };
  dialog.onclose=()=>{controller?.abort(); context=null;};
  signal.addEventListener('abort',() => {
    controller?.abort();
    for (const url of urls.keys()) release(url);
  },{ once:true });
  return {open,save,stop,get pending() { return !!controller; }};
}
