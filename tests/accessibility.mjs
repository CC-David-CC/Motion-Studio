import { chromium } from 'playwright';
import { serve } from '../scripts/serve.mjs';
import assert from 'node:assert/strict';

const {server,url}=await serve();
const browser=await chromium.launch();
const page = await browser.newPage({viewport:{width:1380,height:900}});
const errors = [];
page.on('pageerror',error=>errors.push(error.message));
page.on('console',m=>{ if(m.type()==='error') errors.push(m.text().slice(0,190)); });
const cmd=name=>page.locator(`[data-cmd="${name}"]`);
const results=[];
async function check(view) {
  const list=await page.evaluate(async()=>{
    const audit=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
    return audit.violations.map(issue=>({
      id:issue.id,help:issue.help,count:issue.nodes.length,
      nodes:issue.nodes.slice(0,3).map(n=>[n.target,n.failureSummary]),
    }));
  });
  if (list.length) {
    console.log(view,JSON.stringify(list).slice(0,1800));
    results.push({view,list});
  } else console.log('PASS',view);
}

try {
  await page.addInitScript({path:'node_modules/axe-core/axe.min.js'});
  await page.goto(url);
  await page.locator('.motion-studio[data-ready=true]').waitFor();
  await check('Design');
  await page.locator('nav [data-tab=motion]').click();
  await check('Motion');
  await page.locator('nav [data-tab=source]').click();
  await check('JSON editor');
  await cmd('export').click();
  await check('Export');
  await page.keyboard.press('Escape');
  await cmd('help').click();
  await check('Offline guide');
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:390,height:844});
  await cmd('templates').click();
  await check('Phone templates');
  await page.keyboard.press('Escape');
  assert(await cmd('templates').evaluate(el=>el.matches(':focus')));
  await cmd('inspector').click();
  await page.locator('nav [data-tab=design]').click();
  await check('Phone inspector');
  await page.keyboard.press('Escape');
  assert(await cmd('inspector').evaluate(el=>el.matches(':focus')));
  await check('Phone workspace');
  assert.deepEqual(errors,[]);
  assert.equal(results.length,0);
} finally {
  await browser.close();
  server.close();
}
