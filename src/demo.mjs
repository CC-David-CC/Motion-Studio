import { mount } from './app/index.mjs';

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
        worker = new Worker(new URL('./ffmpeg/worker.mjs',import.meta.url),{type:'module'});
        worker.onerror = () => reject(Error('The browser could not start FFmpeg.'));
        worker.onmessage = ({data}) => data.error ? reject(Error(data.error)) : resolve(data.output);
        timer = setTimeout(() => reject(Error('Encoding timed out. Try a shorter clip.')),request.timeout+15000);
        worker.postMessage(request,[request.input.buffer]);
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
window.addEventListener('pagehide',e => { if (!e.persisted) app.dispose(); });
