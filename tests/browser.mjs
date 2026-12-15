import { chromium } from 'playwright';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { extname, join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import { policy, serve } from '../scripts/serve.mjs';
import { dimensions, filename, newProject, parseProject, serialize, sizes, workflows } from '../src/project.mjs';
import { capturePixels, writeReference } from './frames.mjs';

const portable=process.argv.includes('--portable');
const disk=portable || process.argv.includes('--disk');
const offlineApp=pathToFileURL(resolve('artifacts/offline/Motion-Studio.html')).href;
const out=resolve(process.env.MOTION_OUTPUT || 'artifacts/browser');
await mkdir(out,{recursive:true});
for(const name of ['browser.json','verified.json','failure.png']) await rm(join(out,name),{force:true});
const {server,url}=disk?{url:'http://127.0.0.1:4174/'}:await serve();
const types={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.wasm':'application/wasm'};
const allow = new Set(['index.html','demo.mjs','app/index.mjs','ffmpeg/worker.mjs','ffmpeg/ffmpeg-core.js','ffmpeg/ffmpeg-core.wasm']);
const errors=[], requests=[], workers=[], allowedLinks=[];
const report={network:portable?'single file, no server':disk?'offline browser, reads intercepted from disk':'loopback only',videos:[],checks:[]};
const browser=await chromium.launch();
report.chromium=browser.version();
const ctx=await browser.newContext({acceptDownloads:true,viewport:{width:1440,height:900},serviceWorkers:'block',hasTouch:true,offline:disk});
ctx.setDefaultTimeout(12_000);
await ctx.addInitScript(capturePixels);
await ctx.route('**/*',async route=>{
  const req=route.request();
  if(portable && req.url()===offlineApp) return route.continue();
  if(req.url().startsWith('file://') && req.url().startsWith(pathToFileURL(out).href+'/')) return route.continue();
  if (req.url()===allowedLinks[0]) {
    allowedLinks.shift();
    return route.fulfill({contentType:'text/html',body:'<title>Local CTA test</title>'});
  }
  const name=req.url().slice(url.length).split('?')[0]||'index.html';
  if (portable || req.method()!=='GET' || !req.url().startsWith(url) || !allow.has(name)){
    errors.push('unexpected request '+req.method()+' '+req.url().slice(0,140));
    return route.abort();
  }
  requests.push(name);
  if(!disk) return route.continue();
  return route.fulfill({status:200,contentType:types[extname(name)],body:await readFile('dist/'+name),
    headers:{'Content-Security-Policy':policy, 'X-Content-Type-Options':'nosniff'}});
});
ctx.on('page',p=>{
  p.on('pageerror',e=>errors.push(e.message.slice(0,160)));
  p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,200));});
  p.on('worker',worker=>{
    const state={url:worker.url().slice(0,160),closed:false};
    workers.push(state);
    worker.on('close',()=>{state.closed=true;});
  });
});
const page=await ctx.newPage();
const cmd=name=>page.locator(`[data-cmd="${name}"]`);
const field=key=>page.locator(`[data-field="${key}"]`);
const board=page.locator('[data-stage]');
const scrub=page.locator('[data-scrub]');
const stamp = label => {
  assert.deepEqual(errors,[]);
  report.checks.push(label);
  console.log('PASS',label);
};
const template=name=>page.locator('[data-template="'+name+'"]');
const screenshot=async name=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
async function until(locator,attr,value,timeout=10000) {
  const start=Date.now();
  while (Date.now()-start<timeout) {
    if (await locator.getAttribute(attr)===value) return;
    await page.waitForTimeout(30);
  }
  assert.equal(await locator.getAttribute(attr),value,attr);
}
async function range(locator,value) {
  await locator.evaluate((el,value)=>{
    el.value=String(value);
    for (const name of ['input','change']) el.dispatchEvent(new Event(name,{bubbles:true}));
  },value);
}
async function openApp() {
  await page.goto(portable?offlineApp:url,{timeout:45000});
  await page.locator('.motion-studio[data-ready=true]').waitFor();
  report.online=await page.evaluate(()=>navigator.onLine);
  if (disk || process.env.MOTION_EXPECT_OFFLINE) assert.equal(report.online,false);
  await board.locator('canvas').waitFor();
}
async function discardNext() {
  page.once('dialog',d=>d.accept());
}
async function selectTemplate(key) {
  if ((await page.locator('[data-state]').innerText())==='Unsaved changes') await discardNext();
  await template(key).click();
  await until(template(key),'aria-current','true');
  await until(page.locator('.motion-studio'),'aria-busy','false');
}
async function openProject(file) {
  if ((await page.locator('[data-state]').innerText())==='Unsaved changes') await discardNext();
  await page.locator('[data-open-project]').setInputFiles(file);
  await until(page.locator('.motion-studio'),'aria-busy','false');
}
async function downloadFrom(button,expectedName,timeout=30_000) {
  const [event]=await Promise.all([page.waitForEvent('download',{timeout}),button.click()]);
  assert.equal(event.suggestedFilename(),expectedName);
  const file=join(out,expectedName);
  await event.saveAs(file);
  return file;
}
async function exportFile(kind,project,batch=false) {
  await cmd('export').click();
  const dialog=page.locator('[data-export]');
  await dialog.locator(`[data-format="${kind}"]`).click();
  if (batch) await dialog.locator('select').selectOption('all');
  const name=batch?'cardboard-studio-'+kind+'.zip':filename(project,kind);
  const file=await downloadFrom(cmd('render'),name,kind==='mp4'?300_000:30_000);
  await dialog.getByRole('button',{name:'Done',exact:true}).click();
  if (batch) {
    const files=unzipSync(await readFile(file));
    assert.equal(Object.keys(files).length,sizes.length);
    for(const size of sizes) {
      const path=filename({...project,size},kind);
      assert(files[path]?.length>200,path);
      await writeFile(join(out,path),files[path]);
    }
  }
  return file;
}
async function checkEditor() {
  await openApp();
  assert.equal(await board.getAttribute('data-time'),'1.460');
  assert(!requests.some(name=>name.startsWith('ffmpeg/')));
  await screenshot('studio');
  await board.locator('[data-scene]').click();
  await until(board,'data-pose','1.0000');
  await screenshot('exploded');
  await board.locator('[data-action]').press('Enter');
  await until(board,'data-pose','0.0000');
  await board.locator('[data-scene]').press('ArrowRight');
  await page.locator('nav [data-tab=motion]').click();
  assert.equal(await field('x').inputValue(),'1');
  await cmd('undo').click();
  assert.equal(await field('x').inputValue(),'0');
  const art=await board.locator('[data-scene]').boundingBox();
  const cx=art.x+art.width/2, cy=art.y+art.height/2;
  await page.mouse.move(cx,cy);
  await page.mouse.down();
  await page.mouse.move(cx+art.width*.1,cy+art.height*.12,{steps:5});
  await page.mouse.up();
  assert.equal(await field('x').inputValue(),'10');
  assert.equal(await field('y').inputValue(),'12');
  await cmd('undo').click();
  assert.equal(await field('y').inputValue(),'0');
  await cmd('redo').click();
  assert.equal(await field('y').inputValue(),'12');
  await cmd('reset-art').click();
  await field('easing').selectOption('linear');
  await range(field('duration'),7);
  await range(scrub,3.5);
  assert.equal(await board.getAttribute('data-time'),'3.500');
  const count=await page.locator('[data-key]').count();
  await cmd('add-key').click();
  assert.equal(await page.locator('[data-key]').count(),count+1);
  await range(page.locator('input[data-pose]'),23);
  await until(board,'data-pose','0.2300');
  const moving=page.locator('[data-key][aria-current=true]');
  await moving.press('ArrowRight');
  await until(board,'data-time','3.570');
  await cmd('remove-key').click();
  assert.equal(await page.locator('[data-key]').count(),count);
  await page.locator('.speed select').selectOption('2');
  await cmd('loop').click();
  await cmd('play').click();
  await until(board,'data-playing','true');
  await cmd('play').click();
  await until(board,'data-playing','false');
  await cmd('end').click();
  await until(board,'data-time','7.000');
  await cmd('replay').click();
  await until(board,'data-playing','true');
  await cmd('start').click();
  await until(board,'data-time','0.000');
  await cmd('loop').click();
  await page.locator('.speed select').selectOption('1');
  await cmd('zoom-in').click();
  await cmd('fit').click();
  await cmd('preview').click();
  await page.locator('[data-preview] [data-player] canvas').waitFor();
  await page.keyboard.press('Escape');
  await cmd('help').click();
  await page.locator('[data-help][open]').waitFor();
  await page.keyboard.press('Escape');
  stamp('pointer, keyboard, undo/redo, transport, dimensions, keyframes, zoom and preview');
}

