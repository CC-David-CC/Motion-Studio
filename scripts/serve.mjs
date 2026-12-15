import { localAI, privateLauncher } from './ai.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { extname } from 'node:path';

const files = new Set(['index.html','demo.mjs','app/index.mjs','ffmpeg/worker.mjs',
  'ffmpeg/ffmpeg-core.js','ffmpeg/ffmpeg-core.wasm','ffmpeg/NOTICE.txt','ffmpeg/GPL-2.txt','app/OFL.txt','app/fflate-LICENSE.txt']);
const types = { '.mjs':'text/javascript', '.js':'text/javascript', '.wasm':'application/wasm',
  '.html':'text/html; charset=utf-8', '.txt':'text/plain; charset=utf-8' };
export const policy = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export async function serve(port = 0, ai = null) {
  const server = createServer(async (req,res) => {
    if (ai && req.url==='/api/design') return ai.handle(req,res);
    const path = req.url.split('?')[0];
    const name = path === '/' ? 'index.html' : path.slice(1);
    if (!['GET','HEAD'].includes(req.method) || !files.has(name) ||
        !/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host ?? '')) return res.writeHead(404).end();
    try {
      const data = await readFile(new URL('../dist/' + name, import.meta.url));
      res.writeHead(200, { 'Content-Type': types[extname(name)], 'Content-Length': data.length,
        'Content-Security-Policy':policy, 'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-store',
        'Referrer-Policy':'no-referrer', 'Cross-Origin-Resource-Policy':'same-origin' });
      res.end(req.method === 'GET' ? data : undefined);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve,reject) => server.once('error',reject).listen(port,'127.0.0.1',resolve));
  return { server, url:`http://127.0.0.1:${server.address().port}/` };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let ai=null;
  if (process.argv.includes('--ai')) {
    let key = process.env.WEBOS_API_KEY;
    if (process.argv.includes('--key-stdin')) {
      key='';
      for await (const chunk of process.stdin) key+=chunk;
      key=key.trim();
    }
    ai=localAI(key);
  }
  const {url} = await serve(Number(process.env.PORT || 4174),ai);
  if (ai) await privateLauncher(ai.launch(url));
  console.log('Motion Studio',url);
}
