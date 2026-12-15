// Browser-to-server-to-editor qualification. Live calls require explicit opt-in
// and a key on stdin. Browser processes are never given that key.
import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { localAI } from '../scripts/ai.mjs';
import { serve } from '../scripts/serve.mjs';
import { models } from '../src/creative.mjs';
import { filename, parseProject, serialize, sizes } from '../src/project.mjs';
import { demo } from './design-fixture.mjs';
import { capturePixels, writeReference, verifyVideo } from './frames.mjs';
import { unzipSync } from 'fflate';

const live=process.argv.includes('--live');
const folder=resolve(process.env.MOTION_AI_OUTPUT || (live?'artifacts/ai-live':'artifacts/ai-browser'));
await mkdir(folder,{recursive:true});
let key=randomUUID(), mode='ok', submissions=0;
if(live) {
  key='';
  for await(const part of process.stdin) key+=part;
  key=key.trim();
}
async function fixture(url,opts) {
  if (!opts.body) return Response.json({data:mode==='missing'?[]:models.map(id=>({id}))});
  submissions++;
  if (mode==='cancel') {
    await new Promise(resolve=>opts.signal.addEventListener('abort',resolve,{once:true}));
    throw opts.signal.reason;
  }
  if (mode==='timeout') throw new DOMException('Timeout','TimeoutError');
  if (mode==='funds') return new Response('',{status:402});
  const template=JSON.parse(opts.body).messages[1].content.match(/Use template "([a-z]+)"/)?.[1] || 'cardboard';
  const design=template==='speaker'?{...demo,template,brand:'Echo Mini',headline:'Little box.',highlight:'Big sound.',caption:'A speaker that fits your pocket.',action:'See inside',palette:'violet'}:{...demo,template};
  const content=mode==='invalid'?'{"url":"https://example.com"}':JSON.stringify(design);
  return Response.json({choices:[{message:{content}}],usage:{total_tokens:204}});
}
const api=localAI(key,live?undefined:fixture);
const {server,url}=await serve(0,api);
const browser=await chromium.launch();
const ctx=await browser.newContext({acceptDownloads:true,viewport:{width:1440,height:900}});
const errors=[], requests=[], results=[];
const allowedFailures=new Set([402,422,502,503]);
ctx.on('page',p=>{
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{
    if(m.type()==='error' && !(m.location().url===url+'api/design' &&
       !live && m.text().includes('Failed to load resource'))) errors.push(m.text().slice(0,120));
  });
  p.on('response',r=>{
    if(r.status()>=400 && (live || !allowedFailures.has(r.status()) || r.url()!==url+'api/design'))
      errors.push('Unexpected HTTP '+r.status());
  });
});
await ctx.route('**/*',route=>{
  const request=route.request();
  if (request.url().startsWith(url) && request.method()==='GET') return route.continue();
  if (request.url().startsWith(pathToFileURL(folder).href+'/')) return route.continue();
  if (request.url()===url+'api/design' && request.method()==='POST') {
    requests.push(Object.keys(request.postDataJSON()).sort().join());
    return route.continue();
  }
  errors.push('Unexpected network request');
  return route.abort();
});
await ctx.addInitScript(capturePixels);
await ctx.addInitScript(()=>{
  const paint=CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText=function(text,...args){
    if (this.canvas.closest('[data-sample]')) (window.previewWords??=new Set()).add(text);
    return paint.call(this,text,...args);
  };
});
const page=await ctx.newPage();
page.setDefaultTimeout(12000);
const loc=sel=>page.locator(sel);
const button=label=>page.getByRole('button',{name:label,exact:true});
const click=name=>button(name).click();
const ai=loc('[data-ai]');
const field=key=>loc('[data-field="'+key+'"]');
const box=key=>ai.locator('[data-'+key+']');
const shot=name=>page.screenshot({path:join(folder,name+'.png')});
const download=async trigger=>{
  const [event]=await Promise.all([page.waitForEvent('download',{timeout:180_000}),trigger()]);
  const file=join(folder,event.suggestedFilename());
  await event.saveAs(file);
  const data=await readFile(file);
  assert(!data.includes(Buffer.from(key)));
  return {data,file};
};
async function output(format,batch=false) {
  await click('Export');
  await loc('[data-format="'+format+'"]').click();
  if (batch) await loc('[data-batch]').selectOption('all');
  const result=await download(()=>loc('[data-cmd=render]').click());
  await click('Done');
  return result;
}
async function awaitDesign() {
  await page.waitForFunction(()=>{
    const root=document.querySelector('.motion-studio').shadowRoot;
    return !root.querySelector('[data-result]').hidden || root.querySelector('[data-feedback]').classList.contains('bad');
  },null,{timeout:100_000});
  assert.equal(await box('feedback').textContent(),'');
  await box('result').waitFor();
}
async function faults(){
  await click('Create with AI');
  assert(await box('generate').isDisabled());
  await click('Architecture');
  for(const [state,match] of [['missing','unavailable'],['timeout','confirmed'],['funds','credit'],['invalid','unusable']]){
    mode=state;
    const before=requests.length;
    await click('Generate');
    await box('feedback').filter({hasText:match}).waitFor();
    assert.equal(requests.length,before+1);
    assert.equal(await field('name').inputValue(),'Cardboard Studio');
  }
  mode='cancel';
  const before=submissions;
  await box('generate').evaluate(el=>{el.click();el.click()});
  await button('Stop waiting').waitFor();
  for(let i=0;i<100 && submissions===before;i++) await page.waitForTimeout(20);
  await click('Stop waiting');
  await page.waitForTimeout(150);
  assert.equal(submissions,before+1);
  assert.equal(await field('name').inputValue(),'Cardboard Studio');
  mode='ok';
  await click('Create with AI');
  await click('Generate');
  await awaitDesign();
  await click('Regenerate');
  await awaitDesign();
  const paid=requests.length;
  await click('Edit prompt');
  await box('idea').fill('A different brief');
  await click('Back to preview');
  await box('result').waitFor();
  assert.equal(requests.length,paid);
  await click('Edit prompt');
  assert((await box('idea').inputValue()).includes('Pine House'));
  await click('Back to preview');
  await page.keyboard.press('Escape');
  assert.equal(await field('name').inputValue(),'Cardboard Studio');
  console.log('PASS unavailable model, lost answer, insufficient funds, invalid design, cancellation, duplicate click and regeneration');
}
async function exercise(i){
  const mobile=i===1;
  const template=mobile?'speaker':'cardboard';
  if (mobile) {
    await page.setViewportSize({width:390,height:840});
    await click('Templates');
  } else await field('headline').fill('Keep this draft');
  await click('Create with AI');
  await click(mobile?'Audio':'Architecture');
  await box('genre').selectOption(mobile?template:'auto');
  await box('dimensions').selectOption('970x250');
  await box('seconds').selectOption('5');
  await box('model').selectOption(models[i]);
  const brief=await box('idea').inputValue();
  await shot('prompt-'+i);
  assert(await ai.evaluate(el=>el.scrollWidth<=el.clientWidth));
  const before=requests.length;
  await click('Generate');
  await awaitDesign();
  assert.equal(requests.length,before+1);
  const usage=await box('usage').innerText();
  await box('sample').locator('[data-scene]').click();
  await box('replay').click();
  await page.waitForTimeout(600);
  await shot('preview-'+i);
  await click('Edit animation');
  if (!mobile) {
    await click('Back');
    assert.equal(await field('headline').inputValue(),'Keep this draft');
    await click('Edit animation');
    const current=await download(()=>click('Download current project'));
    assert.equal(parseProject(current.data).headline,'Keep this draft');
    await click('Discard and open');
  }
  await ai.waitFor({state:'hidden'});
  assert.equal(await loc('[data-state]').innerText(),'Unsaved changes');
  assert.equal(await loc('[data-template][aria-current=true]').getAttribute('data-template'),template);
  if(mobile) await page.setViewportSize({width:1440,height:900});
  await shot('edit-'+i);
  const original=await field('caption').inputValue();
  await field('caption').fill('An editable draft');
  await click('Undo');
  assert.equal(await field('caption').inputValue(),original);
  const saved=await download(()=>click('Save project'));
  const project=parseProject(saved.data);
  assert.equal(project.template,template);
  if(template==='speaker') {
    const words=await page.evaluate(()=>Array.from(window.previewWords));
    const first=project.brand.split(/\s+/)[0].toLowerCase();
    if (first.length<=7) assert(words.includes(first),'Speaker badge uses the project brand');
    if (first!=='orbit') assert(!words.includes('orbit'),'No default product badge');
  }
  assert.equal(project.size,'970x250');
  assert.equal(project.duration,5);
  assert.equal(project.url,'');
  assert.equal(project.asset,null);
  assert(!serialize(project).includes(brief));
  await loc('[data-template="solar"]').click();
  await loc('[data-open-project]').setInputFiles(saved.file);
  await loc('[data-template="'+template+'"][aria-current=true]').waitFor();
  const html=await output('html');
  assert(!html.data.includes(Buffer.from('X-Motion-Session')));
  const ad=await ctx.newPage();
  await ad.goto(pathToFileURL(html.file).href);
  await ad.locator('main[data-ready=true]').waitFor();
  await ad.locator('[data-scene]').click();
  await ad.close();
  const batch=i===0;
  const still=await output('png',batch);
  if(batch) {
    const pngs=unzipSync(still.data);
    for(const size of sizes) {
      const name=filename({...project,size},'png');
      assert(pngs[name]);
      await writeFile(join(folder,name),pngs[name]);
    }
  }
  await page.evaluate(()=>{window.capture={};});
  const movie=await output('mp4',batch);
  const samples=await page.evaluate(()=>{const data=window.capture;window.capture=null;return data;});
  const movies=batch?unzipSync(movie.data):{[filename(project,'mp4')]:movie.data};
  const verified=[];
  for(const size of batch?sizes:[project.size]){
    const p={...project,size};
    const name=filename(p,'mp4');
    const path=join(folder,name);
    assert(movies[name]);
    if (batch) await writeFile(path,movies[name]);
    await writeReference(folder,p,samples[size]);
    verified.push(await verifyVideo(path));
  }
  assert.equal(requests.length,before+1,'one submission, no server rendering');
  results.push({model:models[i],usage,template,verified});
  console.log('PASS',usage,template,'save, reopen, HTML, PNG, MP4',verified.reduce((n,v)=>n+v.frames,0),'frames');
}
try {
  await page.goto(api.launch(url));
  await loc('.motion-studio[data-ready=true]').waitFor();
  assert.equal(page.url(),url);
  await shot('studio');
  if(!live) {
    await loc('nav [data-tab=source]').click();
    await loc('[data-source]').fill('{"unfinished":');
    await click('Create with AI');
    assert(await ai.isHidden());
    assert.equal(requests.length,0);
    await loc('[data-cmd=revert]').click();
    await loc('nav [data-tab=design]').click();
    await faults();
  }
  for(const i of [0,1]) await exercise(i);
  assert(requests.every(keys=>keys==='brief,duration,id,model,size,template'));
  assert.deepEqual(errors,[]);
  await writeFile(join(folder,'verified.json'),JSON.stringify({live,requests:requests.length,results,errors},null,2));
} catch(error) {
  await shot('failure').catch(()=>{});
  throw error;
} finally { await browser.close(); server.close(); }
