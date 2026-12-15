// Standalone preview worker. WebOS supplies its own equivalent through host.tools.
import createCore from './ffmpeg-core.js';
self.onmessage = async ({data:{input,inputName,outputName,args,timeout,wasm}}) => {
  try {
    const wasmURL = wasm ? 'ffmpeg-core.wasm' : new URL('./ffmpeg-core.wasm',import.meta.url).href;
    const wasmBinary = wasm ? new Uint8Array(await wasm.arrayBuffer()) : undefined;
    const core = await createCore({wasmBinary,mainScriptUrlOrBlob: location.href+'#'+btoa(JSON.stringify({wasmURL}))});
    let detail;
    core.setLogger(({type,message}) => { if (type === 'stderr') detail = message; });
    core.FS.writeFile(inputName,input);
    core.setTimeout(timeout);
    core.exec(...args);
    if (core.ret) throw Error(detail || 'Encoding failed.');
    const output = core.FS.readFile(outputName);
    self.postMessage({output},[output.buffer]);
  } catch (error) {
    self.postMessage({error:error.message || 'Could not load FFmpeg.'});
  }
};
