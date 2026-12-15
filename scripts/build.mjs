import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises';
import bounds from '../src/art/bounds.json' with {type:'json'};

const read = file => readFile(file,'utf8');
const encode = async file => (await readFile(file)).toString('base64');
const sans = 'node_modules/@fontsource-variable/dm-sans';
const display = 'node_modules/@fontsource/dm-serif-display';
const media = {
  sans:await encode(sans+'/files/dm-sans-latin-wght-normal.woff2'),
  display:await encode(display+'/files/dm-serif-display-latin-400-italic.woff2'),
  plates:Object.fromEntries(await Promise.all(Object.keys(bounds).map(async name =>
    [name,await encode('src/art/'+name+'.webp')]))),
};
const licenses = [await read(sans+'/LICENSE'), await read(display+'/LICENSE')].join('\n\n');
const stageStyle = await read('src/stage.css');
const shared = { bundle:true, target:'es2022', minify:true, write:false, charset:'utf8' };
const player = (await build({...shared, entryPoints:['src/player.mjs'], format:'iife'})).outputFiles[0].text;
const bundle = {media, licenses, stageStyle, player, css:await read('src/style.css')};
const app = await build({...shared, entryPoints:['src/index.mjs'], format:'esm', plugins:[{
  name:'studio-media', setup(b) {
    b.onResolve({filter:/^studio:bundle$/},() => ({path:'bundle',namespace:'studio'}));
    b.onLoad({filter:/.*/,namespace:'studio'},() => ({contents:JSON.stringify(bundle),loader:'json'}));
  },
}]});
const core = 'node_modules/@ffmpeg/core/dist/esm/';
const wasm = await readFile(core+'ffmpeg-core.wasm');
if (createHash('sha256').update(wasm).digest('hex') !== '9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7')
  throw Error('Unexpected FFmpeg core.');

await mkdir('dist/app',{recursive:true});
await mkdir('dist/ffmpeg',{recursive:true});
await Promise.all([
  writeFile('dist/app/index.mjs',app.outputFiles[0].contents),
  writeFile('dist/app/OFL.txt',licenses),
  copyFile('node_modules/fflate/LICENSE','dist/app/fflate-LICENSE.txt'),
  copyFile('src/demo.mjs','dist/demo.mjs'),
  copyFile('src/index.html','dist/index.html'),
  copyFile('src/worker.mjs','dist/ffmpeg/worker.mjs'),
  copyFile(core+'ffmpeg-core.js','dist/ffmpeg/ffmpeg-core.js'),
  writeFile('dist/ffmpeg/ffmpeg-core.wasm',wasm),
  copyFile('legal/NOTICE.txt','dist/ffmpeg/NOTICE.txt'),
  copyFile('legal/GPL-2.txt','dist/ffmpeg/GPL-2.txt'),
]);
console.log(`Built editor (${Math.ceil(app.outputFiles[0].contents.length/1024)} KiB) and on-demand FFmpeg (${(wasm.length/2**20).toFixed(1)} MiB).`);
