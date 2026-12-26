import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createGigaChat} from './gigachat.mjs';

const preview=process.argv.includes('--dist');
const root = new URL(preview?'./dist/':'./',import.meta.url);
const types = {html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',woff2:'font/woff2',txt:'text/plain'};
const publicPaths = /^\/(?:index\.html|sw\.js|src\/[a-z]+\.(?:js|css|svg)|src\/golos-(?:(?:cyr|latin|extra)\.woff2|ofl\.txt)|data\/catalog\.json)$/;
const port=Number(process.env.AUTOSNAB_PORT??4173);
const origin='http://127.0.0.1:'+port;
const key=process.env.AUTOSNAB_GIGACHAT_KEY;
const rewrite=!preview && key ? createGigaChat({key,ca:await readFile(new URL('./russian_trusted_root_ca_pem.crt',import.meta.url))}) : null;
function json(res,status,payload) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(payload));
}
createServer(async (req,res)=>{
  if(req.headers.host!=='127.0.0.1:'+port){res.writeHead(403).end();return;}
  if (rewrite && req.url==='/local-gigachat') {
    if(req.method==='GET'){json(res,200,{available:true});return;}
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'){
      res.writeHead(403).end();
      return;
    }
    let text='';
    req.setEncoding('utf8');
    try {
      for await(const part of req){
        text+=part;
        if(text.length>8_000){json(res,413,{error:'Слишком длинная заявка'});return;}
      }
      const data=JSON.parse(text);
      if(typeof data?.text!=='string'||!data.text.trim()||data.text.length>2000){
        json(res,400,{error:'Введите синтетическую заявку до 2000 символов'});
        return;
      }
      const cancel=new AbortController();
      res.once('close',()=>cancel.abort());
      const suggestion=await rewrite(data.text,cancel.signal);
      if(!res.destroyed) json(res,200,suggestion);
    } catch {if(!res.destroyed) json(res,503,{error:'GigaChat не ответил. Продолжите с локальным разбором.'});}
    return;
  }
  const path = req.url === '/' ? '/index.html' : req.url;
  if (!['GET','HEAD'].includes(req.method) || !publicPaths.test(path)) { res.writeHead(404).end(); return; }
  try {
    let file = await readFile(new URL('.'+path,root));
    if(rewrite&&path==='/index.html') file=file.toString('utf8').replace('id="cloud" class="text-button" hidden','id="cloud" class="text-button"');
    const mime=types[path.split('.').at(-1)];
    res.writeHead(200,{'Content-Type':mime.startsWith('font/')?mime:mime+'; charset=utf-8','X-Content-Type-Options':'nosniff'});
    res.end(req.method==='HEAD'?undefined:file);
  } catch { res.writeHead(404).end(); }
}).listen(port,'127.0.0.1',()=>console.log('АвтоСнаб · '+origin));
