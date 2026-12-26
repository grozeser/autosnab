import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {loadCatalog} from './src/catalog.js';
import {batch} from './src/solve.js';

const json=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
const file=path=>new URL(path,import.meta.url);
const catalog=loadCatalog(json(file('./data/catalog.json')));
const files=process.argv.slice(2);
if(files.length!==0&&files.length!==2) throw new Error('npm run audit -- requests.json expected.json');
const audit=json(file('./fixtures/audit_cases.json'));
const groups=files.length===2
  ? [['Пользовательские',json(resolve(files[0])),json(resolve(files[1]))]]
  : [
    ['Организаторы',json(file('./fixtures/examples.json')),json(file('./fixtures/example_answers.json'))],
    ['Аудит T01–T12',audit.slice(0,12).map(x=>x.request),audit.slice(0,12).map(x=>x.expected)],
    ['Дополнительные случаи',audit.slice(12).map(x=>x.request),audit.slice(12).map(x=>x.expected)]
  ];
for(const [title,requests,expected] of groups){
  const actual=batch(requests,catalog);
  const gold=new Map(expected.map(x=>[x.request_id,x]));
  let passed=0;
  for(const [index,response] of actual.entries()){
    const target=gold.get(response.request_id);
    const differences=target?Object.keys(target).filter(key=>target[key]!==response[key]):['request_id'];
    if(!differences.length) passed++;
    console.log(JSON.stringify({набор:title,строка:response.request_id,запрос:requests[index].text,ожидание:target,ответ:response,отличия:differences}));
  }
  console.log(title+' — '+passed+'/'+expected.length);
  if(passed!==expected.length||actual.length!==expected.length) process.exitCode=1;
}
