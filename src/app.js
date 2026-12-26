import {describe,loadCatalog,normalize} from './catalog.js';
import {parse,parseList,revise} from './parse.js';
import {batchReport,solve} from './solve.js';
import {interpret} from './intent.js';
import {asRequests,parseTable,readXlsx} from './import.js';

const $ = id=>document.getElementById(id);
const input=$('request'), result=$('result'), panel=$('preview'), save=$('save');
const catalog=loadCatalog(await (await fetch('./data/catalog.json')).json());
if ('serviceWorker' in navigator) {
  fetch('./sw.js',{cache:'no-store'}).then(response=>{
    if (response.ok && /javascript/.test(response.headers.get('content-type')??'')) return navigator.serviceWorker.register('./sw.js');
  }).catch(()=>{});
}
const money=cents=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:0,maximumFractionDigits:2}).format(cents/100);
const unit=code=>({kg:'кг',l:'л',pcs:'шт.'})[code];
const quantity=(value,code)=>Number.isFinite(value)&&value>0&&value<1000&&['kg','l'].includes(code)
  ? value.toLocaleString('ru-RU')+' '+(code==='kg'?'г':'мл')
  : (value/(code==='pcs'?1:1000)).toLocaleString('ru-RU')+' '+unit(code);
const deltaText=cents=>(cents>0 ? '+' : cents<0 ? '−' : '')+money(Math.abs(cents));
const examples={
  butter:'Нужно 750 г сливочного масла 82,5%',
  chicken:'25 кг охлаждённого филе куриной грудки, можно замороженное',
  basket:'12 л пастеризованного молока 3,2% и 45 куриных яиц С1'
};
const tariffs={S1:[600,200],S2:[600,350],S3:[1000,0],S4:[1000,300],S5:[0,0]};
let previous, previousRows, picks, cartWorker, total, undoState, cloudRequest;
function append(parent,tag,text,className) {
  const el=document.createElement(tag);
  el.textContent=text;
  if(className) el.className=className;
  parent.append(el);
  return el;
}
function announce(text){$('status').textContent=text;}
function capture() {
  undoState={previous,previousRows,total};
  $('undo').hidden=false;
}
function clearUndo() {
  undoState=undefined;
  $('undo').hidden=true;
}
function notice(title,text) {
  const card=append(result,'div','','notice');
  append(card,'h3',title);
  if(text) append(card,'p',text);
  announce(title+(text?' '+text:''));
  const jump=$('result-jump');
  jump.textContent='К результату: '+title;
  jump.hidden=false;
  return card;
}
function reset() {
  cartWorker?.terminate();
  cartWorker=undefined;
  $('cancel').hidden=true;
  result.replaceChildren();
  save.hidden=true;
  $('result-jump').hidden=true;
  picks=[];
  total=undefined;
  result.classList.remove('stale-result');
  input.removeAttribute('aria-invalid');
  $('hint').textContent='Введите товар или список. Для списка посчитаем корзину с доставкой.';
}
function invalidDraft(message) {
  reset();
  $('recognized').hidden=true;
  input.setAttribute('aria-invalid','true');
  $('hint').textContent=message;
  notice('Проверьте заявку',message);
  input.focus();
}
function handle(fn) {
  return async (...args)=>{try {await fn(...args);} catch(error) {reset();notice('Проверьте заявку',error.message);} };
}
function facts(parent,entries) {
  const list=append(parent,'dl','','facts');
  for(const [label,value] of entries){
    const pair=append(list,'div','');
    append(pair,'dt',label);
    append(pair,'dd',value);
  }
}
function item(parent,x) {
  const {offer:o}=x;
  append(parent,'h4',o.name,'product-name');
  append(parent,'p','Поставщик '+o.supplier+' / '+o.id+' / В наличии '+o.stock+' уп.','product-meta');
  facts(parent,[['Упаковки',x.packs+' × '+quantity(o.size,o.unit)],['К поставке',quantity(x.delivered,o.unit)],['Излишек',quantity(x.excess,o.unit)]]);
  for (const c of x.changes) append(parent,'p',c.from+' → '+c.value+' («'+c.evidence+'»)','change-note');
}
function receipt(title,cost,badge,analog=false,oldTotal) {
  const jump=$('result-jump');
  jump.textContent='К результату: '+money(cost);
  jump.hidden=false;
  const card=append(result,'article','','receipt');
  const top=append(card,'div','','receipt-head');
  const row=append(top,'div','','receipt-top');
  append(row,'h3',title);
  append(row,'span',badge,'badge'+(analog?' analog':''));
  append(top,'p',money(cost),'amount');
  if(oldTotal!=null&&oldTotal!==cost) append(top,'p','После правки '+deltaText(cost-oldTotal),'delta');
  return append(card,'div','','receipt-body');
}
function renderRequest(request) {
  const block=$('recognized');
  block.replaceChildren();
  block.hidden=false;
  append(block,'p','Параметры заявки');
  if(request.originalText) {
    append(block,'p','Правка: '+request.text,'source-request');
    const original=append(block,'details','','why');
    append(original,'summary','Исходное сообщение');
    append(original,'p',request.originalText);
  } else append(block,'p',request.text,'source-request');
  const chips=append(block,'div','','chips');
  const name=request.product.at(0).toUpperCase()+request.product.slice(1);
  append(chips,'span',name,'chip readout');
  const amount=append(chips,'button',request.packages ? request.packages+' уп.' : quantity(request.amount,request.unit),'chip');
  amount.setAttribute('aria-label','Изменить количество, сейчас '+amount.textContent);
  amount.onclick=()=>{
    const editor=document.createElement('form');
    editor.className='quantity-editor';
    const label=append(editor,'label','Новое количество ('+(request.packages?'уп.':unit(request.unit))+')');
    const field=append(label,'input','');
    field.type='number'; field.min=request.packages||request.unit==='pcs'?'1':'0.001';
    field.step=request.packages||request.unit==='pcs'?'1':'any'; field.required=true;
    field.value=request.packages??request.amount/(request.unit==='pcs'?1:1000);
    append(editor,'button','Пересчитать','button secondary compact');
    amount.replaceWith(editor);
    field.focus();
    editor.onsubmit=event=>{
      event.preventDefault();
      const count=Number(field.value);
      if(!(count>0)) return;
      const old=total;
      capture();
      if(request.packages) runSingle({...request,packages:count},old);
      else runSingle(revise(request,count+' '+unit(request.unit)),old);
      $('result-title').focus();
    };
  };
  for(const [field,value] of Object.entries(request.required)) append(chips,'span',field==='fat'?value.toLocaleString('ru-RU')+'%':value,'chip readout');
  if(request.packSize) append(chips,'span','Фасовка '+quantity(request.packSize,request.unit),'chip readout');
  for(const [field,value] of Object.entries(request.prohibited)) append(chips,'span','Запрет: '+traitValue(field,value),'chip readout');
  for(const [field,rule] of Object.entries(request.allowed)) append(chips,'span','Допустимо: '+traitValue(field,rule.value),'chip readout');
}
const labels={fat:'жирность',state:'состояние',animal:'вид продукта',cut:'часть туши',treatment:'обработка',lactose:'безлактозность',salt:'солёность',container:'тара',color:'цвет',grade:'сорт'};
function traitValue(field,value) {
  return field==='fat'?value.toLocaleString('ru-RU')+'%':value;
}
function explainExcluded(parent,excluded,request) {
  if(!excluded.length)return;
  const details=append(parent,'details','','why');
  append(details,'summary','Почему другие предложения не подошли');
  for(const x of excluded) {
    let reason;
    if(x.reason==='stock') reason='Есть '+x.stock+' уп., нужно '+x.packs+'.';
    if(x.reason==='pack') reason='Фасовка '+quantity(x.size,request.unit)+' не соответствует заявке.';
    if(x.reason==='type') reason='Другой тип товара.';
    if(x.reason==='properties') {
      reason=[
        ...x.differences.map(({field,wanted,actual})=>actual===undefined
          ? 'Не подтверждено свойство «'+traitValue(field,wanted)+'»'
          : (labels[field]??'Характеристика')+': '+traitValue(field,actual)+' вместо '+traitValue(field,wanted)),
        ...x.forbidden.map(([field,value])=>'Заявка запрещает «'+traitValue(field,value)+'»')
      ].join('. ');
    }
    append(details,'p',x.id+' — '+reason);
  }
}
function runSingle(request,oldTotal,selectedId) {
  reset();
  if (!request.product || (!request.amount && !request.packages)) {
    invalidDraft(!request.product
      ? 'Укажите точное название товара. Например, сливочное масло или подсолнечное масло.'
      : request.amountError??'Добавьте количество и единицу измерения. Например, 750 г, 2 л или 30 шт.');
    return;
  }
  previous=request;
  previousRows=undefined;
  const decision=solve(request,catalog);
  renderRequest(request);
  if (decision.status==='clarify') {
    const card=notice('Какой размер упаковки нужен?','Подберите фасовку для '+request.packages+' уп.');
    const buttons=append(card,'div','','chips');
    for (const size of new Set(decision.options.map(o=>o.offer.size))) {
      append(buttons,'button',quantity(size,request.unit),'button secondary').onclick=()=>{
        capture();
        runSingle({...request,packSize:size},oldTotal);
        $('result-title').focus();
      };
    }
    return;
  }
  if (!decision.options.length) {
    const reasons={stock:'Недостаточно упаковок у одного поставщика.',
      properties:'Ни одно предложение не соответствует характеристикам заявки.',
      pack:'В каталоге нет подходящего предложения с требуемой фасовкой.',
      conflict:'Требование и запрет противоречат друг другу. Уточните, какой вариант допустим.',
      amount:'Уточните составное количество и единицы измерения.',
      unit:'Единица заявки несовместима с фасовкой товара.',
      product:'В каталоге нет предложений для этого товара.'};
    const card=notice('Подходящего предложения нет',reasons[decision.reason]);
    if(decision.reason==='stock'){
      const max=Math.max(0,...decision.excluded.filter(x=>x.reason==='stock').map(x=>x.stock*(catalog.find(o=>o.id===x.id)?.size??0)));
      append(card,'p','Доступно у одного поставщика до '+quantity(max,request.unit)+'.');
      if(request.amount>max) append(card,'p','Не хватает '+quantity(request.amount-max,request.unit)+'.');
    }
    explainExcluded(card,decision.excluded,request);
    if(request.product==='молоко'&&request.required.treatment==='топлёное'&&decision.reason==='properties'){
      const replacements=['пастеризованное','ультрапастеризованное'].filter(value=>solve({
        ...request,allowed:{...request.allowed,treatment:{value,evidence:'Подтверждено закупщиком'}}
      },catalog).options.length);
      if(replacements.length){
        append(card,'p','Топлёное молоко отсутствует. Разрешите другой вид обработки, если он подходит кухне.');
        const actions=append(card,'div','','chips');
        for(const value of replacements) append(actions,'button','Разрешить '+value,'button secondary').onclick=()=>{
          capture();
          runSingle({...request,allowed:{...request.allowed,treatment:{value,evidence:'Подтверждено закупщиком'}}},oldTotal);
          $('result-title').focus();
        };
      }
    }
    return;
  }
  const best=decision.options[0];
  const chosen=decision.options.find(option=>option.offer.id===selectedId)??best;
  const manual=chosen!==best;
  const analog=decision.status==='analog';
  const card=receipt('К оплате',chosen.cost,manual?'Выбрано вручную':analog?'↪ Разрешённая замена':'✓ Точное совпадение',analog,oldTotal);
  item(card,chosen);
  if(analog) append(card,'button','Запретить замену','text-button').onclick=()=>{
    const old=total;
    capture();
    runSingle({...request,allowed:{}},old);
    $('result-title').focus();
  };
  const why=append(result,'details','','why');
  append(why,'summary','Почему этот вариант?');
  const explanation=manual?'Для выгрузки выбран вариант '+chosen.offer.id+'. Рекомендация по минимальной цене — '+best.offer.id+' за '+money(best.cost)+'.'
    :analog?'Точных вариантов с нужным остатком нет. Заявка разрешает указанную замену.':
    'Вариант подходит по характеристикам и покрывает заявку целыми упаковками. Среди подходящих вариантов общая цена минимальна.';
  append(why,'p',explanation);
  append(why,'p','Проверены характеристики, допустимость замены, остаток, количество упаковок и стоимость.');
  if(request.amount) append(why,'p','Запрошено '+quantity(request.amount,request.unit)+'. Округление до '+chosen.packs+' целых уп. по '+quantity(chosen.offer.size,request.unit)+'. '+chosen.packs+' × '+money(chosen.offer.price)+' = '+money(chosen.cost)+'.');
  explainExcluded(result,decision.excluded,request);
  const alternatives=decision.options.filter(option=>option!==chosen);
  if(alternatives.length) {
    const compare=append(result,'section','','compare');
    append(compare,'h3','Другие предложения');
    for (const option of alternatives) {
      const row=append(compare,'div','','choice');
      append(row,'p',option.offer.supplier+' / '+option.offer.id+' · '+option.packs+' × '+quantity(option.offer.size,option.offer.unit));
      append(row,'strong',money(option.cost));
      const difference=option.excess-chosen.excess;
      const priceDifference=option.cost-chosen.cost;
      const priceNote=priceDifference===0?'Та же цена':(priceDifference>0?'Дороже на ':'Дешевле на ')+money(Math.abs(priceDifference));
      append(row,'p',priceNote+' · Излишек '+quantity(option.excess,option.offer.unit)+(difference===0?'':difference<0?' (меньше на '+quantity(-difference,option.offer.unit)+')':' (больше на '+quantity(difference,option.offer.unit)+')'),'choice-note');
      append(row,'p','К поставке '+quantity(option.delivered,option.offer.unit),'choice-note');
      const button=append(row,'button',option===best?'Вернуть рекомендацию':'Выбрать','button secondary compact choice-action');
      button.setAttribute('aria-label',button.textContent+' '+option.offer.id+' за '+money(option.cost));
      button.onclick=()=>{
        runSingle(request,undefined,option.offer.id);
        $('result-title').focus();
      };
    }
  }
  picks=[chosen];
  total=chosen.cost;
  save.hidden=false;
  announce((manual?'Выбрано '+chosen.offer.id:analog?'Разрешённая замена':'Точное совпадение')+'. К оплате '+money(total));
}
function runBasket(requests,oldTotal) {
  reset();
  if (!requests.length) throw new Error('Добавьте позиции в корзину');
  requests.forEach((r,i)=>{
    if (!r.product || !r.amount || r.packages) throw new Error('Уточните товар, количество и единицу в строке '+(i+1));
  });
  previous=undefined;
  previousRows=requests;
  $('recognized').hidden=true;
  notice('Рассчитываем корзину','Подбираем поставщиков с учётом доставки и минимальных сумм.');
  $('cancel').hidden=false;
  const worker=new Worker(new URL('./cartworker.js',import.meta.url),{type:'module'});
  cartWorker=worker;
  worker.onmessage=handle(({data:{plan,error}})=>{
    if (cartWorker!==worker) return;
    reset();
    if (error) throw new Error(error);
    showBasket(plan,oldTotal);
  });
  worker.onerror=()=>{
    if (cartWorker!==worker) return;
    reset();
    notice('Не удалось запустить расчёт корзины','Повторите расчёт.');
  };
  worker.postMessage({requests,catalog});
}
function showBasket(plan,oldTotal,chosenIndex=0) {
  if (!plan.options.length) {
    notice('Нет допустимой корзины',plan.missing.length ? 'Нет предложений для строк '+plan.missing.join(', ') : 'Не удаётся выполнить минимальные суммы или ограничения по остатку.');
    return;
  }
  const best=plan.options[chosenIndex];
  const other=plan.options[1-chosenIndex];
  const card=receipt('К оплате',best.total,chosenIndex?'Выбрано вручную':'✓ Минимальная стоимость',false,oldTotal);
  const needs=append(card,'details','','why');
  append(needs,'summary','Что вошло в заявку');
  for(const [index, request] of (previousRows??[]).entries()) {
    const pick=best.picks.find(option=>option.index===index);
    const line=append(needs,'section','','decision-line');
    append(line,'h4',request.text);
    append(line,'p',quantity(request.amount??pick.delivered,request.unit)+' → '+pick.offer.id
      +' · '+pick.packs+' уп. · '+quantity(pick.delivered,request.unit)
      +' · '+(pick.changes.length?'Разрешённая замена':'Точное совпадение'));
    if(pick.excess) append(line,'p','Излишек '+quantity(pick.excess,request.unit),'product-meta');
    explainExcluded(line,plan.excluded?.[index]??[],request);
  }
  for(const [supplier,sum] of Object.entries(best.suppliers)) {
    const group=append(card,'section','','supplier-group');
    const [minimum,delivery]=tariffs[supplier];
    append(group,'h4','Поставщик '+supplier+' · '+money(sum+delivery*100));
    append(group,'p','Минимум '+money(minimum*100)+' · Доставка '+money(delivery*100),'product-meta');
    for(const x of best.picks.filter(x=>x.offer.supplier===supplier)) item(group,x);
  }
  append(card,'p','Товары '+money(best.subtotal)+' · Доставка '+money(best.shipping),'product-meta');
  if(other){
    const overview=append(result,'section','','basket-overview');
    append(overview,'h3','Сравнение допустимых корзин');
    const difference=plan.options[1].total-plan.options[0].total;
    append(overview,'p',difference ? 'Рекомендованная корзина дешевле на '+money(difference)+'.' : 'Обе корзины стоят одинаково.');
    const grid=append(overview,'div','','basket-comparison');
    for(const [index,option] of plan.options.entries()) {
      const summary=append(grid,'section','','basket-option');
      append(summary,'h4',index===0?'Минимальная стоимость':'Следующая по стоимости');
      append(summary,'p',money(option.total),'basket-option-price');
      append(summary,'p','Товары '+money(option.subtotal)+' · Доставка '+money(option.shipping));
      append(summary,'p','Поставщиков '+Object.keys(option.suppliers).length+(index===chosenIndex?' · Выбрано':''));
    }
    const alternative=append(result,'details','','compare');
    append(alternative,'summary',(chosenIndex?'Рекомендованная корзина — ':'Другая корзина — ')+money(other.total));
    append(alternative,'p',deltaText(other.total-best.total)+' к итогу · Доставка '+money(other.shipping),'product-meta');
    for(const x of other.picks) item(alternative,x);
    append(alternative,'button','Выбрать за '+money(other.total),'button secondary compact choice-action').onclick=()=>{
      reset();
      showBasket(plan,undefined,1-chosenIndex);
      $('result-title').focus();
    };
  }
  picks=best.picks;
  total=best.total;
  save.hidden=false;
  announce('Корзина готова. К оплате '+money(total));
}
function changeRequest(text) {
  if (!previousRows) {
    const old=total;
    if(previous) capture();
    runSingle(previous ? revise(previous,text) : parse(text),old);
    return;
  }
  const row=text.match(/(?:строк[уаеи]|позици[яию])\s*№?\s*(\d+)/iu);
  if (!row) {
    append(result,'p','Укажите номер строки корзины. Например, «Строку 2 измени на 60 шт.».');
    return;
  }
  const index=Number(row[1])-1;
  if (!previousRows[index]) throw new Error('В корзине нет строки '+row[1]);
  const update=text.replace(row[0],'').trim();
  const changed=revise(previousRows[index],update);
  if (!changed.product || !changed.amount) {
    append(result,'p','Уточните новое количество или характеристику для строки '+row[1]+'.');
    return;
  }
  const old=total;
  capture();
  runBasket(previousRows.map((r,i)=>i===index?changed:r),old);
}
function showRows(rows) {
  panel.replaceChildren();
  panel.hidden=false;
  append(panel,'h3','Проверьте строки перед расчётом');
  const lines=asRequests(rows);
  if(!lines.length){
    append(panel,'p','В файле нет заявок. Добавьте строки с товарами и количеством.');
    return;
  }
  const fields=lines.map(line=>{
    const field=append(panel,'textarea','');
    field.value=line;
    field.rows=1;
    const index=panel.querySelectorAll('textarea').length;
    field.setAttribute('aria-label','Строка '+index);
    const feedback=append(panel,'p','','field-error');
    feedback.id='row-error-'+index;
    field.setAttribute('aria-describedby',feedback.id);
    const update=()=>{
      let note='';
      try {
        const request=parse(field.value);
        if (!field.value.trim()) note='Пустая строка. Заполните её или удалите из таблицы.';
        else if (!request.product) note='Укажите товар';
        else if (!request.amount) note='Укажите положительное количество и единицу';
        else if (request.unit!==request.productUnit) note='Проверьте единицу измерения';
      } catch(error) { note=error.message; }
      field.setAttribute('aria-invalid',String(Boolean(note)));
      feedback.textContent=note;
      feedback.hidden=!note;
      return !note;
    };
    field.oninput=update;
    update();
    const row={field,update};
    const remove=append(panel,'button','Удалить строку '+index,'text-button');
    remove.onclick=()=>{
      row.removed=true;
      field.remove();
      feedback.remove();
      remove.remove();
    };
    return row;
  });
  const submit=append(panel,'button','Рассчитать таблицу','button secondary');
  submit.id='table-calculate';
  submit.onclick=handle(()=>{
    const active=fields.filter(x=>!x.removed);
    const invalid=active.find(x=>!x.update());
    if (invalid) {
      reset();
      invalid.field.focus();
      return;
    }
    clearUndo();
    runBasket(active.map(({field})=>parse(field.value)));
  });
}
$('pick').onclick=handle(()=>{
  const step=interpret(input.value,previous);
  if(step.intent==='basket') {
    clearUndo();
    runBasket(step.rows);
  } else if (step.intent==='explain') {
    runSingle(previous);
    const details=result.querySelector('.why');
    if(details) details.open=true;
  } else if (step.request) {
    const old=total;
    if(step.intent==='revise') capture();
    else clearUndo();
    runSingle(step.request,step.intent==='revise'?old:undefined);
  }
  else invalidDraft(input.value.trim() ? 'Укажите товар и количество. Для правки готовой заявки используйте «Уточнить заявку».' : 'Введите товар и количество или откройте один из примеров.');
});
$('cloud').onclick=handle(async ()=>{
  const original=input.value;
  if(!original.trim()) throw new Error('Введите синтетическую заявку');
  const button=$('cloud');
  const controller=new AbortController();
  cloudRequest=controller;
  button.disabled=true;
  const cancel=append(result,'button','Отменить запрос GigaChat','button secondary compact');
  cancel.onclick=()=>controller.abort();
  try {
    const response=await fetch('./local-gigachat',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:original}),signal:controller.signal
    });
    const suggestion=await response.json();
    if(input.value!==original) return;
    reset();
    if(!response.ok) throw new Error(suggestion.error);
    const constraints=rows=>JSON.stringify(rows.map(r=>[
      r.product,r.unit,r.amount,r.packages,r.packSize,r.conflict,
      Object.entries(r.required).sort(),Object.entries(r.prohibited).sort(),
      Object.entries(r.allowed).map(([field,rule])=>[field,rule.value]).sort()
    ]));
    if(constraints(parseList(original))!==constraints(parseList(suggestion.text))){
      notice('Предложение модели отклонено','Изменились условия или количество. Продолжите с исходной заявкой.');
      return;
    }
    append(result,'p','Проверьте формулировку GigaChat перед расчётом');
    append(result,'p',suggestion.text);
    append(result,'button','Перенести в заявку').onclick=()=>{
      if(input.value===original) input.value=suggestion.text;
    };
  } catch(error) {
    if(error.name!=='AbortError') throw error;
    announce('Запрос GigaChat отменён. Можно продолжить локально.');
  } finally {
    cancel.remove();
    cloudRequest=undefined;
    button.disabled=false;
  }
});
$('change').onclick=handle(()=>changeRequest(input.value));
$('cart').onclick=handle(()=>{clearUndo();runBasket(parseList(input.value));});
$('cancel').onclick=()=>{reset();notice('Расчёт остановлен','Заявку можно исправить и рассчитать снова.');$('cart').focus();};
function showBatch(records) {
  reset();
  $('recognized').hidden=true;
  const {results,issues}=batchReport(records,catalog);
  const payload=JSON.stringify(results,null,2);
  const complete=!issues.some(issue=>issue.blocking);
  const card=notice(complete?'Пакет обработан':'Часть строк требует исправления','Готовых строк: '+results.length+' из '+records.length);
  if(issues.length){
    const list=append(card,'ul','');
    for(const issue of issues) append(list,'li','Строка '+issue.row+' ('+issue.request_id+'): '+issue.message);
  }
  if(results.length) append(card,'button',complete?'Скачать JSON':'Скачать готовые строки','button secondary').onclick=()=>downloadFile(payload,complete?'submission.json':'resolved.json','application/json');
  const details=append(card,'details','');
  append(details,'summary','Посмотреть JSON');
  append(details,'pre',payload);
}
function readBatchJson(text) {
  try {return JSON.parse(text.replace(/^\uFEFF/,''));}
  catch {throw new Error('Не удалось прочитать JSON. Проверьте кавычки, запятые и скобки в файле.');}
}
$('batch').onclick=handle(()=>showBatch(readBatchJson(input.value)));
$('paste').onclick=handle(()=>showRows(parseTable(input.value)));
$('file').onchange=handle(async event=>{
  const file=event.target.files[0];
  if (!file) return;
  $('preview').hidden=true;
  if (file.size>2_000_000) throw new Error('Файл больше 2 МБ');
  if (/\.json$/i.test(file.name)) {
    showBatch(readBatchJson(await file.text()));
  } else showRows(/\.xlsx$/i.test(file.name) ? await readXlsx(file) : parseTable(await file.text()));
});
function downloadFile(content,name,type){
  const url=URL.createObjectURL(new Blob([content],{type}));
  const link=document.createElement('a'); link.href=url; link.download=name; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
save.onclick=()=>{
  const counts=new Map();
  for (const x of picks) counts.set(x.offer.id,(counts.get(x.offer.id)??0)+x.packs);
  const csv=['offer_id,packs',...[...counts].map(pair=>pair.join(','))].join('\r\n')+'\r\n';
  downloadFile(csv,'order.csv','text/csv;charset=utf-8');
  announce('Список закупки выгружен в CSV');
};

function openExample(name) {
  clearUndo();
  $('preview').hidden=true;
  input.value=examples[name];
  if(name==='basket') runBasket(parseList(input.value));
  else runSingle(parse(input.value));
}
for(const button of document.querySelectorAll('[data-example]')){
  button.onclick=handle(()=>openExample(button.dataset.example));
}
$('undo').onclick=handle(()=>{
  const state=undoState;
  if(!state) return;
  clearUndo();
  if(state.previousRows) {
    input.value=state.previousRows.map(row=>row.text).join(String.fromCharCode(10));
    runBasket(state.previousRows);
  } else if(state.previous) {
    input.value=state.previous.text;
    runSingle(state.previous);
  }
  $('result-title').focus();
});
$('new').onclick=()=>{
  cloudRequest?.abort();
  reset();
  clearUndo();
  previous=undefined;
  previousRows=undefined;
  input.value='';
  $('file').value='';
  $('recognized').hidden=true;
  $('preview').hidden=true;
  notice('Новая закупка','Введите заявку кухни или загрузите таблицу.');
  input.focus();
};

const dialog=$('catalog-dialog'), filter=$('catalog-search'), list=$('catalog-list');
const categoryFilter=$('catalog-category'), supplierFilter=$('catalog-supplier');
const catalogFeedback=$('catalog-feedback');
for (const category of [...new Set(catalog.map(offer=>offer.category))].sort((a,b)=>a.localeCompare(b,'ru'))) {
  append(categoryFilter,'option',category).value=category;
}
for (const supplier of [...new Set(catalog.map(offer=>offer.supplier))].sort()) {
  append(supplierFilter,'option',supplier).value=supplier;
}
function offerText(offer) {
  return [
    offer.name,
    'Предложение '+offer.id+' · Поставщик '+offer.supplier,
    'Категория: '+offer.category,
    'Упаковка: '+quantity(offer.size,offer.unit),
    'Цена за упаковку: '+money(offer.price),
    'Остаток: '+offer.stock+' уп.'
  ].join(String.fromCharCode(10));
}
function fillFromCatalog(offer) {
  $('new').click();
  input.value=quantity(offer.size,offer.unit)+' — '+offer.name;
  dialog.close('compose');
}
async function copyOffer(offer) {
  const text=offerText(offer);
  catalogFeedback.hidden=false;
  catalogFeedback.replaceChildren();
  try {
    await navigator.clipboard.writeText(text);
    append(catalogFeedback,'span','Данные '+offer.id+' скопированы.');
  } catch {
    append(catalogFeedback,'span','Скопируйте выделенные данные вручную (Ctrl+C).');
    const field=append(catalogFeedback,'textarea','');
    field.value=text;
    field.readOnly=true;
    field.rows=3;
    field.setAttribute('aria-label','Данные '+offer.id+' для копирования');
    field.focus();
    field.select();
  }
}
function showCatalog() {
  list.replaceChildren();
  const query=normalize(filter.value.trim());
  const terms=query.split(/\s+/).filter(Boolean);
  const parsed=describe(query);
  const matches=catalog.filter(offer=>{
    if(categoryFilter.value&&offer.category!==categoryFilter.value) return false;
    if(supplierFilter.value&&offer.supplier!==supplierFilter.value) return false;
    const index=normalize([offer.name,offer.category,offer.id,offer.supplier,offer.product??'',...Object.values(offer.traits)].join(' '));
    if(terms.every(term=>index.includes(term))) return true;
    return parsed.product&&parsed.product===offer.product&&(
      terms.length===1||Object.keys(parsed.traits).length>0
    )&&Object.entries(parsed.traits).every(([key,value])=>offer.traits[key]===value);
  }).sort((a,b)=>a.category.localeCompare(b.category,'ru')||a.name.localeCompare(b.name,'ru'));
  $('catalog-count').textContent='Найдено: '+matches.length+' из '+catalog.length;
  if(!matches.length) append(list,'p','Ничего не найдено. Сбросьте фильтр или попробуйте другой запрос.');
  for(const entry of matches){
    const card=append(list,'details','','choice catalog-entry');
    const row=append(card,'summary','','catalog-line');
    append(row,'span',entry.name,'catalog-name');
    const price=append(row,'span','','catalog-price');
    append(price,'span',money(entry.price),'catalog-price-value');
    append(price,'span','за упаковку','catalog-price-unit');
    append(row,'span',entry.category+' · '+entry.supplier+' · '+entry.id+' · '+entry.stock+' уп.','product-meta');
    const body=append(card,'div','','catalog-details');
    facts(body,[['В упаковке',quantity(entry.size,entry.unit)],['Остаток',entry.stock+' уп.'],['Доступно всего',quantity(entry.stock*entry.size,entry.unit)]]);
    const attrs=Object.entries(entry.traits).map(([field,value])=>field==='fat'?value.toLocaleString('ru-RU')+'%':value);
    if(attrs.length) append(body,'p',attrs.join(' · '),'product-meta');
    const actions=append(body,'div','','catalog-actions');
    append(actions,'button','Начать заявку','button primary compact').onclick=()=>fillFromCatalog(entry);
    append(actions,'button','Копировать данные','button secondary compact').onclick=()=>copyOffer(entry);
  }
}
$('catalog-open').onclick=()=>{
  dialog.returnValue='';
  catalogFeedback.hidden=true;
  showCatalog();
  dialog.showModal();
  filter.focus();
};
$('catalog-close').onclick=()=>dialog.close();
$('result-jump').onclick=event=>{
  event.preventDefault();
  $('result-title').focus();
  $('result-title').scrollIntoView({block:'start'});
};
filter.oninput=showCatalog;
categoryFilter.onchange=showCatalog;
supplierFilter.onchange=showCatalog;
dialog.onclose=()=>{
  if(dialog.returnValue==='compose') {
    input.focus();
    input.select();
  } else $('catalog-open').focus();
};
dialog.addEventListener('click',event=>{
  if(event.target!==dialog) return;
  const bounds=dialog.getBoundingClientRect();
  if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom) dialog.close();
});
dialog.addEventListener('keydown',event=>{
  if(event.key==='Escape'){
    event.preventDefault();
    dialog.close();
  }
});
input.addEventListener('input',()=>{
  cloudRequest?.abort();
  input.removeAttribute('aria-invalid');
  if(cartWorker) {
    reset();
    notice('Заявка изменена','Запустите новый расчёт для обновлённого текста.');
  }
  if(previous||previousRows) {
    $('hint').textContent='Черновик изменён. Пересчитайте заявку, чтобы обновить результат.';
    save.hidden=true;
    result.classList.add('stale-result');
    for (const action of result.querySelectorAll('button')) action.disabled=true;
  }
});
input.addEventListener('keydown',event=>{
  if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){
    event.preventDefault();
    $('pick').click();
  }
});
openExample('butter');
