import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import assert from 'node:assert/strict';
import { dimensions, filename, fps, poseAt } from '../src/project.mjs';

// Installed only in a Playwright context. Sample pixels before encoding. Production
// has no test hook and stores no frame samples after the FFmpeg job completes.
export function capturePixels() {
  function observe(prototype) {
    const original=prototype.getImageData;
    prototype.getImageData=function(...args) {
      const image=original.apply(this,args);
      if (!window.capture || this.canvas.isConnected) return image;
      const {width:w, height:h, data}=image;
      const values = new Uint8Array(64*32*3);
      let i=0;
      for(let y=0;y<32;y++) for(let x=0;x<64;x++) {
        const at=4*(Math.floor((y+.5)*h/32)*w+Math.floor((x+.5)*w/64));
        values[i++]=data[at]; values[i++]=data[at+1]; values[i++]=data[at+2];
      }
      const key=w+'x'+h;
      (window.capture[key]??=[]).push(btoa(String.fromCharCode(...values)));
      return image;
    };
  }
  observe(CanvasRenderingContext2D.prototype);
  if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') observe(OffscreenCanvasRenderingContext2D.prototype);
}

export async function writeReference(out, project, samples) {
  const { size, duration, keys, easing } = project;
  const spec={size,duration,keys,easing};
  const expected=[];
  let previous;
  for (let i=0;i<Math.round(duration*fps);i++) {
    const value=poseAt(spec,i/fps);
    if (previous!==value) expected.push(i);
    previous=value;
  }
  assert.equal(samples?.length,expected.length,'one sample per distinct successive pose');
  const file=path.join(out,filename(project,'mp4')+'.reference.json');
  await writeFile(file,JSON.stringify({spec,expected,samples}));
}

const tool = name => process.env[name.toUpperCase()] ||
  (existsSync('artifacts/tools/'+name) ? path.resolve('artifacts/tools/'+name) : name);

export async function verifyVideo(video, reference = video+'.reference.json', { colorNoise = false } = {}) {
  const {spec,expected,samples}=JSON.parse(await readFile(reference,'utf8'));
  const [w,h]=dimensions(spec.size);
  const count=Math.round(spec.duration*fps);
  const info = JSON.parse(execFileSync(tool('ffprobe'),['-v','error','-show_streams','-of','json',video],{encoding:'utf8'}));
  assert.equal(info.streams.length,1);
  const [stream]=info.streams;
  assert.equal(stream.codec_name,'h264');
  assert.equal(stream.pix_fmt,'yuv420p');
  assert.equal(stream.color_range,'tv');
  for (const field of ['color_space','color_primaries','color_transfer']) assert.equal(stream[field],'bt709');
  assert.equal(stream.width,w);
  assert.equal(stream.height,h);
  assert.equal(stream.r_frame_rate,fps+'/1');
  assert.equal(+stream.nb_frames,count);
  assert(Math.abs(+stream.duration-spec.duration)<.001);
  const size=w*h*3;
  const decoder=spawn(tool('ffmpeg'),['-nostdin','-v','error','-threads','1','-i',video,'-threads','1',
    '-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{stdio:['ignore','pipe','inherit']});
  const status=new Promise((resolve,reject)=>{
    decoder.once('close',resolve);decoder.once('error',reject);
  });
  let index=-1, frames=0, sum=0, worst=0, worstLuma=0, rms=0, pixelCount=0;
  let prev=Buffer.alloc(0);
  let referenceFrame;
  try {
    for await (const chunk of decoder.stdout) {
      let buffer=prev.length ? Buffer.concat([prev,chunk]) : chunk;
      while(buffer.length>=size) {
        if (expected[index+1]===frames) referenceFrame=Buffer.from(samples[++index],'base64');
        assert.equal(referenceFrame.length,64*32*3);
        let i=0, error=0, luma=0;
        for(let y=0;y<32;y++) for(let x=0;x<64;x++) {
          const at=3*(Math.floor((y+.5)*h/32)*w+Math.floor((x+.5)*w/64));
          // BT.709 luma is sampled at full resolution, unlike 4:2:0 chroma.
          luma+=Math.abs(.2126*(buffer[at]-referenceFrame[i])+
            .7152*(buffer[at+1]-referenceFrame[i+1])+.0722*(buffer[at+2]-referenceFrame[i+2]));
          for(let j=0;j<3;j++){
            const diff=Math.abs(buffer[at+j]-referenceFrame[i++]);
            error+=diff;
            rms+=diff*diff;
          }
        }
        pixelCount+=i;
        const mean=error/i;
        const brightness=luma/(i/3);
        worstLuma=Math.max(worstLuma,brightness);
        assert(brightness<7,`${path.basename(video)} frame ${frames}: mean luma error ${brightness.toFixed(2)}`);
        // Deliberately random color is a separate diagnostic of discarded chroma.
        if (!colorNoise) assert(mean<7,`${path.basename(video)} frame ${frames}: mean RGB error ${mean.toFixed(2)}`);
        sum+=mean;
        worst=Math.max(worst,mean);
        frames++;
        buffer=buffer.subarray(size);
      }
      prev=buffer;
    }
    assert.equal(await status,0);
  } finally {if(decoder.exitCode===null)decoder.kill();}
  assert.equal(prev.length,0);
  assert.equal(frames,count);
  assert.equal(index+1,samples.length);
  const psnr=20*Math.log10(255/Math.sqrt(rms/pixelCount));
  return {video:path.basename(video),size:spec.size,frames,averageRGB:+(sum/count).toFixed(3),worstRGB:+worst.toFixed(3),worstLuma:+worstLuma.toFixed(3),psnr:+psnr.toFixed(2)};
}