try {
  console.log('Chromium',browser.version(),report.network);
  await checkEditor();
  await checkFields();
  await checkProjects();
  await checkHTML();
  await checkCancel();
  await checkVideos();
  await checkResponsive();
  await page.waitForTimeout(200);
  assert(!workers.some(w=>!w.closed),'worker was not disposed');
  assert.deepEqual(allowedLinks,[]);
  stamp('encoder disposal and no unexpected requests');
  report.workerCount=workers.length;
  report.errors=errors;
  report.assets=[...new Set(requests)];
  await writeFile(join(out,'browser.json'),JSON.stringify(report,null,2)+'\n');
} catch(error) {
  console.error('Browser errors',errors.slice(-5));
  console.error('View',await page.locator('.toast,[data-job-title],[data-job-detail]').allTextContents().catch(()=>[]));
  await screenshot('failure').catch(()=>{});
  throw error;
} finally {
  await ctx.close();
  await browser.close();
  server?.close();
}

async function checkFields() {
  await selectTemplate('speaker');
  await field('name').fill('Desk radio');
  await field('brand').fill('Sound workshop');
  await field('headline').fill('Press');
  await field('highlight').fill('play.');
  await field('caption').fill('The volume is yours.');
  await field('action').fill('Open');
  await field('url').fill('javascript:alert(1)');
  await until(field('url'),'aria-invalid','true');
  await cmd('export').click();
  assert.equal(await page.locator('[data-export][open]').count(),0);
  assert.equal(await board.locator('a[href]').count(),0);
  await field('url').fill('https://example.org/launch');
  await range(field('accent'),'#92411e');
  await page.locator('nav [data-tab=source]').click();
  const edit=page.locator('[data-source]');
  const p=JSON.parse(await edit.inputValue());
  assert.equal(p.accent,'#92411e');
  assert.equal(p.brand,'Sound workshop');
  await edit.fill('{"bad":true}');
  await cmd('apply').click();
  assert((await page.locator('[data-source-error]').textContent()).length>5);
  await cmd('revert').click();
  assert.deepEqual(JSON.parse(await edit.inputValue()),p);
  p.headline='Hear it.';
  await edit.fill(JSON.stringify(p));
  await cmd('apply').click();
  await page.locator('nav [data-tab=design]').click();
  assert.equal(await field('headline').inputValue(),p.headline);
  const save=await downloadFrom(cmd('save'),filename(p,'json'));
  assert.deepEqual(parseProject(await readFile(save)),p);
  assert.equal(await page.locator('[data-state]').textContent(),'Downloaded');
  await selectTemplate('solar');
  await openProject(save);
  assert.equal(await field('name').inputValue(),p.name);
  assert.equal(await field('action').inputValue(),'Open');
  await openProject({name:'bad.motion.json',mimeType:'application/json',buffer:Buffer.from('{"version":9}')});
  assert.equal(await field('name').inputValue(),p.name);
  assert.match(await page.locator('.toast').textContent(),/version 1/);
  await page.locator('[data-open-image]').setInputFiles({
    name:'test.png',mimeType:'image/png',buffer:await page.locator('.thumb canvas').first().screenshot()});
  await page.locator('.asset-label:not([hidden])').waitFor();
  await until(page.locator('.motion-studio'),'aria-busy','false');
  const picture=await downloadFrom(cmd('save'),filename(p,'json'));
  const imported=parseProject(await readFile(picture));
  assert(imported.asset.src.startsWith('data:image/webp;base64,'));
  await cmd('remove-image').click();
  await openProject(picture);
  assert.equal(await page.locator('.asset-label span').textContent(),'test.png');
  assert.equal(await board.locator('[data-scene]').getAttribute('aria-label'),'Zoom in');
  await exportFile('png',imported);
  const image=await readFile(join(out,filename(imported,'png')));
  assert.equal(image.toString('ascii',1,4),'PNG');
  assert.equal(image.readUInt32BE(16),970);
  assert.equal(image.readUInt32BE(20),250);
  const html=await exportFile('html',imported);
  await checkPage(html,imported);
  stamp('copy, colors, project JSON, invalid imports, safe links, local save, image, still and HTML round trip');
}

