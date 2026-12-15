import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { designPrompt, models, projectFromAI } from '../src/creative.mjs';
import { sizes, serialize, parseProject } from '../src/project.mjs';
import { localAI } from '../scripts/ai.mjs';
import { serve } from '../scripts/serve.mjs';
import { demo } from './design-fixture.mjs';

const input={brief:'A forest cabin',template:'auto',size:sizes[0],duration:5};
const content=patch=>JSON.stringify({...demo,...patch});

test('bounded prompts and original editable projects for all templates and formats',()=>{
  for (const template of ['cardboard','solar','speaker']) for(const size of sizes) {
    const options={...input,template,size,duration:10,brief:'"'.repeat(500)};
    assert(designPrompt(options).length<3000);
    const project=projectFromAI(content({template}),options);
    assert.equal(project.template,template);
    assert.equal(project.duration,10);
    assert.equal(project.size,size);
    assert.equal(project.url,'');
    assert.equal(project.asset,null);
    assert.deepEqual(parseProject(serialize(project)),project);
  }
  for (const patch of [{template:'other'},{size:'1x1'},{duration:'3'},{duration:11},{brief:' '},{brief:'a'.repeat(501)}])
    assert.throws(()=>designPrompt({...input,...patch}));
});

test('model data cannot supply links, files, markup, unsupported animation or extra fields',()=>{
  for (const patch of [{headline:'<script>'},{action:'https://example.com'},{asset:{}},{url:'https://example.com'},
    {brand:''},{template:'__proto__'},{palette:'constructor'},{motion:'x'},{easing:2},{keys:[]},{caption:'a'.repeat(81)}])
    assert.throws(()=>projectFromAI(content(patch),input));
  assert.throws(()=>projectFromAI('[]',input));
  assert.throws(()=>projectFromAI(content({template:'cardboard'}),{...input,template:'solar'}));
  assert.equal(projectFromAI('```json\n'+content({headline:'A tree',highlight:'tree'})+'\n```',input).headline,'A');
});

test('local metered path is opt-in, loopback, private and idempotent',async t=>{
  const key=randomUUID(), id=randomUUID();
  const calls=[];
  const ai=localAI(key,async(url,options)=>{
    assert.equal(options.headers.Authorization,'Bearer '+key);
    assert.equal(options.redirect,'error');
    calls.push(url);
    if (!options.body) return Response.json({data:[{id:models[0]}]});
    assert.equal(options.headers['Idempotency-Key'],id);
    const body=JSON.parse(options.body);
    assert.equal(body.max_tokens,300);
    assert.equal(body.messages[1].content,designPrompt(input));
    return Response.json({choices:[{message:{content:content({})}}],usage:{total_tokens:149,private:key}});
  });
  const {url,server}=await serve(0,ai);
  const plain=await serve();
  t.after(()=>{server.close();plain.server.close();});
  const headers={'Content-Type':'application/json',Origin:new URL(url).origin,'X-Motion-Session':ai.launch(url).split('=')[1]};
  const payload={...input,id,model:models[0]};
  const post=(change={},data=payload,host=url)=>fetch(host+'api/design',
    {method:'POST',headers:{...headers,...change},body:JSON.stringify(data)});
  assert.equal((await post({},payload,plain.url)).status,404);
  assert.equal((await post({'X-Motion-Session':'wrong'})).status,403);
  assert.equal((await post({Origin:'https://example.com'})).status,403);
  assert.equal((await post({}, {...payload,model:'different'})).status,400);
  assert.equal((await post({}, {...payload,asset:'private'})).status,400);
  assert.equal((await post({}, {...payload,brief:'x'.repeat(5000)})).status,413);
  assert.equal(calls.length,0);
  const response=await post();
  assert.equal(response.status,200);
  const text=await response.text();
  assert(!text.includes(key));
  assert.deepEqual(JSON.parse(text).counts,{total_tokens:149});
  assert.equal((await post()).status,409);
  assert.deepEqual(calls,['https://api.ksu.codes/v1/models','https://api.ksu.codes/v1/chat/completions']);
});
