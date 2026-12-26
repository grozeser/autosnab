import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCatalog} from '../src/catalog.js';
import {interpret} from '../src/intent.js';
import {parse,parseList} from '../src/parse.js';
import {basket,solve} from '../src/solve.js';

const catalog=loadCatalog(JSON.parse(readFileSync(new URL('../data/catalog.json',import.meta.url))));
for(const [phrase,id] of [
  ['Коровьего молока паст 3.2 нужно 12000 ml','P012'],
  ['Масла слив. 82, 5% нужно 750g','P022'],
  ['25 кг филе куриной грудки охл; можно замороженное','P063'],
  ['6 л ультра-паст. молока 3.2%','P013'],
  ['Сливки молочные 33%, 1.5 l','P073'],
  ['2 кг филе лосося охлаждённого',null],
  ['2 л козьего молока 3,2%',null],
  ['5 кг риса басмати',null],
  ['12 л стерилизованного молока 3,2%',null],
  ['25 кг филе куриной грудки охлаждённой, можно филе индейки замороженное',null],
  ['25 кг филе куриной грудки охлаждённой, можно замороженное, но заморозку не брать',null],
]){
  test(phrase,()=>assert.equal(solve(parse(phrase),catalog).options[0]?.offer.id??null,id));
}
test('Три упаковки масла требуют уточнения размера',()=>{
  const question=parse('Три упаковки масла');
  assert.equal(solve(question,catalog).status,'clarify');
});
test('Отрицательное количество не превращается в закупку, а дробь без нуля поддерживается',()=>{
  assert.equal(parse('− 2 кг риса').amount,undefined);
  assert.equal(parse('масло сливочное .75 кг').amount,750);
});
test('Нераспознанная позиция списка не теряется',()=>{
  const parsed=interpret('12 л пастеризованного молока 3,2% и 2 кг неизвестного продукта');
  assert.equal(parsed.intent,'basket');
  assert.deepEqual(basket(parsed.rows,catalog).missing,[2]);
});
test('Короткая правка количества сохраняет товар и жирность',()=>{
  const edit=interpret('900 г',parse('750 г масла сливочного 82,5%'));
  assert.equal(edit.intent,'revise');
  assert.equal(edit.request.amount,900);
  assert.equal(edit.request.required.fat,82.5);
});
test('Обычная кнопка подбора распознаёт список и считает полную корзину',()=>{
  const step=interpret('12 л пастеризованного молока 3,2% и 45 куриных яиц С1');
  assert.equal(step.intent,'basket');
  assert.equal(step.rows.length,2);
  assert.equal(basket(step.rows,catalog).options[0].total,198000);
  assert.equal(parseList('25 кг куриной грудки охл; можно замороженное').length,1);
});