async function checkProjects() {
  for(const key of Object.keys(workflows)) {
    await selectTemplate(key);
    for (const size of sizes) {
      await field('size').selectOption(size);
      const dims=dimensions(size);
      const canvas = board.locator('canvas');
      assert.deepEqual(await canvas.evaluate(c=>[c.width,c.height]),dims);
      const frames=[];
      for(const t of key==='solar'?[0,5]:[1.46,3]) {
        await range(scrub,t);
        const png=Buffer.from(await canvas.evaluate(c=>c.toDataURL().split(',')[1]),'base64');
        frames.push(png);
        await writeFile(join(out,key+'-'+size+'-'+t+'.png'),png);
      }
      assert.notDeepEqual(frames[0],frames[1]);
      assert.equal(await board.evaluate(root=>{
        const b=root.getBoundingClientRect();
        return Array.from(root.querySelectorAll('button:not([hidden]),a:not([hidden])')).every(el=>{
          const r=el.getBoundingClientRect();
          return r.width>0 && r.height>0 && r.right <= b.right+1 && r.left >= b.left-1 && r.top>=b.top-1 && r.bottom<=b.bottom+1;
        });
      }),true);
    }
    await field('size').selectOption('970x250');
    if (key!=='cardboard') {
      const project=newProject(key);
      const file=await exportFile('html',project);
      await checkPage(file,project);
    }
  }
  await selectTemplate('cardboard');
  stamp('three workflows in all seven sizes and independent product and explainer players');
}

