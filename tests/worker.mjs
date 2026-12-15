// Runs only from the temporary WebOS lab's private working directory.
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { requestDesign, models } from '../scripts/brief.mjs';
import { demo } from './design-fixture.mjs';

let input='';
for await (const part of process.stdin) input+=part;
const {prompt}=JSON.parse(input);
if (!existsSync('test-worker') || !prompt.includes('Design a ')) process.exit(1);
let text;
if (existsSync('fixture-key')) {
  // Allow exactly one model submission, with only this synthetic test brief.
  if (!prompt.endsWith('Brief: "Sun Path: explain solar power charging a battery. Use gold and a gentle reveal."'))
    process.exit(1);
  writeFileSync('sent','1',{flag:'wx'});
  const key=readFileSync('fixture-key','utf8');
  unlinkSync('fixture-key');
  const result=await requestDesign(key,models[0],prompt);
  writeFileSync('usage.json',JSON.stringify({model:result.model,counts:result.counts}));
  text=result.text;
} else {
  const flag=existsSync('test-mode')?readFileSync('test-mode','utf8'):'';
  if (flag==='fail') process.exit(1);
  if (flag==='delay') await delay(1600);
  text=flag==='invalid'?'{}':JSON.stringify({...demo,template:'solar',brand:'Sun Path',
    headline:'Put the sun',highlight:'to work.',caption:'From roof to battery.',action:'Trace energy',
    palette:'gold',motion:'reveal'});
}
process.stdout.write(JSON.stringify({text}));
