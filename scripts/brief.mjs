// Optional, explicit, metered KSU call. Neither this client nor its key is shipped to browsers.
import { open, mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { newProject, serialize, validate } from '../src/project.mjs';

import { models } from '../src/creative.mjs';
export { models };
const base = 'https://api.ksu.codes/v1/';
const fields = ['brand', 'headline', 'highlight', 'caption', 'action'];
const instruction = 'Write one concise architecture ad in English. Output exactly one JSON object. Use only these string fields: brand (1–18 chars), headline (first part only, 1–14 chars), highlight (a NEW word to finish the headline, e.g. "home."), caption (1–40 chars), action (1–14 chars). No markdown. The two parts concatenate with one space. Example: headline "Build a", highlight "home.". Do not repeat the final word. The button separates a miniature building into floors.';

export function fromCopy(content) {
  let copy;
  try { copy = JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')); } catch { /* fail closed */ }
  if (!copy || Object.keys(copy).length !== fields.length ||
      fields.some(k => typeof copy[k] !== 'string' || !copy[k].trim())) throw Error('Model returned invalid ad copy.');
  const title = copy.headline.trim();
  const last = ' ' + copy.highlight.trim();
  if (title.toLowerCase().endsWith(last.toLowerCase()) && title.length > last.length)
    copy.headline = title.slice(0, -last.length).trimEnd();
  // The service can supply plain text only, never links, assets, code or paths.
  return validate({ ...newProject(), ...copy, name: copy.brand, url: '' });
}

export async function requestBrief(key, model, brief, send = fetch) {
  if (typeof brief!=='string' || !brief.trim() || brief.length > 500) throw Error('Give a short brief of 1–500 characters.');
  const {text,counts}=await complete(key,model,instruction,brief,150,send);
  return {project:fromCopy(text), model, counts};
}

export function requestDesign(key,model,prompt,send=fetch,id=randomUUID(),signal) {
  if (typeof prompt!=='string' || !prompt.trim() || prompt.length>3000) throw Error('Check the design prompt.');
  return complete(key,model,'Create a Motion Studio design. Return only JSON.',prompt,300,send,id,signal);
}

async function complete(key,model,system,brief,max_tokens,send,id=randomUUID(),signal) {
  if (!models.includes(model)) throw Error('Choose llm-49 or llm-60 GPU.');
  if (!key || /\s/.test(key)) throw Error('Set WEBOS_API_KEY or use --key-stdin.');
  const timeout=AbortSignal.timeout(90_000);
  async function api(path, body) {
    const headers = { Authorization: 'Bearer ' + key };
    if (body) Object.assign(headers, { 'Content-Type': 'application/json', 'Idempotency-Key': id });
    const result = await send(base + path, {
      headers, redirect: 'error', signal: signal ? AbortSignal.any([signal,timeout]) : timeout,
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    if (!result.ok) throw Error(`KSU ${path} returned HTTP ${result.status}.`);
    return result.json();
  }
  const list = await api('models');
  if (!list.data?.some(m => m.id === model)) throw Error('Selected model is unavailable.');
  const response = await api('chat/completions', {
    model, messages: [{ role: 'system', content: system }, { role: 'user', content: brief }],
    max_tokens, stream: false, reasoning_effort: 'off', temperature: 0.3,
  });
  const text=response.choices?.[0]?.message?.content;
  if (typeof text!=='string' || text.length>4096 || text.includes(key)) throw Error('Model returned invalid content.');
  const counts = {};
  for (const name of ['prompt_tokens', 'completion_tokens', 'total_tokens']) {
    if (Number.isSafeInteger(response.usage?.[name])) counts[name] = response.usage[name];
  }
  return { text, model, counts };
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    'key-stdin': { type: 'boolean' }, model: { type: 'string', default: models[0] },
    out: { type: 'string', default: 'artifacts/brief.motion.json' }, help: { type: 'boolean' },
  } });
  if (values.help || positionals.length !== 1 || !values.out.endsWith('.motion.json')) {
    console.log('npm run brief -- [--key-stdin] [--model qwen4-llm-49-gpu] [--out artifacts/brief.motion.json] "Short ad brief"');
    console.log('Sends your brief to the metered KSU API. Uses WEBOS_API_KEY by default.');
    process.exitCode = values.help ? 0 : 1;
    return;
  }
  let key = process.env.WEBOS_API_KEY;
  if (values['key-stdin']) {
    key = '';
    for await (const chunk of process.stdin) key += chunk;
    key = key.trim();
  }
  await mkdir('artifacts', { recursive: true });
  const out = await open(values.out, 'wx', 0o600);
  try {
    const { project, model, counts } = await requestBrief(key, values.model, positionals[0]);
    await out.writeFile(serialize(project));
    console.log(JSON.stringify({ model, counts, saved: values.out }));
  } catch (error) {
    const { unlink } = await import('node:fs/promises');
    await unlink(values.out);
    throw error;
  } finally { await out.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error.code === 'EEXIST' ? 'Choose a new output filename.' :
      /^(KSU |Check |Model |Choose |Set |Give |Selected )/.test(error.message) ? error.message : 'Could not generate a brief. Check the network, options and output path.');
    process.exitCode = 1;
  });
}