async function checkPage(file,project,click=false) {
  const p=await ctx.newPage();
  try {
    await p.emulateMedia({reducedMotion:'reduce'});
    const before=requests.length;
    await p.goto(pathToFileURL(file).href,{waitUntil:'load'});
    const el=p.locator('main[data-ready=true]');
    await el.waitFor();
    assert.equal(await el.getAttribute('data-playing'),'false');
    assert.deepEqual(await el.locator('canvas').evaluate(c=>[c.width,c.height]),dimensions(project.size));
    const scene=el.locator('[data-scene]');
    const initial=await scene.getAttribute('aria-pressed');
    await scene.press('Space');
    assert.notEqual(await scene.getAttribute('aria-pressed'),initial);
    await scene.click();
    assert.equal(await scene.getAttribute('aria-pressed'),initial);
    if(project.url) {
      const cta=el.locator('a');
      assert.equal(await cta.getAttribute('href'),new URL(project.url).href);
      assert.equal(await cta.getAttribute('rel'),'noopener noreferrer');
      if(click) {
        allowedLinks.push(project.url);
        const [popup]=await Promise.all([ctx.waitForEvent('page'),cta.click()]);
        await popup.waitForLoadState();
        assert.equal(await popup.title(),'Local CTA test');
        assert(await popup.evaluate(()=>window.opener===null));
        await popup.close();
      }
    }
    assert.equal(before,requests.length);
    assert.equal(await p.evaluate(()=>typeof window.injection),'undefined');
  } finally {await p.close();}
}

async function checkHTML() {
  const project=newProject();
  await exportFile('png',project,true);
  for(const size of sizes) {
    const image=await readFile(join(out,filename({...project,size},'png')));
    assert.equal(image.toString('ascii',1,4),'PNG');
    assert.deepEqual([image.readUInt32BE(16),image.readUInt32BE(20)],dimensions(size));
  }
  stamp('seven PNG stills in one ZIP at their exact pixel dimensions');
  await exportFile('html',project,true);
  for(const size of sizes) {
    const p={...project,size};
    await checkPage(join(out,filename(p,'html')),p,size==='970x250');
  }
  const malicious={...project, name:'Test mark', brand:'</script><svg onload=alert(1)>',headline:'</script><script>injection=1</script>'};
  await openProject({name:'test.motion.json',mimeType:'application/json',buffer:Buffer.from(serialize(malicious))});
  await checkPage(await exportFile('html',malicious),malicious);
  await selectTemplate('cardboard');
  assert(!requests.some(path=>path.startsWith('ffmpeg/')));
  stamp('standalone files opened from disk, CTA intercepted locally, reduced motion, hostile text stays inert');
}

