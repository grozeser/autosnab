import {normalize} from './catalog.js';
import {parse,parseList,revise} from './parse.js';

const training = {
  revise:[
    'пересчитай пожалуйста на другое количество','измени количество в текущей заявке',
    'уменьши объем заказа','увеличь объем по этой позиции','оставь тот же товар и поставь другой вес',
    'давай вместо прежнего количества','скорректируй объем до 12 кг','сделай теперь 4 литра',
    'только охлажденное','разреши замороженное','можно замороженное','отмени замену',
    'поменяй фасовку','поправь жирность у выбранной позиции'
  ],
  explain:[
    'почему выбран этот поставщик','почему этот вариант дешевле','объясни выбор',
    'покажи как рассчитана стоимость','откуда такая сумма','из чего сложилась цена',
    'зачем столько упаковок','откуда взялся излишек','расскажи почему именно это предложение'
  ],
  new:[
    'нужна новая заявка','подбери товар для кухни','начнем новую закупку',
    'хочу купить молоко','собери заказ с нуля','новый товар','нужно заказать продукты',
    'отдельная заявка на поставку','подбери другую позицию'
  ]
};

function features(text) {
  const clean=normalize(text).replace(/\d+(?:\.\d+)?/g,' ').replace(/[^а-яa-z]+/g,' ').trim();
  const result = new Map();
  for (const word of clean.split(' ')) {
    if (!word) continue;
    const padded='^'+word+'$';
    const grams=[word,...Array.from({length:padded.length-2},(_,i)=>padded.slice(i,i+3))];
    for (const item of grams) result.set(item,(result.get(item)??0)+1);
  }
  const norm=Math.hypot(...result.values()) || 1;
  for (const [item,count] of result) result.set(item,count/norm);
  return result;
}
const vectors=Object.entries(training).flatMap(([intent,examples])=>examples.map(text=>({intent,vector:features(text)})));

export function classify(text) {
  const vector=features(text);
  const scores=new Map();
  for (const {intent,vector:sample} of vectors) {
    let score=0;
    for (const [feature,value] of vector) score+=value*(sample.get(feature)??0);
    scores.set(intent,Math.max(score,scores.get(intent)??0));
  }
  const [[intent,score],[,runnerUp]]=Array.from(scores).sort((a,b)=>b[1]-a[1]);
  return score>=0.29 && score-runnerUp>=0.07 ? intent : 'uncertain';
}

export function interpret(text,previous,{classifier=true}={}) {
  const bounded=text.trim();
  if (bounded.length>2_000) throw new Error('Сократите сообщение до 2000 символов');
  const rows=parseList(bounded);
  if(rows.length>1) return {intent:'basket',rows};
  const intent=classifier?classify(bounded):'uncertain';
  const request=parse(bounded);
  const explicitEdit = /^(?:а\s+)?(?:давай|тогда|лучше|вместо|исправь|поменяй|увеличь|уменьши|пересчитай|можно|только|нельзя|допускается|без\s+(?:замороз|замен)|убери\s+замен|отмени\s+замен)/iu.test(bounded);
  const quantityOnly=/^\d+(?:[.,]\d+)?\s*(?:кг|гр?|мл|л|шт\.?|штук)\s*$/iu.test(bounded);
  if (request.product && (!previous||request.product!==previous.product||(!explicitEdit&&request.amount))) {
    return {intent:'new',request};
  }
  if (previous && (explicitEdit||quantityOnly||intent==='revise')) {
    const next=revise(previous,bounded);
    if (next.product) return {intent:'revise',request:next};
  }
  if(previous && intent==='explain') return {intent};
  return request.product ? {intent:'new',request} : {intent:'uncertain'};
}
