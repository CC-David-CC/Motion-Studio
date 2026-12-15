import {test} from 'node:test';
import assert from 'node:assert/strict';
import {maxBytes,newProject,serialize} from '../src/project.mjs';
import {workspace,workspacePath} from '../src/files.mjs';

const path='Documents/sample.motion.json';
const data=new TextEncoder().encode(serialize(newProject()));
const file={data,sha256:'a'.repeat(64),acceptedRevision:'revid.5'};
const version={bytes:data.length,sha256:file.sha256,acceptedRevision:file.acceptedRevision};
const binding={owner:'person',path,sha256:file.sha256,acceptedRevision:file.acceptedRevision};
function mock() {
  let valid=true;
  const session={public:{kind:'registered',sub:'person'}};
  const calls=[];
  const files={
    async version(){return version;},
    async read(){return file;},
    async write(...args){calls.push(args);return {...version,acceptedRevision:'revid.6'};},
  };
  const storage={
    workspaceOwner:()=>session.public.sub,
    workspaceFileContext:async()=>({owner:'person',valid:()=>valid,files}),
    pickWorkspaceFile:async opts=>opts.foldersOnly?'/Documents':'/'+path,
  };
  const ui={prompt:async()=> 'sample'};
  const controller=new AbortController();
  const host={session:()=>session,storage,ui};
  return {api:workspace(host,controller.signal),host,controller,files,calls,invalidate(){valid=false;}};
}

test('workspace paths are bounded and stay within My Files',()=>{
  assert.equal(workspacePath('/'+path),path);
  for(const input of ['//'+path,'foo.motion.json/','../'+path,'a//b.motion.json','a/./b.motion.json',
    'file.txt','.x.motion.json','test%.motion.json','bad\\name.motion.json','x'.repeat(245)+'.motion.json',null,{}])
    assert.throws(()=>workspacePath(input));
});

test('read verifies the inspected version, size and strict project envelope',async()=>{
  const {api,files}=mock();
  assert.deepEqual(await api.open('project'),{project:newProject(),binding});
  files.read=async()=>({...file,acceptedRevision:'revid.6'});
  await assert.rejects(api.open('project'),/changed/);
  files.read=async()=>({...file,data:new Uint8Array(0)});
  await assert.rejects(api.open('project'),/changed/);
  let read=false;
  files.read=async()=>{read=true;};
  files.version=async()=>({...version,bytes:maxBytes+1});
  await assert.rejects(api.open('project'),/up to/);
  assert.equal(read,false);
});

test('new save is create-only and replacement supplies both revision and digest',async()=>{
  const {api,calls,controller}=mock();
  const project=newProject();
  const next=await api.save(project);
  assert.equal(next.path,path);
  assert.deepEqual(calls[0],[path,data,null,{signal:controller.signal,previousRevision:null}]);
  await api.save(project,binding);
  assert.deepEqual(calls[1],[path,data,file.sha256,{signal:controller.signal,previousRevision:'revid.5'}]);
});

test('canceled picker or filename has no side effects',async()=>{
  const {api,host,calls}=mock();
  host.ui.prompt=async()=>null;
  assert.equal(await api.save(newProject()),null);
  host.storage.pickWorkspaceFile=async()=>null;
  assert.equal(await api.open('project'),null);
  assert.equal(await api.save(newProject()),null);
  assert.deepEqual(calls,[]);
});

test('stale revisions and existing destinations cannot be overwritten or automatically retried',async()=>{
  const {api,files}=mock();
  let writes=0;
  files.write=async()=>{writes++;throw Object.assign(Error(),{status:409});};
  await assert.rejects(api.save(newProject(),binding),/Save as/);
  await assert.rejects(api.save(newProject()),/already taken/);
  assert.equal(writes,2);
});

test('a lost response reconciles only verified identical bytes and never replays',async()=>{
  const {api,files}=mock();
  let writes=0;
  files.write=async()=>{writes++;throw Error('connection lost');};
  assert.deepEqual(await api.save(newProject(),binding),binding);
  assert.equal(writes,1);
  files.read=async()=>({...file,data:new Uint8Array(file.data.length)});
  await assert.rejects(api.save(newProject(),binding),/unconfirmed/);
  assert.equal(writes,2);
});

test('session, owner, valid context and abort signal are checked across awaits',async()=>{
  const a=mock();
  a.host.session=()=>({public:{kind:'registered',sub:'person'}});
  await assert.rejects(a.api.open('project'),{name:'AbortError'});
  const b=mock();
  b.host.storage.pickWorkspaceFile=async()=>{b.invalidate();return '/Documents';};
  await assert.rejects(b.api.save(newProject()),{name:'AbortError'});
  assert.deepEqual(b.calls,[]);
  const c=mock();
  c.files.write=async()=>{c.controller.abort();return version;};
  await assert.rejects(c.api.save(newProject(),binding),{name:'AbortError'});
  const d=mock();
  d.files.read=async()=>{d.host.storage.workspaceOwner=()=> 'other';return file;};
  await assert.rejects(d.api.open('project'),{name:'AbortError'});
  const e=mock();
  await assert.rejects(e.api.save(newProject(),{...binding,owner:'another'}),/another account/);
  assert.deepEqual(e.calls,[]);
});

test('desktop opens only the selected account revision and tracks file bindings',async()=>{
  const {api,host}=mock();
  const calls=[];
  host.w={};
  host.desktop={updateAccountFileBinding(w,resource){calls.push([w,resource]);}};
  assert.equal(await api.launch(),null);
  host.w.launchContext={version:1,storage:'account',...binding};
  assert.deepEqual((await api.launch()).binding,binding);
  api.bind(binding);
  api.bind(null);
  assert.deepEqual(calls,[[host.w,binding],[host.w,{owner:'person',path:null,sha256:null}]]);
  host.w.launchContext.acceptedRevision='revid.4';
  await assert.rejects(api.launch(),/changed/);
  for (const change of [{sha256:'b'.repeat(64)},{owner:'other'},{storage:'mirror'},{path:'/absolute.motion.json'},
                         {version:7},{sha256:null}]) {
    host.w.launchContext={version:1,storage:'account',...binding,...change};
    await assert.rejects(api.launch());
  }
  host.w.launchContext={version:1,storage:'account',owner:binding.owner,path,restore:true};
  assert.deepEqual((await api.launch()).binding,binding);
});
