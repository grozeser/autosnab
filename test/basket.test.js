import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCatalog} from '../src/catalog.js';
import {parse} from '../src/parse.js';
import {basket,selectOffers} from '../src/solve.js';

const catalog=loadCatalog(JSON.parse(readFileSync(new URL('../data/catalog.json',import.meta.url))));
const tariff={S1:[60000,20000],S2:[60000,35000],S3:[100000,0],S4:[100000,30000],S5:[0,0]};

function exhaustive(requests,source,options=requests.map(r=>selectOffers(r,source).options)){
  let combinations=[[]];
  for (const line of options) combinations=combinations.flatMap(row=>line.map(x=>[...row,x]));
  return combinations.flatMap(row=>{
    const totals={}, used={};
    for (const {offer,cost,packs} of row) {
      totals[offer.supplier]=(totals[offer.supplier]??0)+cost;
      used[offer.id]=(used[offer.id]??0)+packs;
      if (used[offer.id]>offer.stock) return [];
    }
    const suppliers=Object.entries(totals);
    if (suppliers.some(([id,value])=>value<tariff[id][0])) return [];
    return [{total:suppliers.reduce((sum,[id,value])=>sum+value+tariff[id][1],0),key:row.map(x=>x.offer.id).join(',')}];
  }).sort((a,b)=>a.total-b.total||a.key.localeCompare(b.key)).slice(0,2);
}
test('Отсечение сохраняет два лучших результата полного перебора',()=>{
  const values=[
    '5 л пастеризованного молока 3,2%','45 штук яиц С1','3 кг риса круглозерного',
    '750 г сливочного масла 82,5%','7 л молочных сливок 33%'
  ].map(parse);
  const combinations=values.flatMap(a=>values.flatMap(b=>values.map(c=>[a,b,c])));
  const lowStock=catalog.map(o=>o.id==='P043'?{...o,stock:1}:o);
  for (const source of [catalog,lowStock]) {
    for (const rows of combinations) {
      assert.deepEqual(basket(rows,source).options.map(({total,key})=>({total,key})),exhaustive(rows,source));
    }
  }
});

test('Полный независимый перебор 100 корзин с фиксированным seed',()=>{
  let seed=4173;
  const random=max=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed%max;
  };
  for(let trial=0;trial<100;trial++){
    const source=Array.from({length:6},(_,index)=>({
      id:'T'+index,product:index<3?'мука':'рис',unit:'kg',traits:{},
      supplier:'S'+(1+random(5)),price:[10000,30000,60000][random(3)],
      size:[500,1000,2000][random(3)],stock:random(5)
    }));
    const rows=Array.from({length:2+random(3)},()=>{
      const product=random(2)?'мука':'рис';
      return {product,unit:'kg',productUnit:'kg',amount:500*(1+random(6)),required:{},prohibited:{},allowed:{}};
    });
    const candidates=rows.map(({product,amount})=>source.filter(o=>o.product===product).flatMap(offer=>{
      let packs=1;
      while(packs*offer.size<amount) packs++;
      return packs<=offer.stock?[{offer,packs,cost:packs*offer.price}]:[];
    }));
    assert.deepEqual(basket(rows,source).options.map(({total,key})=>({total,key})),exhaustive(rows,source,candidates),String(trial));
  }
});
