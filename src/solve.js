import { inferUnit,parse } from './parse.js';

const byPrice = (a,b) => a.cost-b.cost || (a.offer.id < b.offer.id ? -1 : a.offer.id > b.offer.id ? 1 : 0);
const asBase = (value, unit) => value / (unit === 'pcs' ? 1 : 1000);

export function selectOffers(request, catalog) {
  const exact = [], analog = [], excluded = [];
  if(request.conflict) return {options:[],excluded,reason:'conflict'};
  if(request.amountError) return {options:[],excluded,reason:'amount'};
  if (!request.product) return {options: [], excluded, reason:'product'};
  if (request.productUnit !== request.unit || (request.packRequired&&request.packUnit!==request.unit)) return {options: [], excluded, reason:'unit'};
  for (const offer of catalog) {
    if (offer.product !== request.product || offer.unit !== request.unit) {
      if (offer.category?.toLowerCase()===request.product) excluded.push({id:offer.id,reason:'type'});
      continue;
    }
    if(request.packSize!=null&&request.packSize!==offer.size) {
      excluded.push({id:offer.id,reason:'pack',size:offer.size});
      continue;
    }
    const differences = Object.entries(request.required).filter(([field,value]) => offer.traits[field] !== value);
    const forbidden = Object.entries(request.prohibited).filter(([field,value]) => offer.traits[field] === value);
    const allowed = differences.every(([field]) => request.allowed[field]?.value != null
      && request.allowed[field].value === offer.traits[field]);
    if (forbidden.length || !allowed) {
      excluded.push({id:offer.id,reason:'properties',differences:differences.map(([field,wanted])=>({field,wanted,actual:offer.traits[field]})),forbidden});
      continue;
    }
    const packs = request.packages ?? Math.ceil(request.amount / offer.size);
    if (packs > offer.stock || !Number.isSafeInteger(packs) || packs <= 0) {
      excluded.push({id:offer.id, reason:'stock', stock:offer.stock, packs});
      continue;
    }
    const delivered = offer.size * packs;
    (differences.length ? analog : exact).push({
      offer,packs,delivered,cost:offer.price*packs,
      excess:request.packages ? 0 : delivered-request.amount,
      changes:differences.map(([field,from])=>({field,from,...request.allowed[field]}))
    });
  }
  return {options:(exact.length ? exact : analog).sort(byPrice), excluded, status:exact.length ? 'exact' : 'analog'};
}

export function solve(request,catalog) {
  const {options,excluded,status,reason} = selectOffers(request,catalog);
  if (request.packages && request.packSize == null && new Set(options.map(x=>x.offer.size)).size > 1) {
    return {status:'clarify', options, excluded};
  }
  if (!options.length) return {status:'no_match',options,excluded,reason:reason ??
    (excluded.some(offer=>offer.reason==='stock') ? 'stock' :
     excluded.some(offer=>offer.reason==='pack') ? 'pack' : excluded.length ? 'properties' : 'product')};
  const shown=options.slice(0,3);
  for(const candidate of shown) verifySelection(request,candidate,status);
  return {status, options:shown,excluded};
}

function verifySelection(request,pick,status) {
  const {offer,packs,delivered,cost,excess}=pick;
  const changes=Object.entries(request.required).filter(([field,value])=>offer.traits[field]!==value);
  const expectedPacks=request.packages??Math.ceil(request.amount/offer.size);
  if(offer.product!==request.product||offer.unit!==request.unit||
     (request.packSize!=null&&offer.size!==request.packSize)||
     (status==='exact')!==(!changes.length)||
     changes.some(([field])=>request.allowed[field]?.value!==offer.traits[field]||offer.traits[field]==null)||
     Object.entries(request.prohibited).some(([field,value])=>offer.traits[field]===value)||
     packs!==expectedPacks||!Number.isSafeInteger(packs)||packs<1||packs>offer.stock||
     delivered!==offer.size*packs||cost!==offer.price*packs||
     excess!==(request.packages?0:delivered-request.amount)||excess<0) {
    throw new Error('Внутренняя проверка заявки не пройдена. Повторите расчёт.');
  }
}

