import { mount } from './app/index.mjs';

// The optional single-file edition holds its worker and WASM as inert data.
// Decode once, on the first render. Keep these URLs local to this document.
let localWorker, wasm;
function workerURL() {
  const payload = document.getElementById('motion-core');
  if (!payload) return new URL('./ffmpeg/worker.mjs',import.meta.url);
  if (!localWorker) {
    const base64=payload.textContent;
    const bytes=typeof Uint8Array.fromBase64==='function' ? Uint8Array.fromBase64(base64)
      : Uint8Array.from(atob(base64), c=>c.charCodeAt(0));
    wasm=new Blob([bytes],{type:'application/wasm'});
    localWorker=URL.createObjectURL(new Blob([
      document.getElementById('motion-worker').textContent,
    ],{type:'text/javascript'}));
    payload.textContent='';
  }
  return localWorker;
}

function createFFmpeg() {
  let worker, rejectJob, timer;
  function dispose() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    rejectJob?.(new DOMException('Stopped','AbortError'));
    rejectJob = null;
  }
  return {
    run(request) {
      return new Promise((resolve,reject) => {
        rejectJob = reject;
        const url = workerURL();
        worker = new Worker(url, {type:localWorker ? 'classic' : 'module'});
        worker.onerror = () => reject(Error('The browser could not start FFmpeg.'));
        worker.onmessage = ({data}) => data.error ? reject(Error(data.error)) : resolve(data.output);
        timer = setTimeout(() => reject(Error('Encoding timed out. Try a shorter clip.')),request.timeout+15000);
        worker.postMessage({...request,wasm},[request.input.buffer]);
      });
    }, dispose,
  };
}

// Local invitation for this server run only. The provider credential stays in Node.
function localDesign() {
  if (location.hostname!=='127.0.0.1' || location.protocol!=='http:') return;
  const invite=/^#studio=([a-f0-9]{64})$/.exec(location.hash);
  let ticket=invite?.[1];
  if (ticket) history.replaceState(null,'',location.pathname);
  try {
    if (ticket) sessionStorage.setItem('motion-local',ticket);
    else ticket=sessionStorage.getItem('motion-local');
  } catch { /* The open tab still works if browser storage is off. */ }
  if (!ticket) return;
  return async (input,signal)=>{
    const r=await fetch('/api/design',{method:'POST',credentials:'omit',redirect:'error',signal,
      headers:{'Content-Type':'application/json','X-Motion-Session':ticket},
      body:JSON.stringify({...input,id:crypto.randomUUID()})});
    if (!r.ok) throw Object.assign(Error('Generation failed.'),{status:r.status});
    return r.json();
  };
}

const app = mount({ tools:{createFFmpeg}, localDesign:localDesign() });
document.body.append(app.element);
window.addEventListener('beforeunload',e => {
  const state = app.lifecycle.snapshot();
  if (state.dirty || state.pending) { e.preventDefault(); e.returnValue = true; }
});
window.addEventListener('pagehide',e => {
  if (e.persisted) return;
  app.dispose();
  if (localWorker) URL.revokeObjectURL(localWorker);
  wasm=null;
});
