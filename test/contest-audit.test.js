import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCatalog} from '../src/catalog.js';
import {parse,parseList} from '../src/parse.js';
import {batch,basket,solve} from '../src/solve.js';

const json=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8').replace(/^\uFEFF/,''));
const raw=json('data/catalog.json');
const catalog=loadCatalog(raw);
// Candidate IDs are audited against product names in the catalog before the arithmetic.
const groups={
  'Молоко пастеризованное 3,2%':['P011 P012','l'],
  'Масло сливочное 82,5%':['P021 P022 P023','kg'],
  'Мука пшеничная в/с':['P031 P032 P033','kg'],
  'Яйца куриные С1':['P041 P042 P043','pcs'],
  'Яйца куриные C1':['P041 P042 P043','pcs'],
  'Томаты свежие сливка':['P051 P052','kg'],
  'Филе куриной грудки охлажденное':['P061 P062','kg'],
  'Сливки молочные 33%':['P071 P072 P073','l'],
  'Моцарелла для пиццы':['P081 P082','kg'],
  'Масло подсолнечное рафинированное':['P091 P092 P093','l'],
  'Рис круглозерный':['P101 P102 P103','kg'],
  'Молоко топлёное 3,2%':['','l'],
  'Томаты розовые свежие':['','kg'],
  'Рис длиннозерный пропаренный':['','kg']
};
function oracle(request_id,unit,needed,ids,{packages,analog=false}={}){
  const scale=unit==='pcs'?1:1000;
  const offers=raw.filter(row=>ids.split(' ').includes(row.offer_id)&&row.base_unit===unit);
  const candidates=[];
  for(const row of offers){
    const packSize=Math.round(row.pack_quantity*scale);
    for(let n=1;n<=row.stock_packs;n++){
      if(packages ? packages!==n : n*packSize<needed*scale) continue;
      candidates.push({request_id,status:analog?'analog':'exact',offer_id:row.offer_id,packs:n,
        quantity:n*packSize/scale,unit,total_rub:n*row.pack_price_rub});
      break;
    }
  }
  candidates.sort((a,b)=>a.total_rub-b.total_rub||a.offer_id.localeCompare(b.offer_id));
  return candidates[0]??{request_id,status:'no_match',offer_id:null,packs:null,quantity:null,unit,total_rub:null};
}

test('1318 эталонов сверены с сырым каталогом независимым перебором упаковок',()=>{
  const requests=json('fixtures/external-audit/requests.json');
  const expected=json('fixtures/external-audit/expected.json');
  const independent=requests.map(({request_id,text})=>{
    const quantity=text.match(/^(.+) (\d+) (?:кг|л|шт)$/u);
    if(quantity){
      const [ids,unit]=groups[quantity[1]];
      return oracle(request_id,unit,Number(quantity[2]),ids);
    }
    if(text.endsWith('1/2 л')) return oracle(request_id,'l',.5,'P071 P072 P073');
    if(text.endsWith('3 упаковки по 180 г')) return oracle(request_id,'kg',0,'P021',{packages:3});
    const fillet=text.match(/(\d+) кг, замороженное подойдет$/u);
    assert.ok(fillet,text);
    const exact=oracle(request_id,'kg',Number(fillet[1]),'P061 P062');
    return exact.status==='exact'?exact:oracle(request_id,'kg',Number(fillet[1]),'P063',{analog:true});
  });
  assert.deepEqual(expected,independent);
  assert.deepEqual(batch(requests,catalog),independent);
});

test('Яйца от 1 до 500 штук, знаки категории и границы запасов',()=>{
  const requests=Array.from({length:500},(_,index)=>({
    request_id:String(index+1),text:'Привезите яйца куриные '+['С1','c‑1','C 1','с\u00a01'][index%4]+' '+(index+1)+' шт'
  }));
  for(const row of requests)row.text=row.text.replace('‑','-');
  assert.deepEqual(batch(requests,catalog),requests.map(row=>oracle(row.request_id,'pcs',Number(row.request_id),'P041 P042 P043')));
});

for(const [text,amount] of [
  ['1 500 г пшеничной муки',1500],['12 000 мл молока',12000],['1000 шт яиц С1',1000],
  ['Сливки ½ л',500],['Мука ¼ кг',250],['Мука ¾ кг',750],['Мука 1 1/2 кг',1500],
  ['Молоко пол-литра',500],['Мука полкило',500],['Полтора литра молока',1500],
  ['Два с половиной килограмма муки',2500],['Килограмм двести граммов муки',1200],
  ['1 л 500 мл сливок',1500],['Дюжина яиц С1',12],['Две дюжины яиц первой категории',24],
  ['Полтора десятка яиц',15],['Три десятка куриных яиц',30],['Пара килограммов муки',2000],
  ['Полтора кило масла',1500]
]) test(text,()=>assert.equal(parse(text).amount,amount));

test('Некорректные дроби и ограничения замены',()=>{
  assert.equal(parse('Сливки 2/0 л').amount,undefined);
  assert.equal(parse('Сливки −1/2 л').amount,undefined);
  const request=parse('Филе грудки куриное охлажденное 25 кг, можно замороженное, но только индейку');
  assert.equal(solve(request,catalog).status,'no_match');
});

test('Корзина с 11 независимо обеспеченными строками',()=>{
  const requests=Array.from({length:11},()=>parse('Масло сливочное 82,5% 1 кг, по 1 кг'));
  const plan=basket(requests,catalog);
  assert.equal(plan.options[0].picks.length,11);
  assert.equal(plan.options[0].total,11*92000);
  assert.equal(basket(parseList('12 л пастеризованного молока 3,2% и 45 куриных яиц С1'),catalog).options[0].total,198000);
});

test('Отложенная проверка 12 новых формулировок после фиксации алгоритма',()=>{
  const examples=[
    ['К десерту привезите полтора литра молочных сливок 33%', 'l',1.5,'P071 P072 P073'],
    ['Будьте добры, мука пшеничная 1-го сорта, 3 кг','kg',3,'P034'],
    ['Для печи нужна моцарелла для пиццы, 4 кг','kg',4,'P081 P082'],
    ['9 л рафинированного подсолнечного масла к пятнице','l',9,'P091 P092 P093'],
    ['Пожалуйста, 4 кг свежих сливовидных помидоров','kg',4,'P051 P052'],
    ['К завтраку 95 штук куриных яиц C-1','pcs',95,'P041 P042 P043'],
    ['На кухню 2 л миндального молока','l',2,''],
    ['Розовые помидоры, свежие, 3 кг','kg',3,''],
    ['К празднику нужны 45 штук куриных яиц C2','pcs',45,''],
    ['На сегодня 2 литра пастеризованного молока без сахара','l',2,''],
    ['Круглозёрный рис, 7 кг на плов','kg',7,'P101 P102 P103'],
    ['25 кг охлаждённой куриной грудки, можно замороженную, но только индейку','kg',25,'']
  ];
  assert.deepEqual(batch(examples.map(([text],i)=>({request_id:'extra-'+i,text})),catalog),
    examples.map(([,unit,amount,ids],i)=>oracle('extra-'+i,unit,amount,ids)));
});
