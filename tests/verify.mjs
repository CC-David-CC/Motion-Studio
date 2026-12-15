// Native tools only inspect videos produced by a browser.
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { verifyVideo } from './frames.mjs';
import { sizes } from '../src/project.mjs';

const folder=process.argv[2] || 'artifacts/browser';
const files=(await readdir(folder)).filter(f=>f.endsWith('.mp4')).sort();
for (const size of sizes) assert(files.includes('cardboard-studio-'+size+'.mp4'),'Run npm test first. Missing '+size);
const results=[];
for (const video of files) {
  const item=await verifyVideo(path.join(folder,video));
  console.log('PASS',item.video,item.frames,'frames, worst frame mean RGB error',item.worstRGB);
  results.push(item);
}
await writeFile(path.join(folder,'verified.json'),JSON.stringify(results,null,2)+'\n');
console.log('Verified',results.reduce((s,r)=>s+r.frames,0),'decoded frames at 2,048 points per frame.');