export function batchReport(records,catalog) {
  if (!Array.isArray(records)) throw new Error('Пакет должен быть массивом заявок');
  const ids = new Set();
  for(const [index,record] of records.entries()) {
    const {request_id,text}=record??{};
    if (typeof request_id !== 'string' || !request_id.trim() || typeof text !== 'string') {
      throw new Error('Строка '+(index+1)+': нужны текстовые request_id и text');
    }
    if(ids.has(request_id)) throw new Error('Строка '+(index+1)+': повторяется request_id '+request_id);
    ids.add(request_id);
  }
  const results=[],issues=[];
  for(const [index,{request_id,text}] of records.entries()){
    let request,problem;
    try { request=parse(text); }
    catch(error) { problem=error.message; }
    const unit=request?.unit??inferUnit(text);
    if(!unit) {
      issues.push({row:index+1,request_id,message:problem??'Не удалось определить базовую единицу. Укажите кг, л или шт.',blocking:true});
      continue;
    }
    const hasQuantity=Boolean(request?.amount||request?.packages);
    if(!hasQuantity) issues.push({row:index+1,request_id,message:problem??request?.amountError??'Не указано положительное количество',blocking:false});
    const result = hasQuantity ? solve(request,catalog) : {status:'no_match'};
    const best = ['exact','analog'].includes(result.status) ? result.options[0] : null;
    results.push({
      request_id, status:best ? result.status : 'no_match',offer_id:best?.offer.id ?? null,
      packs:best?.packs ?? null,quantity:best ? asBase(best.delivered,unit) : null,
      unit,total_rub:best ? best.cost/100 : null
    });
  }
  return {results,issues};
}

export function batch(records,catalog) {
  const {results,issues}=batchReport(records,catalog);
  const blocked=issues.filter(issue=>issue.blocking);
  if(blocked.length) throw new Error(blocked.map(issue=>'Строка '+issue.row+' ('+issue.request_id+'): '+issue.message).join('\n'));
  return results;
}

const tariffs = {S1:[600,200],S2:[600,350],S3:[1000,0],S4:[1000,300],S5:[0,0]};

export function basket(requests,catalog) {
  const lines = requests.map((r,index)=>({index,...selectOffers(r,catalog)}));
  if (!lines.length || lines.some(l=>!l.options.length)) {
    return {options:[],missing:lines.filter(l=>!l.options.length).map(l=>l.index+1)};
  }
  if (lines.length > 24) throw new Error('В одной корзине может быть до 24 строк. Разделите заявку и повторите расчёт.');
  lines.sort((a,b)=>a.options.length-b.options.length);
  const best = [], supplierTotals = new Map(), quantities = new Map(), picks = [];
  const lower = new Array(lines.length+1).fill(0);
  for (let i=lines.length-1;i>=0;i--) lower[i]=lower[i+1]+lines[i].options[0].cost;
  let visited=0;
  function search(index,subtotal,shipping) {
    if(++visited>250_000) throw new Error('Корзина слишком сложна для точного расчёта. Разделите заявку на части.');
    if (best.length===2 && subtotal+shipping+lower[index]>best[1].total) return;
    if (index===lines.length) {
      if ([...supplierTotals].some(([id,total])=>total < tariffs[id][0]*100)) return;
      const chosen = picks.slice().sort((a,b)=>a.index-b.index);
      const key = chosen.map(x=>x.offer.id).join(',');
      best.push({picks:chosen,total:subtotal+shipping,subtotal,shipping,key,suppliers:Object.fromEntries(supplierTotals)});
      best.sort((a,b)=>a.total-b.total||a.key.localeCompare(b.key));
      if (best.length>2) best.pop();
      return;
    }
    for (const option of lines[index].options) {
      const {id,supplier,stock} = option.offer;
      const used = quantities.get(id) ?? 0;
      if (used+option.packs>stock) continue;
      const old = supplierTotals.get(supplier);
      quantities.set(id,used+option.packs);
      supplierTotals.set(supplier,(old??0)+option.cost);
      picks.push({...option,index:lines[index].index});
      search(index+1,subtotal+option.cost,shipping+(old==null ? tariffs[supplier][1]*100 : 0));
      picks.pop();
      if (old==null) supplierTotals.delete(supplier);
      else supplierTotals.set(supplier,old);
      quantities.set(id,used);
    }
  }
  search(0,0,0);
  return {options:best,missing:[],excluded:lines.slice().sort((a,b)=>a.index-b.index).map(line=>line.excluded)};
}
