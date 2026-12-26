import {readFileSync} from 'node:fs';
import {cpus} from 'node:os';
import {performance} from 'node:perf_hooks';
import {loadCatalog} from './src/catalog.js';
import {solve} from './src/solve.js';
import {interpret} from './src/intent.js';
import {parse,revise} from './src/parse.js';

const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8').replace(/^\uFEFF/,''));
const fixtures=read('./fixtures/independent/intent_holdout.json');
const catalog=loadCatalog(read('./data/catalog.json'));
const chicken=parse('25 кг куриной грудки охлаждённой, замороженную нельзя');
const contexts={chicken,analog:revise(chicken,'можно замороженную'),butter:parse('750 г масла сливочного 82,5%')};

function tryCase(row,classifier) {
  const [utterance,wantIntent,wantId,wantStatus,wantAmount,context='butter']=row;
  const decision=interpret(utterance,contexts[context],{classifier});
  const result=decision.request&&solve(decision.request,catalog);
  const option=result?.options[0];
  const id=result?.status==='clarify'?null:option?.offer.id??null;
  const status=result?.status??null;
  const amount=decision.request?.amount??null;
  return {utterance,context,wantIntent,haveIntent:decision.intent,wantId,id,wantStatus,status,wantAmount,amount,
    correct:decision.intent===wantIntent&&id===wantId&&status===wantStatus&&amount===wantAmount,
    unexpectedAnalog:status==='analog'&&wantStatus!=='analog',
    short:Boolean(option&&amount!==null&&option.delivered<amount)};
}
const repeats=60;
const only=[];
for(const classifier of [false,true]){
  for(let i=0;i<5;i++) for(const row of fixtures) tryCase(row,classifier);
  const timings=[];
  for(let i=0;i<repeats;i++) for(const row of fixtures){
    const start=performance.now();
    tryCase(row,classifier);
    timings.push(performance.now()-start);
  }
  timings.sort((a,b)=>a-b);
  const rows=fixtures.map(row=>tryCase(row,classifier));
  only.push({classifier,cases:rows.length,repeats,node:process.version,cpu:cpus()[0]?.model,
    intent:rows.filter(r=>r.haveIntent===r.wantIntent).length,full:rows.filter(r=>r.correct).length,
    amount:rows.filter(r=>r.amount===r.wantAmount).length,
    final:rows.filter(r=>r.id===r.wantId&&r.status===r.wantStatus).length,
    unexpectedAnalog:rows.filter(r=>r.unexpectedAnalog).length,short:rows.filter(r=>r.short).length,
    uncertain:rows.filter(r=>r.haveIntent==='uncertain').length,
    p50:timings[Math.ceil(timings.length*.50)-1],
    p95:timings[Math.ceil(timings.length*.95)-1],rows});
}
console.log(JSON.stringify(only,null,2));
