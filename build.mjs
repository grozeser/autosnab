import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const base=new URL('./',import.meta.url);
const out=new URL('./dist/',base);
const files=['index.html','src/favicon.svg','src/basic.css','src/golos-cyr.woff2','src/golos-latin.woff2','src/golos-extra.woff2','src/golos-ofl.txt',
  'src/app.js','src/catalog.js','src/parse.js','src/solve.js',
  'src/intent.js','src/import.js','src/cartworker.js','data/catalog.json'];
const hash=createHash('sha256');
for(const file of files) {
  const content=await readFile(new URL(file,base));
  const destination=new URL(file,out);
  await mkdir(new URL('./',destination),{recursive:true});
  await writeFile(destination,content);
  hash.update(file).update(content);
}
const cacheId='autosnab-'+hash.digest('hex').slice(0,12);
const script=`
const version=${JSON.stringify(cacheId)};
const scope=self.registration.scope;
const paths=${JSON.stringify(['./',...files])}.map(file=>new URL(file,scope).href);
const key=scope+'::'+version;
self.addEventListener('install',event=>event.waitUntil(caches.open(key).then(cache=>cache.addAll(paths.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(
  keys.filter(name=>name.startsWith(scope+'::autosnab-')&&name!==key).map(name=>caches.delete(name))
)).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||!paths.includes(event.request.url))return;
  event.respondWith(caches.open(key).then(cache=>cache.match(event.request)).then(found=>found??fetch(event.request)));
});
`;
await writeFile(new URL('sw.js',out),script);
console.log('Готова статическая сборка '+cacheId+' в dist/');
