// Exercise the longest clip with a high-entropy custom image. All content is generated here.
import { chromium } from 'playwright';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { capturePixels, verifyVideo, writeReference } from './frames.mjs';
import { parseProject, filename } from '../src/project.mjs';

const colorNoise=process.argv.includes('--chroma');
const output=resolve(colorNoise?'artifacts/stress-chroma':'artifacts/stress');
await mkdir(output,{recursive:true});
const browser=await chromium.launch();
const page=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1420,height:900}});
const errors=[], jobs=[];
page.on('pageerror',e=>errors.push(e.message.slice(0,167)));
page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,175));});
page.on('request',r=>{if(/^https?:/.test(r.url())) errors.push(r.url().slice(0,104));});
await page.addInitScript(capturePixels);
const cmd=name=>page.locator('[data-cmd="'+name+'"]');
try {
  await page.goto(pathToFileURL(resolve('artifacts/offline/Motion-Studio.html')).href);
  await page.locator('.motion-studio[data-ready=true]').waitFor();
  await page.evaluate(async colorNoise=>{
    const w=1280,h=648,canvas=new OffscreenCanvas(w,h),c=canvas.getContext('2d');
    const img=c.createImageData(w,h);
    let seed=23837;
    for(let i=0;i<img.data.length;i+=4) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      // Keep chroma locally correlated (4:2:0 subsamples color), with high-frequency grain.
      if (colorNoise) {
        img.data[i]=seed&255;
        img.data[i+1]=(seed>>>8)&255;
        img.data[i+2]=(seed>>>16)&255;
        img.data[i+3]=255;
        continue;
      }
      const luma=seed>>>24;
      img.data[i]=luma+((seed>>>16)&63)-32;
      img.data[i+1]=luma;
      img.data[i+2]=luma+((seed>>>8)&63)-32;
      img.data[i+3]=255;
    }
    c.putImageData(img,0,0);
    const bytes=await canvas.convertToBlob({type:'image/png'});
    const transfer=new DataTransfer();
    transfer.items.add(new File([bytes],'Texture.png',{type:'image/png'}));
    const field=document.querySelector('.motion-studio').shadowRoot.querySelector('[data-open-image]');
    field.files=transfer.files;field.dispatchEvent(new Event('change'));
  },colorNoise);
  await page.locator('.asset-label:not([hidden])').waitFor();
  await page.locator('nav [data-tab=source]').click();
  const source=page.locator('[data-source]');
  const p=JSON.parse(await source.inputValue());
  Object.assign(p,{name:'Texture',duration:10,x:-12,scale:150,keys:[[0,0],[.25,1],[.5,0],[.75,1],[1,0]]});
  await source.fill(JSON.stringify(p));
  await cmd('apply').click();
  const [project]=await Promise.all([page.waitForEvent('download'),cmd('save').click()]);
  const doc=parseProject(await readFile(await project.path()));
  assert.equal(doc.duration,10);
  assert(doc.asset.src.length>100000);
  await page.evaluate(()=>{window.capture={};
    const send=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(msg,...rest) {
      if(msg.input) window.rawBytes=msg.input.byteLength;
      return send.call(this,msg,...rest);
    };});
  await cmd('export').click();
  await page.locator('[data-format=mp4]').click();
  await cmd('render').click();
  let progress='';
  const start=Date.now();
  page.on('download',d=>jobs.push(d));
  while (Date.now()-start<260_000 && !jobs.length) {
    const detail=await page.locator('[data-job-detail]').textContent();
    const phase=await page.locator('[data-job-title]').textContent();
    if(phase==='Could not export') throw Error(detail);
    if(detail!==progress && (!detail.startsWith('Drawing') || /frame (1|100|202|300) /.test(detail))) {
      console.log(detail);
      progress=detail;
    }
    await page.waitForTimeout(150);
  }
  assert.equal(jobs.length,1);
  const rawBytes=await page.evaluate(()=>window.rawBytes);
  assert.equal(rawBytes,970*250*300*1.5);
  assert(rawBytes < 128*1024*1024);
  const samples=await page.evaluate(()=>window.capture['970x250']);
  await writeReference(output,doc,samples);
  const video=join(output,filename(doc,'mp4'));
  await jobs[0].saveAs(video);
  const result=await verifyVideo(video,undefined,{colorNoise});
  assert.equal(result.frames,300);
  assert.deepEqual(errors,[]);
  const report={colorNoise,rawBytes,projectBytes:(await readFile(await project.path())).length,result};
  await writeFile(join(output,'verified.json'),JSON.stringify(report,null,2)+'\n');
  console.log(colorNoise?'Chroma diagnostic (RGB reported only)':'PASS',JSON.stringify(report));
} finally { await browser.close(); }
