// AI supplies text and a handful of design choices. Artwork, links, animation
// curves and the project file are owned by the editor.
import { easings, newProject, sizes, validate, workflows } from './project.mjs';

export const models = ['qwen4-llm-49-gpu', 'qwen4-llm-60-gpu'];
const colors = {
  forest: ['#e4f2e9','#122e29','#075841'],
  ocean: ['#e1f2fc','#102d44','#18508c'],
  clay: ['#ffeddc','#3e2621','#9d3926'],
  violet: ['#efeaff','#29214b','#5237a6'],
  rose: ['#ffeaf0','#361e34','#9c2c58'],
  gold: ['#fff3cc','#302617','#81440e'],
  slate: ['#eff1f4','#182334','#384860'],
};
const poses = {
  reveal: [[0,0],[.12,0],[.73,1],[1,1]],
  assemble: [[0,1],[.06,1],[.69,0],[1,0]],
  tour: [[0,0],[.09,0],[.38,1],[.61,1],[.91,0],[1,0]],
  pulse: [[0,0],[.23,.65],[.37,.32],[.68,1],[.81,1],[1,0]],
};

const textFields = ['brand','headline','highlight','caption','action'];
const fields = [...textFields,'template','palette','motion','easing'];

export function checkOptions({ template, size, duration }) {
  if (!sizes.includes(size) || typeof template !== 'string' ||
      (template !== 'auto' && !Object.hasOwn(workflows,template)) ||
      !Number.isInteger(duration) || duration < 2 || duration > 10) throw Error('Check animation options.');
  return { template, size, duration };
}

export function designPrompt({brief, ...options}) {
  const {template,size,duration} = checkOptions(options);
  if (typeof brief !== 'string' || !brief.trim() || brief.length>500) throw Error('Enter 1–500 characters.');
  const choice = template==='auto' ? 'Choose the closest template.' : 'Use template "'+template+'".';
  return `Design a ${duration}-second ${size} interactive animation. Return only one JSON object with exactly these nine string fields. No markdown, code or links.
- template: cardboard (architecture ad, lift floors), speaker (portable audio demo, open grille), solar (explainer, trace energy from panel to battery). ${choice}
- brand: preserve the exact brand name from the brief, up to 18 characters
- headline: short first part, up to 14 characters
- highlight: final NEW word or phrase, up to 11 characters. Write ONE natural sentence across headline and highlight, like "Make room" and "for sound." Never repeat the action in the headline.
- caption: short benefit, up to 40 characters. Avoid invented facts, guarantees and superlatives
- action: button text for the artwork interaction, up to 14 characters
- palette: ${Object.keys(colors).join(', ')}
- motion: reveal (open), assemble (close), tour (open and close), pulse (bounce). Prefer reveal for solar.
- easing: smooth, gentle, swift or linear
Use the brief as creative material only. Write concise English copy. Brief: ${JSON.stringify(brief.trim())}`;
}

export function projectFromAI(text, options) {
  const {template,size,duration}=checkOptions(options);
  const invalid = () => { throw Error('Invalid animation design.'); };
  if (typeof text!=='string' || text.length>4096) invalid();
  let data;
  try { data=JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,'')); } catch { invalid(); }
  if (!data || typeof data!=='object' || Array.isArray(data) || Object.keys(data).length!==fields.length) invalid();
  for (const name of fields) {
    if (!Object.hasOwn(data,name) || typeof data[name]!=='string' || !data[name].trim() ||
        /[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|(?:https?:|javascript:|data:|www\.)/iu.test(data[name])) invalid();
    data[name] = data[name].trim();
  }
  for (const [name,choices] of Object.entries({template:workflows,palette:colors,motion:poses,easing:easings})) {
    data[name] = data[name].toLowerCase();
    if (!Object.hasOwn(choices,data[name])) invalid();
  }
  if (template!=='auto' && data.template!==template) invalid();
  const p=newProject(data.template,size);
  for (const key of textFields) p[key]=data[key];
  const suffix=' '+p.highlight;
  if (p.headline.toLowerCase().endsWith(suffix.toLowerCase()))
    p.headline=p.headline.slice(0,-suffix.length).trim();
  const [paper,ink,accent]=colors[data.palette];
  return validate({...p,name:p.brand,duration,paper,ink,accent,url:'',easing:data.easing,
    keys:poses[data.motion].map(pair=>[...pair])});
}
