import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCatalog} from '../src/catalog.js';
import {parse,parseList} from '../src/parse.js';
import {interpret} from '../src/intent.js';
import {batch,solve} from '../src/solve.js';
import {assertContract} from '../verify-contract.mjs';

const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8').replace(/^\uFEFF/,''));
const catalog=loadCatalog(read('data/catalog.json'));
const fixtures=[
  ['официальные','fixtures/examples.json','fixtures/example_answers.json'],
  ['первый аудит','fixtures/independent/requests.json','fixtures/independent/expected.json'],
  ['второй аудит','fixtures/independent/new_requests.json','fixtures/independent/new_expected.json']
];
for(const [name,input,gold] of fixtures){
  test(name+' — схема и результаты по всем ID',()=>{
    const requests=read(input),expected=read(gold);
    const actual=batch(requests,catalog);
    assertContract(requests,actual);
    assert.deepEqual(actual,requests.map(r=>expected.find(e=>e.request_id===r.request_id)));
    const shuffled=requests.map((r,index)=>({...r,request_id:'adhoc-'+index})).reverse();
    assert.deepEqual(batch(shuffled,catalog.slice().reverse()),actual.map((r,index)=>({...r,request_id:'adhoc-'+index})).reverse());
  });
}
const novel=[
  ['На завтра, пожалуйста, 10 кг филе куриной грудки, охлаждённое. Заморозку не берём','exact','P062'],
  ['На завтра, пожалуйста, 25 кг филе куриной грудки, охлаждённое. Заморозку не берём','no_match',null],
  ['25 кг охлаждённого филе куриной грудки, в крайнем случае допускаю замороженное','analog','P063'],
  ['25 кг охлаждённого филе куриной грудки, не допускается замороженное','no_match',null],
  ['Пастеризованное коровье молоко 3,2 процента, 12 литров','exact','P012'],
  ['Ультра-паст. коровье молоко 3,2 процента, 12 литров','exact','P013'],
  ['Сливочное масло 82,5%, полкило','exact','P023'],
  ['Полкило сливочного масла 82,5%, фасовкой 180 г','exact','P021'],
  ['Масло сливочное 82,5% 0,75 кг в пачках по 500 г','exact','P023'],
  ['Масло сливочное 82,5% 750 мл','no_match',null],
  ['2,5 шт куриных яиц С1','no_match',null],
  ['СЛИВКИ МОЛОЧНЫЕ 33%, 1500 МЛ','exact','P073'],
  ['Йогурт без сахара 1 л','no_match',null],
  ['Рис КРУГЛОЗЁРНЫЙ ДВА С ПОЛОВИНОЙ КГ','exact','P101']
];
for(const [text,status,id] of novel){
  test('Новая формулировка '+text,()=>{
    const actual=batch([{request_id:'probe',text}],catalog)[0];
    assert.equal(actual.status,status);
    assert.equal(actual.offer_id,id);
  });
}
test('Сложение внутри строки и разделение разных позиций',()=>{
  assert.equal(parseList('масло сливочное 1 кг и 200 г').length,1);
  assert.equal(parseList('1 кг масла сливочного и 200 г моцареллы').length,2);
  assert.equal(parse('три пачки сливочного масла по 180 г').packages,3);
  assert.equal(parse('три пачки сливочного масла по 180 г').packSize,180);
});
test('Разрешение и запрет в одной реплике требуют уточнения',()=>{
  const text='Филе грудки куриное охлаждённое 25 кг, можно замороженное, но заморозку не берём';
  assert.equal(solve(parse(text),catalog).reason,'conflict');
});
test('Диалог от запрета к аналогу и обратно',()=>{
  const original=parse('25 кг куриной грудки охлаждённой, замороженную нельзя');
  const permitted=interpret('Тогда можно замороженную',original).request;
  assert.equal(solve(permitted,catalog).options[0].offer.id,'P063');
  assert.equal(permitted.required.state,'охлаждённое');
  const revoked=interpret('Убери замену',permitted).request;
  assert.equal(solve(revoked,catalog).status,'no_match');
});
