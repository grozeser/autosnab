import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCatalog} from '../src/catalog.js';
import {parse,revise,parseList} from '../src/parse.js';
import {batch,batchReport,solve,basket} from '../src/solve.js';
const catalog=loadCatalog(JSON.parse(readFileSync(new URL('../data/catalog.json',import.meta.url))));
const cases=[
  ['Филе грудки куриное охлажденное 25 кг, замороженное нельзя','no_match',null,null,null,'kg',null],
  ['Филе грудки куриное охлажденное 10 кг, можно замороженное','exact','P062',2,10,'kg',3600],
  ['Молоко пастеризованное 3,2% 2 л без лактозы','no_match',null,null,null,'l',null],
  ['Сливки безлактозные 33% 1 л','no_match',null,null,null,'l',null],
  ['Масло сливочное 82,5% 1 кг 200 г','exact','P021',7,1.26,'kg',1323],
  ['Мука пшеничная высшего сорта 2,001 кг','exact','P031',2,4,'kg',268],
  ['Молоко пастеризованное 3.2% 30.001 л','no_match',null,null,null,'l',null],
  ['Молоко пастеризованное 3.2% 30 л','exact','P012',5,30,'l',2640],
  ['Сливки молочные 33% 1 л 500 мл','exact','P073',3,1.5,'l',720],
  ['Масло сливочное 82,5% 750г, только по 180 г','exact','P021',5,.9,'kg',945],
  ['Нужно 45 куриных яиц C1','exact','P041',5,50,'pcs',550],
  ['Мука пшен. в/с 9000г','exact','P032',1,10,'kg',590]
];
for(const [index,[text,status,offer_id,packs,quantity,unit,total_rub]] of cases.entries()){
  const request_id='T'+String(index+1).padStart(2,'0');
  test(request_id+' '+text,()=>assert.deepEqual(batch([{request_id,text}],catalog),[{request_id,status,offer_id,packs,quantity,unit,total_rub}]));
}
test('Запреты и последующее явное разрешение меняют только состояние',()=>{
  const text='Филе грудки куриное охлажденное 25 кг';
  for (const prohibition of ['нельзя замороженное','замороженное нельзя','замороженную нельзя']) {
    const initial=parse(text+', '+prohibition);
    assert.deepEqual(initial.prohibited,{state:'замороженное'});
    assert.equal(solve(initial,catalog).reason,'stock');
    const changed=revise(initial,'допускается заморозка');
    assert.equal(solve(changed,catalog).status,'analog');
    assert.equal(solve(changed,catalog).options[0].offer.id,'P063');
  }
  assert.equal(solve(parse(text+', допускается заморозка'),catalog).status,'analog');
});
test('Отсутствующее свойство исключает неподтверждённое предложение',()=>{
  for (const [text,property] of [
    ['Молоко пастеризованное 3,2% 2 л в стекле','container'],
    ['Масло сливочное солёное 82,5% 750 г','salt'],
    ['Помидоры черри жёлтые 1 кг','color']
  ]) {
    const result=solve(parse(text),catalog);
    assert.equal(result.status,'no_match',text);
    assert.equal(result.excluded.some(x=>x.differences?.some(d=>d.field===property&&d.actual===undefined)),true);
  }
  assert.equal(solve(parse('Молоко пастеризованное 3,2% 2 л'),catalog).status,'exact');
});
test('Разряды, десятки, единицы и опечатка С0',()=>{
  assert.equal(parse('килограмм двести сливочного масла строго 82,5%').amount,1200);
  assert.equal(parse('Мука пшен. в/с 9 000 г').amount,9000);
  assert.equal(solve(parse('Яйца куриные СО 30 шт'),catalog).options[0].offer.id,'P044');
  assert.equal(solve(parse('масло сливочное 750 мл'),catalog).reason,'unit');
  assert.equal(solve(parse('масло сливочное 750 г только по 180 мл'),catalog).reason,'unit');
});
test('Пакет изолирует нераспознанную строку, оставляет корректные и запрещает дубли',()=>{
  const report=batchReport([
    {request_id:'x',text:'Рис круглозерный 6 кг'},
    {request_id:'y',text:'Два десятка куриных яиц С1'},
    {request_id:'z',text:'Дайте чего-нибудь'},
    {request_id:'n',text:'Мука пшеничная 0 кг'}
  ],catalog);
  assert.equal(report.results[0].status,'exact');
  assert.deepEqual(report.results[1],{request_id:'y',status:'exact',offer_id:'P041',packs:2,quantity:20,unit:'pcs',total_rub:220});
  assert.equal(report.results[2].status,'no_match');
  assert.deepEqual(report.issues.map(x=>[x.row,x.blocking]),[[3,true],[4,false]]);
  assert.throws(()=>batchReport([{request_id:'a',text:''},{request_id:'a',text:''}],catalog),/повторяется/);
});
test('Корзина считает ограничение общего остатка',()=>{
  const rows=parseList('30 л молока 3.2% пастеризованного\n30 л молока 3.2% пастеризованного');
  assert.equal(basket(rows,catalog).options.length,0);
});
