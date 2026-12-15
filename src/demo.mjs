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

const app = mount({ tools:{createFFmpeg} });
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
