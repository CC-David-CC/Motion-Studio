// Explicitly enabled on a user's own development computer. No arbitrary proxy,
// no credentials in the editor, no retry of a submission with an unknown outcome.
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { designPrompt, models, projectFromAI } from '../src/creative.mjs';
import { requestDesign } from './brief.mjs';

export async function privateLauncher(launch) {
  const folder='artifacts/local';
  await mkdir(folder,{recursive:true,mode:0o700});
  const tmp=folder+'/'+randomBytes(16).toString('hex');
  await writeFile(tmp,`<!doctype html><meta charset="utf-8"><title>Open Motion Studio</title>
<meta name="referrer" content="no-referrer"><script>location.replace(${JSON.stringify(launch)})</script>
<a href="${launch}">Open Motion Studio with AI</a>`,{flag:'wx',mode:0o600});
  await rename(tmp,folder+'/Open-Motion-Studio.html');
  console.log('AI enabled for this run. Open the private launcher at artifacts/local/Open-Motion-Studio.html');
}

export function localAI(key,send) {
  if (!key || /\s/.test(key)) throw Error('Set WEBOS_API_KEY or use --key-stdin.');
  const ticket=randomBytes(32).toString('hex');
  const seen=new Set();
  let running=false;
  async function handle(req,res) {
    const reply=(status,data={})=>{
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',
        'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'});
      res.end(JSON.stringify(data));
    };
    const origin='http://127.0.0.1:'+req.socket.localPort;
    if (req.method!=='POST' || req.headers.origin!==origin || 'http://'+req.headers.host!==origin ||
        req.headers['x-motion-session']!==ticket || req.headers['content-type']!=='application/json')
      return reply(403);
    let body, prompt;
    try {
      const chunks=[];
      let bytes=0;
      for await (const chunk of req) {
        bytes+=chunk.length;
        if (bytes>4096) return reply(413);
        chunks.push(chunk);
      }
      body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (Object.keys(body).sort().join()!=='brief,duration,id,model,size,template' ||
          !models.includes(body.model) || typeof body.id!=='string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(body.id))
        return reply(400);
      prompt=designPrompt(body);
    } catch { return reply(400); }
    if (running || seen.has(body.id)) return reply(409);
    seen.add(body.id);
    running=true;
    const stop=new AbortController();
    res.on('close',()=>stop.abort());
    try {
      const {text,counts}=await requestDesign(key,body.model,prompt,send,body.id,stop.signal);
      let project;
      try { project=projectFromAI(text,body); } catch { return reply(422); }
      return reply(200,{project,counts});
    } catch (error) {
      if (stop.signal.aborted) return;
      const code=Number(error.message?.match(/returned HTTP (\d+)\./)?.[1]);
      if (error.message==='Selected model is unavailable.') return reply(503);
      return reply([401,402,429].includes(code)?code:502);
    } finally { running=false; }
  }
  return {handle, launch:url=>url+'#studio='+ticket};
}
