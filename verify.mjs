import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {loadCatalog} from './src/catalog.js';
import {batch} from './src/solve.js';
import {assertContract} from './verify-contract.mjs';

const dir=resolve(process.argv[2]??'work/verification');
const browser=process.argv[3] ? resolve(process.argv[3]) : null;
mkdirSync(dir,{recursive:true});
const read=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
const catalog=loadCatalog(read('data/catalog.json'));
const groups=[
  ['official','fixtures/examples.json','fixtures/example_answers.json'],
  ['audit1','fixtures/independent/requests.json','fixtures/independent/expected.json'],
  ['audit2','fixtures/independent/new_requests.json','fixtures/independent/new_expected.json'],
  ['external-audit','fixtures/external-audit/requests.json','fixtures/external-audit/expected.json']
];
const totals=[];
for(const [name,input,gold] of groups){
  const requests=read(input),results=batch(requests,catalog);
  assertContract(requests,results);
  const output=join(dir,name+'.json');
  writeFileSync(output,JSON.stringify(results,null,2)+'\n');
  if(browser && name!=='external-audit'){
    const fromBrowser=read(join(browser,'browser-'+name+'.json'));
    assertContract(requests,fromBrowser);
    const byId=new Map(fromBrowser.map(row=>[row.request_id,row]));
    for(const result of results){
      const row=byId.get(result.request_id);
      for(const field of Object.keys(result)){
        const value=result[field];
        if(typeof value==='number'?Math.abs(value-row[field])>1e-6:value!==row[field]){
          throw new Error(name+' '+result.request_id+' '+field+' отличается в CLI и браузере');
        }
      }
    }
  }
  const audit=spawnSync(process.env.AUTOSNAB_PYTHON??'python',['fixtures/evaluate.py',gold,output],{encoding:'utf8'});
  if(audit.error) throw audit.error;
  if(audit.status!==0) throw new Error(audit.stderr);
  const score=JSON.parse(audit.stdout);
  const expected=new Map(read(gold).map(row=>[row.request_id,row]));
  const details=results.map((row,index)=>{
    const target=expected.get(row.request_id);
    const delta=Object.keys(row).filter(field=>typeof row[field]==='number'
      ? typeof target[field]!=='number'||Math.abs(row[field]-target[field])>1e-6
      : row[field]!==target[field]);
    return {request:requests[index],expected:target,result:row,differences:delta};
  });
  const exact=details.filter(row=>!row.differences.length).length;
  writeFileSync(join(dir,name+'-report.json'),JSON.stringify({name,exact,total:results.length,score,details},null,2)+'\n');
  totals.push({name,exact,total:results.length,score:score.automated_score_out_of_60});
  if(exact!==results.length) process.exitCode=1;
}
writeFileSync(join(dir,'summary.json'),JSON.stringify(totals,null,2)+'\n');
console.log(JSON.stringify(totals));
