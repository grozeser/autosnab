import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCatalog} from '../src/catalog.js';
import {parse,parseList,revise} from '../src/parse.js';
import {batch,solve,basket} from '../src/solve.js';
import {asRequests,parseTable} from '../src/import.js';
const json=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
const catalog=loadCatalog(json('data/catalog.json'));
const pick=(query,source=catalog)=>solve(parse(query),source);

test('Официальные 24 заявки и независимость от ID и порядка',()=>{
  const questions=json('fixtures/examples.json');
  const answers=json('fixtures/example_answers.json');
  assert.deepEqual(batch(questions,catalog),answers);
  const rename=x=>({...x,request_id:'new-'+x.request_id});
  assert.deepEqual(batch(questions.map(rename).reverse(),catalog.slice().reverse()),answers.map(rename).reverse());
});

test('Отказ от замены и правка сохраняют остальные требования',()=>{
  const first=parse('Двадцать пять кг охлаждённого филе куриной грудки, можно замороженное');
  assert.equal(solve(first,catalog).options[0]?.offer.id,'P063');
  assert.equal(solve(revise(first,'Только охлаждённое'),catalog).status,'no_match');
  const butter=parse('750 г масла сливочного 82,5%');
  assert.equal(solve(revise(butter,'Давай 500 г вместо 750 г'),catalog).options[0]?.offer.id,'P023');
  assert.equal(pick('три пачки сливочного масла 82,5%').status,'clarify');
});

test('Равная общая цена и проверка границы остатка',()=>{
  const source=catalog.map(o=>o.id==='P021'?{...o,price:18400,stock:5}:o);
  const query='750 г сливочного масла 82,5%';
  assert.equal(pick(query,source).options[0]?.offer.id,'P021');
  source.find(o=>o.id==='P021').stock=4;
  assert.equal(pick(query,source).options[0]?.offer.id,'P022');
});
test('Корзина учитывает минимумы и считает доставку по поставщику',()=>{
  const req=parseList('12 л пастеризованного молока 3,2% и 45 куриных яиц С1');
  const result=basket(req,catalog).options;
  assert.deepEqual(result.map(x=>[x.total,x.shipping,x.picks.map(p=>p.offer.id)]),[
    [198000,0,['P011','P043']], [209000,35000,['P011','P042']]
  ]);
  assert.equal(basket([parse('45 яиц С1')],catalog).options[0].total,95000);
});

test('Импорт сохраняет десятичную запятую, кавычки и единицы',()=>{
  const rows=parseTable('Товар;Количество;Единица\r\n"Молоко 3,2%, паст.";12;л\r\nЯйца С1;45;шт');
  assert.deepEqual(asRequests(rows),['Молоко 3,2%, паст. 12 л','Яйца С1 45 шт']);
});
