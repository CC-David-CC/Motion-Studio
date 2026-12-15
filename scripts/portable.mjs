import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const file=name=>readFile('dist/'+name,'utf8');
const embed = async entry => (await build({
  bundle:true,write:false,entryPoints:['dist/'+entry],target:'es2022',...(entry.includes('worker') ? {format:'iife', define:{'import.meta.url':'self.location.href'}} : {format:'esm'}),minify:true,charset:'utf8',
})).outputFiles[0].text.replace(/<\/script/gi,'<\\/script');

const core=(await readFile('dist/ffmpeg/ffmpeg-core.wasm')).toString('base64');
const worker=await embed('ffmpeg/worker.mjs');
const editor=await embed('demo.mjs');
const notices=await Promise.all(['app/OFL.txt','app/fflate-LICENSE.txt','ffmpeg/NOTICE.txt','ffmpeg/GPL-2.txt'].map(file));
const policy="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src 'none'; img-src data: blob:; font-src data:; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'";
const base=await file('index.html');
const html=base.replace('<title>',`<meta http-equiv="Content-Security-Policy" content="${policy}"><title>`)
  .replace('<script type="module" src="./demo.mjs"></script>',()=>`
<script type="application/json" id="motion-notices">${JSON.stringify(notices).replaceAll('<','\\u003c')}</script>
<script type="application/octet-stream" id="motion-core">${core}</script>
<script type="text/plain" id="motion-worker">${worker}</script>
<script type="module">${editor}</script>`);
await mkdir('artifacts/offline',{recursive:true});
const name='Motion-Studio.html';
const digest=createHash('sha256').update(html).digest('hex');
await writeFile('artifacts/offline/'+name,html);
await writeFile('artifacts/offline/'+name+'.sha256',digest+'  '+name+'\n');
console.log('Portable editor at artifacts/offline/'+name, (Buffer.byteLength(html)/2**20).toFixed(1)+' MiB');