async function checkCancel() {
  await page.bringToFront();
  for (const mode of ['drawing','encoding']) {
    const previous=workers.length;
    await cmd('export').click();
    await page.locator('[data-format=mp4]').click();
    await cmd('render').click();
    if (mode==='encoding') {
      const start=Date.now();
      while (workers.length===previous && Date.now()-start<45_000) await page.waitForTimeout(25);
      assert.equal(workers.length,previous+1);
    }
    await cmd('cancel').click();
    await page.getByText('Export canceled',{exact:true}).waitFor();
    await cmd('cancel').click();
    await page.keyboard.press("Escape");
    if(mode==='encoding') {
      await page.waitForTimeout(150);
      assert.equal(workers.at(-1).closed,true);
    }
    assert.equal(await field('name').inputValue(),'Cardboard Studio');
  }
  stamp('cancellation during frame drawing and inside the FFmpeg worker');
}

// Sum process RSS in this test process tree only. Shared pages may be counted
// in multiple processes. This is a coarse diagnostic, never a per-tab guarantee.
function resident() {
  if(process.platform!=='linux') return null;
  try {
    const stats=execFileSync('ps',['-e','-o','pid=,ppid=,rss='],{encoding:'utf8'}).trim().split('\n')
      .map(s=>s.trim().split(/\s+/).map(Number));
    const tree=new Set([process.pid]);
    let sum=0,changed=true;
    while(changed){
      changed=false;
      for(const [pid,parent,rss] of stats) if(tree.has(parent) && !tree.has(pid)) {
        sum+=rss;tree.add(pid);changed=true;
      }
    }
    return Math.round(sum/1024);
  }catch{return null;}
}

async function checkVideos() {
  const list=[newProject(),newProject('speaker'),newProject('solar')];
  if (process.env.MOTION_TEST_BRIEF) list.push(parseProject(await readFile(process.env.MOTION_TEST_BRIEF)));
  for(const [index,project] of list.entries()){
    if(index===3) await openProject(process.env.MOTION_TEST_BRIEF);
    else await selectTemplate(project.template);
    assert.equal(await field('name').inputValue(),project.name);
    if (index===3) await checkPage(await exportFile('html',project),project);
    await page.evaluate(()=>{window.capture={};});
    const before=workers.length;
    const batch=index===0;
    const begin=Date.now(), baseline=resident();
    let peak=baseline;
    const timer=setInterval(()=>{peak=Math.max(peak,resident());},400);
    try {
      await exportFile('mp4',project,batch);
    } finally {clearInterval(timer);}
    const item={name:project.name,seconds:(Date.now()-begin)/1000,workers:workers.length-before,
      baselineMiB:baseline,peakMiB:peak,sizes:batch?sizes:[project.size]};
    report.videos.push(item);
    assert.equal(item.workers,item.sizes.length);
    const samples=await page.evaluate(()=>{ const entries=window.capture;window.capture=null;return entries; });
    for(const size of item.sizes) {
      const p={...project,size};
      const file=await readFile(join(out,filename(p,'mp4')));
      assert.equal(file.toString('ascii',4,8),'ftyp');
      assert(file.indexOf('moov')<file.indexOf('mdat'));
      await writeReference(out,p,samples[size]);
    }
    console.log('Rendered',JSON.stringify(item));
    stamp('browser MP4 '+project.name);
  }
  if(portable) assert.deepEqual(requests,[]);
  else assert(requests.includes('ffmpeg/ffmpeg-core.wasm'));
}

async function checkResponsive(){
  await selectTemplate('cardboard');
  const before=requests.length;
  await cmd('ai').click();
  await page.locator('[data-unavailable]').waitFor();
  assert(await page.locator('[data-generate]').isHidden());
  await page.keyboard.press('Escape');
  assert.equal(requests.length,before);
  stamp('manual editor explains offline AI without sending a request');
  for(const [width,height] of [[1280,720],[920,570],[768,520],[390,844],[320,380]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(120);
    await screenshot('studio-'+width);
    for(const sel of ['header','.transport','.canvas-tools','.workspace','.tracks']) {
      const dims=await page.locator(sel).evaluate(el=>[el.clientWidth,el.scrollWidth]);
      assert(dims[1]-dims[0]<=2,`${sel} overflows at ${width}px: ${dims}`);
    }
    if(width<800) {
      await cmd('inspector').click();
      await field('headline').waitFor();
      await page.keyboard.press('Escape');
      await cmd('templates').click();
      await template('solar').waitFor();
      await page.keyboard.press('Escape');
    }
  }
  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await board.locator('canvas').waitFor();
  assert.equal(await field('size').inputValue(),'300x600');
  await screenshot('studio-phone');
  await board.locator("[data-scene]").tap();
  await until(board,'data-pose','1.0000');
  stamp('six window sizes, accessible drawers and portrait default');
}
