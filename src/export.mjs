import { dimensions, fps, poseAt, serialize } from './project.mjs';
import { frameBytes, packFrame } from './pixels.mjs';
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
  return new Promise((resolve,reject) => frame.toBlob(blob => {
    if (!blob || blob.type !== 'image/png') reject(Error('The browser could not draw this frame.'));
    else resolve(blob);
  }, 'image/png'));
}

// One bounded, transferable buffer for WebOS's single-input FFmpeg tool.
// Even the largest clip (970×250, 300 frames) fits in 105 MiB. Encoding each
// still as a file here would depend on the browser's idle-time blob scheduler.
async function frameStream(p, plates, image, signal, progress) {
  const count = Math.round(p.duration * fps);
  const [w,h] = dimensions(p.size);
  const stride = frameBytes(w,h);
  const bytes = new Uint8Array(frameBytes(w,h,count));
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w,h) : document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha:false, willReadFrequently:true });
  let previous, lastYield = performance.now();
  for (let i=0; i<count; i++) {
    signal.throwIfAborted();
    const pose = poseAt(p,i/fps);
    const offset = i*stride;
    if (pose === previous) bytes.copyWithin(offset,offset-stride,offset);
    else {
      draw(canvas,p,plates,image,pose,{movie:true});
      packFrame(ctx.getImageData(0,0,w,h).data,w,h,bytes,offset);
      previous = pose;
    }
    // Return to the event loop during drawing so the user can cancel or move the window.
    if (!i || i===count-1 || performance.now()-lastYield >= 14) {
      progress({ phase:'Drawing', done:i+1, count, bytes:offset+stride });
      await new Promise(resolve => setTimeout(resolve,0));
      lastYield = performance.now();
    }
  }
  return {bytes,count};
}

export async function movie(p, plates, image, createFFmpeg, signal, progress = () => {}) {
  serialize(p);
  signal.throwIfAborted();
  if (typeof createFFmpeg !== 'function') throw Error('This desktop needs the FFmpeg browser tool to export MP4.');
  const {bytes, count} = await frameStream(p,plates,image,signal,progress);
  signal.throwIfAborted();
  progress({ phase:'Encoding', done:count, count, bytes:bytes.byteLength });
  const engine = await createFFmpeg();
  const close = () => engine.dispose();
  signal.addEventListener('abort',close,{once:true});
  try {
    signal.throwIfAborted();
    const inputName = 'frames.bin', outputName = 'animation.mp4';
    const output = await engine.run({ input:bytes, inputName, outputName, timeout:240000, args:[
      '-hide_banner','-loglevel','error','-f','rawvideo','-pixel_format','yuv420p',
      '-video_size',p.size,'-framerate',String(fps),
      '-i',inputName,'-frames:v',String(count),'-an','-c:v','libx264','-threads','1','-preset','ultrafast',
      '-crf','14','-pix_fmt','yuv420p','-color_range','tv','-colorspace','bt709',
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
