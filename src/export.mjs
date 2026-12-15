import { dimensions, fps, poseAt, serialize } from './project.mjs';
import { draw } from './render.mjs';

export function standalone(p, bundle) {
  serialize(p);
  const [w,h] = dimensions(p.size);
  const {media, player, stageStyle, licenses} = bundle;
  // User data enters an inert JSON script only. A literal closing tag must never reach the HTML parser.
  const payload = JSON.stringify({ project:p, media: {
    ...media, plates: p.template === 'cardboard' && !p.asset ? media.plates : {},
  }, licenses }).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
  const title = p.name.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const document = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="ad.size" content="width=${w},height=${h}">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title}</title><style>body{margin:0}main{width:min(100vw,${w}px);aspect-ratio:${w}/${h}}${stageStyle}</style></head>
<body><main aria-label="Interactive animation"></main>
<script type="application/json" id="motion-data">${payload}</script>
<script>${player.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
  return new Blob([document],{type:'text/html;charset=utf-8'});
}

export function snapshot(p, plates, asset, pose, movie = false) {
  const frame = document.createElement('canvas');
  draw(frame,p,plates,asset,pose,{movie});
  return toBlob(frame);
}

function toBlob(canvas, type = 'image/png') {
  if (canvas.convertToBlob) return canvas.convertToBlob({type,quality:.97});
  return new Promise((resolve,reject) => canvas.toBlob(blob => {
    if (!blob || blob.type !== type) reject(Error('The browser could not draw this frame.'));
    else resolve(blob);
  }, type, .97));
}

// Package successive stills into a single image2pipe stream for WebOS's one-input tool.
// Constant poses reuse an immutable Blob. Never queue multiple encoders.
const maxInput = 120 * 1024 * 1024;
async function frameStream(p, plates, image, signal, progress, jpeg = false) {
  const count = Math.round(p.duration*fps);
  const [w,h]=dimensions(p.size);
  const canvas = typeof OffscreenCanvas === 'function' && OffscreenCanvas.prototype.convertToBlob
    ? new OffscreenCanvas(w,h) : document.createElement('canvas');
  const frames = [];
  let previous, blob, total=0;
  for (let i=0; i<count; i++) {
    signal.throwIfAborted();
    const pose = poseAt(p,i/fps);
    if (pose !== previous) {
      draw(canvas,p,plates,image,pose,{movie:true});
      blob = await toBlob(canvas, jpeg ? 'image/jpeg' : 'image/png');
      previous = pose;
    }
    total += blob.size;
    if (total > maxInput) {
      if (jpeg) throw Error('Video input exceeds the browser limit. Shorten the animation or use a smaller image.');
      frames.length = 0;
      return frameStream(p, plates, image, signal, progress, true);
    }
    frames.push(blob);
    if (i%3===0 || i===count-1) progress({ phase:'Drawing', done:i+1, count, bytes:total });
  }
  const bytes = new Uint8Array(await new Blob(frames).arrayBuffer());
  return {bytes, count, codec: jpeg ? 'mjpeg' : 'png'};
}

export async function movie(p, plates, image, createFFmpeg, signal, progress = () => {}) {
  serialize(p);
  signal.throwIfAborted();
  if (typeof createFFmpeg !== 'function') throw Error('This desktop needs the FFmpeg browser tool to export MP4.');
  const {bytes, count, codec} = await frameStream(p,plates,image,signal,progress);
  signal.throwIfAborted();
  progress({ phase:'Encoding', done:count, count, bytes:bytes.byteLength });
  const engine = await createFFmpeg();
  const close = () => engine.dispose();
  signal.addEventListener('abort',close,{once:true});
  try {
    signal.throwIfAborted();
    const inputName = 'frames.bin', outputName = 'animation.mp4';
    const output = await engine.run({ input:bytes, inputName, outputName, timeout:240000, args:[
      '-hide_banner','-loglevel','error','-f','image2pipe','-framerate',String(fps),'-vcodec',codec,
      '-i',inputName,'-frames:v',String(count),'-an','-c:v','libx264','-threads','1','-preset','ultrafast',
      '-crf','14','-vf','scale=out_color_matrix=bt709,format=yuv420p','-colorspace','bt709',
      '-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart',outputName,
    ] });
    signal.throwIfAborted();
    if (!(output instanceof Uint8Array) || output.length<100 || String.fromCharCode(...output.slice(4,8)) !== 'ftyp')
      throw Error('The browser encoder returned an invalid video.');
    return new Blob([output],{type:'video/mp4'});
  } finally {
    signal.removeEventListener('abort',close);
    close();
  }
}
