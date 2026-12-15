// Native tools only inspect videos produced by a browser.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { verifyVideo } from './frames.mjs';
import { filename, sizes } from '../src/project.mjs';

const folder=process.argv[2] || 'artifacts/browser';
// Check this successful run only. Old downloads from a previous brief must not count.
const {videos,errors}=JSON.parse(await readFile(path.join(folder,'browser.json'),'utf8'));
assert.deepEqual(errors,[]);
const files=videos.flatMap(({name,sizes:list})=>list.map(size=>{
  assert(sizes.includes(size));
  return filename({name,size},'mp4');
})).sort();
assert.equal(new Set(files).size,files.length,'Use a distinct test project name');
for (const size of sizes) assert(files.includes('cardboard-studio-'+size+'.mp4'),'Run npm test first. Missing '+size);
const results=[];
for (const video of files) {
  const item=await verifyVideo(path.join(folder,video));
  console.log('PASS',item.video,item.frames,'frames, worst frame mean RGB error',item.worstRGB);
  results.push(item);
}
await writeFile(path.join(folder,'verified.json'),JSON.stringify(results,null,2)+'\n');
console.log('Verified',results.reduce((s,r)=>s+r.frames,0),'decoded frames at 2,048 points per frame.');
// A WebOS export can be checked against the standalone reference for the same
// scene. Different browser releases may rasterize glyphs a little differently.
for (const directory of process.argv.slice(3)) {
  const name='cardboard-studio-970x250.mp4';
  const item=await verifyVideo(path.join(directory,name),path.join(folder,name+'.reference.json'));
  console.log('PASS WebOS',directory,item.frames,'frames, worst frame mean RGB error',item.worstRGB);
  await writeFile(path.join(directory,'verified.json'),JSON.stringify([item],null,2)+'\n');
}
