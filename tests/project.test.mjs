import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dimensions, filename, maxBytes, newProject, parseProject, poseAt, safeLink, serialize, sizes, validate, workflows } from '../src/project.mjs';
import { imageSize } from '../src/media.mjs';
import { layout } from '../src/render.mjs';
import { standalone } from '../src/export.mjs';
import { fromCopy, requestBrief, models } from '../scripts/brief.mjs';

test('each starter, layout and keyframe is reversible and seekable', () => {
  assert.equal(sizes.length,7);
  assert.equal(Object.keys(workflows).length,3);
  for(const template of Object.keys(workflows)) for(const size of sizes) {
    const p = newProject(template,size);
    const bytes=new TextEncoder().encode(serialize(p));
    assert.deepEqual(parseProject(bytes),p);
    assert.equal(filename(p,'html'),p.name.toLowerCase().replaceAll(' ','-')+'-'+size+'.html');
    const [w,h]=dimensions(p.size);
    assert(w%2===0 && h%2===0);
    const l=layout(p);
    for(const box of [l.primary,l.secondary,l.scene].filter(Boolean)) {
      const [x,y,width,height] = box;
      assert(x>=0 && y>=0 && x+width<=w && y+height<=h,box);
    }
    for (const [t,v] of p.keys) assert(Math.abs(poseAt(p,t*p.duration)-v)<1e-8);
    assert.equal(poseAt(p,-100),p.keys[0][1]);
    assert.equal(poseAt(p,200),p.keys.at(-1)[1]);
    for(let i=0;i<=150;i++) assert(poseAt(p,i/30)>=0 && poseAt(p,i/30)<=1);
  }
});

test('reject unknown fields, malformed input, invalid timing and non-portable data', () => {
  const p=newProject();
  for(const patch of [{version:2},{name:''},{template:'__proto__'},{size:'800x450'},{color:'#123456'},
    {ink:'#456'},{duration:10.4},{duration:1},{duration:4.444},{duration:NaN},{x:Infinity},{scale:49},
    {easing:'constructor'},{keys:[[0,1],[.2,1],[.201,0],[1,0]]},{keys:[[0,-1],[1,0]]},{keys:[]},
    {brand:'a\nb'},{headline:'X'.repeat(40)},{url:'javascript:alert(1)'},{asset:{name:'a',src:'https://example.org/p.png'}}])
    assert.throws(()=>serialize({...p,...patch}),JSON.stringify(patch));
  for (const bad of ['[', 'null', '{}', '{"__proto__":{"polluted":true}}', new Uint8Array([255]),
    ' '.repeat(maxBytes+1), new Uint8Array(maxBytes+1)]) assert.throws(()=>parseProject(bad));
  assert.equal({}.polluted,undefined);
  assert.equal(validate({...p,duration:7.3}).duration,7.3);
  assert.equal(filename({...p,name:'../../ ☀!'},'json'),'motion.motion.json');
});

test('only explicit HTTPS links without credentials can be opened', () => {
  for (const link of ['https://example.com?x=1&y=2','https://cardboard.ksu.codes/']) assert(safeLink(link));
  for (const link of ['https://bad@test.com','https://a:p@test.com','/a','http://a','javascript:alert(1)',
    'data:text/html,x','https://example.org\n',' https://a','https://a\\@b',null,'https:///path']) assert.equal(safeLink(link),'');
});

test('HTML keeps user text in inert data, including script terminators and Unicode', async () => {
  const p = {...newProject(),name:'</title><script>throw 1</script>',headline:'</script><script>throw 2</script>'};
  const html=await standalone(p,{media:{plates:{}},player:'void 0',licenses:'notice',stageStyle:''}).text();
  assert.doesNotMatch(html,/<script>throw/);
  const data=JSON.parse(html.match(/id="motion-data">([^<]+)<\/script>/)[1]);
  assert.deepEqual(data.project,p);
  assert.equal((html.match(/<script/g)||[]).length,2);
});

test('inspect still image dimensions without decoding external resources', async () => {
  const sample=await readFile(new URL('../src/art/roof.webp',import.meta.url));
  const [w,h,type]=imageSize(sample);
  assert.equal(type,'webp');
  assert(w>600 && h>160);
  assert.equal(imageSize(new Uint8Array(26)),null);
  assert.equal(imageSize(sample.subarray(0,12)),null);
  const animated=sample.slice();
  animated[20]|=2;
  if (animated.toString('ascii',12,16)==='VP8X') assert.equal(imageSize(animated),null);
});

const sampleCopy={brand:'Sky Plot',headline:'Lift a layer.',highlight:'layer.',caption:'Rooftop gardens.',action:'Explore'};
test('optional AI helper accepts copy only and repairs a duplicated emphasis', () => {
  const p=fromCopy(JSON.stringify(sampleCopy));
  assert.equal(p.url,'');
  assert.equal(p.headline,'Lift a');
  for (const patch of [{url:'https://ksu.codes'},{asset:null},{brand:''},{action:3},{headline:'x'.repeat(130)}])
    assert.throws(()=>fromCopy(JSON.stringify({...sampleCopy,...patch})));
  assert.throws(()=>fromCopy('html'));
});

test('metered call is explicit, bounded, refuses redirects and never puts a key in a project',async()=>{
  let calls=0;
  const fake = async (url,opts)=>{
    assert.equal(opts.redirect,'error');
    assert.equal(opts.headers.Authorization,'Bearer synthetic-test-only');
    calls++;
    if (calls===1) {
      assert.equal(url,'https://api.ksu.codes/v1/models');
      return Response.json({data:[{id:models[0]}]});
    }
    assert.equal(url,'https://api.ksu.codes/v1/chat/completions');
    const body=JSON.parse(opts.body);
    assert.equal(body.model,models[0]);
    assert.equal(body.max_tokens,150);
    assert.equal(body.messages[1].content,'fake brief');
    assert.ok(opts.headers['Idempotency-Key']);
    return Response.json({usage:{total_tokens:7},choices:[{message:{content:JSON.stringify(sampleCopy)}}]});
  };
  const result=await requestBrief('synthetic-test-only',models[0],'fake brief',fake);
  assert.equal(calls,2);
  assert.equal(result.counts.total_tokens,7);
  assert.doesNotMatch(serialize(result.project),/synthetic-test-only/);
  await assert.rejects(requestBrief('',models[0],'fake brief',fake));
  await assert.rejects(requestBrief('test','unknown','fake brief',fake));
  await assert.rejects(requestBrief('test',models[1],'fake brief',async()=>new Response('test',{status:401})),/401/);
  assert.equal(calls,2);
});
