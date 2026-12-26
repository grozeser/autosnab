import {describe, normalize, minor} from './catalog.js';

const numbers = Object.entries({
  полтора:1.5, полторы:1.5, двенадцать:12, одиннадцать:11, тринадцать:13,
  четырнадцать:14, пятнадцать:15, шестнадцать:16, семнадцать:17, восемнадцать:18, девятнадцать:19,
  двести:200, триста:300, четыреста:400, пятьсот:500, шестьсот:600, семьсот:700, восемьсот:800, девятьсот:900,
  двадцать:20, тридцать:30, сорок:40, пятьдесят:50, девяносто:90, десять:10,
  девять:9, восемь:8, семь:7, шесть:6, пять:5, четыре:4, три:3, две:2, два:2,
  одна:1, один:1, сто:100, пара:2, пару:2
});
const units = 'килограмм(?:ов|а)?|кило|кг|грамм(?:ов|а)?|гр|г|миллилитр(?:ов|а)?|мл|литр(?:ов|а)?|л|штук(?:а|и)?|шт|единиц(?:а|ы|у)?|упаков(?:ки|ок|ка)|пач(?:ки|ек|ка)';
const amountPattern = new RegExp('(?<![а-я\\d.])([−-]?\\s*(?:\\d+(?:\\.\\d+)?|\\.\\d+))\\s*('+units+')(?![а-я])','g');
function measured(quantity,unit) {
  const baseUnit=baseMeasure(unit);
  const fraction=/^(мл|милли|г|гр|грамм.*)$/.test(unit)||/^миллилитр/.test(unit);
  return {unit:baseUnit, amount:minor(fraction?quantity/1000:quantity,baseUnit)};
}
function baseMeasure(unit) {
  return /^(штук|шт|единиц)/.test(unit)?'pcs':/^(мл|милли|л)/.test(unit)?'l':'kg';
}
export function inferUnit(text) {
  const first=Array.from(normalize(text).matchAll(amountPattern))[0];
  if(first&&!/^(упаков|пач)/.test(first[2])) return baseMeasure(first[2]);
  return describe(text).unit;
}
export function readAmount(clean) {
  let converted = clean.replace(/(?<![а-яa-z\d./])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?![\d./])/gu,group=>group.replace(/\s/g,''))
    .replace(/(?<![а-я])полкило(?![а-я])/g,'500 г')
    .replace(/(?<![а-я])пол[\s-]?литра(?![а-я])/g,'500 мл')
    .replace(/[½¼¾]/g,character=>' '+({'½':'1/2','¼':'1/4','¾':'3/4'})[character]);
  const fraction = new RegExp('(?<![а-я\\d./])([−-]?\\s*(?:\\d+\\s+)?\\d+)\\s*/\\s*(\\d+)(?=\\s*(?:'+units+')(?![а-я]))','gu');
  let invalidFraction=false;
  converted=converted.replace(fraction,(_,left,denominator)=>{
    const parts=left.replace('−','-').trim().match(/^(-?)\s*(?:(\d+)\s+)?(\d+)$/);
    const [,negative,whole,numerator]=parts;
    const value=Number(whole??0)+Number(numerator)/Number(denominator);
    if(negative||Number(denominator)===0||!(value>0)||!Number.isFinite(value)) invalidFraction=true;
    return String(value);
  });
  if(invalidFraction||new RegExp('\\d\\s*/\\s*[^а-я]*\\s+(?:'+units+')(?![а-я])','u').test(converted))
    return {amountError:'Уточните дробное количество и единицу измерения.'};
  for (const [word, number] of numbers) {
    converted = converted.replace(new RegExp('(?<![а-я])'+word+'(?![а-я])','g'), String(number));
  }
  converted = converted.replace(/\b(20|30|40|50|90)\s+([1-9])\b/g, (_, tens, ones) => Number(tens)+Number(ones));
  converted = converted.replace(/\b([1-9]00)\s+([1-9]\d?)\b/g, (_, hundreds, remainder) => Number(hundreds)+Number(remainder));
  converted=converted.replace(/(?<![а-я\d])(\d+(?:\.\d+)?)\s+(десятк(?:а|ов)?|дюжин(?:ы|у)?)(?![а-я])/g,(_,count,group)=>(Number(count)*(group.startsWith('дюжин')?12:10))+' шт')
    .replace(/(?<![а-я\d])дюжин[ау](?![а-я])/g,'12 шт')
    .replace(/(\d+)\s+с\s+половиной(?![а-я])/g,'$1.5')
    .replace(/(?<![а-я\d])килограмм\s+(\d{1,3})(?![\d.])(?=\s+[а-я])/g,'1 кг $1 г');
  const [match,...rest] = converted.matchAll(amountPattern);
  if (!match) {
    const eggCount = converted.match(/(?<![а-яa-z\d.])(\d+)\s+(?:куриных\s+|перепелиных\s+)?яиц(?![а-я])/);
    const eggTail = /яйц|яиц/.test(converted) ? converted.match(/(?:нужно|надо|количество)\s+(\d+)\s*$/) : null;
    if (eggCount || eggTail) {
      const quantity=Number((eggCount ?? eggTail)[1]);
      return {unit:'pcs',quantity,amount:minor(quantity,'pcs')};
    }
    return {};
  }
  const quantity = Number(match[1].replace('−','-').replace(/\s/g,''));
  const input = match[2];
  if(!(quantity>0)) return /^(упаков|пач)/.test(input)?{}:{unit:baseMeasure(input)};
  if (/^(упаков|пач)/.test(input)) return Number.isInteger(quantity)?{packages:quantity}:{};
  const value=measured(quantity,input);
  let cursor=match.index+match[0].length;
  for(const next of rest) {
    if(!/^\s*(?:и|\+)?\s*$/.test(converted.slice(cursor,next.index))) break;
    if(/^(упаков|пач)/.test(next[2])) break;
    const second=measured(Number(next[1].replace('−','-').replace(/\s/g,'')),next[2]);
    if(second.unit!==value.unit || second.amount<0) return {unit:value.unit,amountError:'Уточните составное количество и единицы измерения.'};
    value.amount+=second.amount;
    cursor=next.index+next[0].length;
  }
  return {...value,quantity:value.amount/(value.unit==='pcs'?1:1000)};
}

const prohibition='не\\s+(?:берем|брать|бери(?:те)?|предлагать|подход[ия]т|подойдет|надо|нужно|допускается)|нельзя|исключить|запрещен[а-я]*';
const denial=new RegExp('(?<![а-я])(?:'+prohibition+'|без(?=\\s+замороз))\\s+([а-я]+)|(?<![а-я])([а-я]+)\\s+(?:'+prohibition+')(?![а-я])','g');
const permissionWords='если\\s+нет,?\\s+возьмите|если\\s+нет,?\\s+берите|при\\s+отсутствии\\s+допускается|в\\s+крайнем\\s+случае(?:\\s+допускаю)?|допускаю|можно(?:\\s+заменить\\s+на)?|допустим[аоы]?|допускается|подойдет|согласны на';
const clearReplacements=/(?<![а-я])(?:убери|убрать|отмени|отменить|без)\s+замен[а-я]*/;
const optional=/([а-я]+)\s+не\s+(?:обязательн[а-я]*|запрещен[а-я]*)|не\s+обязательно\s+([а-я]+)/g;
function excludes(clean, product) {
  const negative = clean.matchAll(denial);
  return Object.assign({}, ...Array.from(negative, ([, before, after]) => describe(before??after,product).traits));
}

function replacementMentions(text) {
  const marker = new RegExp('(?<![а-яё])(?<!не )(?<!нельзя )(?:'+permissionWords.replace('подойдет','подойд[её]т')+')\\s+','giu');
  return Array.from(text.matchAll(marker),match=>{
    const tail=text.slice(match.index+match[0].length);
    const [head,qualifier]=tail.split(/[,;]\s*(?:но\s+|(?=только\s|не\s|нельзя\s))|[.!?](?:\s|$)/iu);
    const property=head.trim();
    return {property,qualifier,evidence:match[0]+property};
  });
}

function permitted(text,product,required,prohibited) {
  const allowed={};
  for (const {property,qualifier,evidence} of replacementMentions(text)) {
    const valueText=normalize(property);
    const alternative=describe(valueText);
    if (alternative.product && alternative.product!==product) continue;
    if (/(?:не|нельзя|без|только)\s/.test(valueText)) continue;
    const identity=['animal','cut','oil','grain'];
    const traits=describe(valueText,product).traits;
    if(qualifier&&/^только\s/iu.test(qualifier)){
      const restriction=describe(qualifier,product);
      if(!Object.keys(restriction.traits).length||
         Object.entries(restriction.traits).some(([field,value])=>(traits[field]??required[field])!==value)) continue;
    }
    if(identity.some(field=>traits[field]!=null&&traits[field]!==required[field])) continue;
    for (const [field,value] of Object.entries(traits)) {
      if (identity.includes(field)) continue;
      if (required[field]!=null && required[field]!==value && prohibited[field]!==value) {
        allowed[field]={value,evidence};
      }
    }
  }
  return allowed;
}

export function parse(text) {
  const syntax=text.replace(/(?<![а-яё])([а-яё]+)(?:\s+тоже)?\s+подойд[её]т(?![а-яё])/giu,
    (phrase,property)=>/^(?:не|это|что)$/iu.test(property)?phrase:'можно '+property);
  const clean = normalize(syntax);
  const [main] = clean.split(new RegExp('(?:[,;]\\s*|\\s+)(?<!не )(?<!нельзя )(?:'+permissionWords+')\\s+'));
  const positive = main
    .replace(denial,' ')
    .replace(optional,' ')
    .replace(/(?<![а-я])не\s+рафинирован/g,'нерафинирован')
    .replace(/(?<![а-я])(?:не\s+(?:брать\s+|бери(?:те)?\s+)?|нельзя\s+|без\s+(?=замороз))[а-я]+/g,' ');
  const packRule=main.match(/(?:^|[\s,])(?:(?:только\s+)?в\s+(?:пачках|упаковках|коробах)\s+по|(?:только\s+)?по|фасовк[аои]й?(?:\s+по)?)\s+((?:\d|\.)[^,;]*)/);
  const amount = readAmount(packRule ? main.slice(0,packRule.index) : main);
  const pack=packRule ? readAmount(packRule[1]) : {};
  const parsed = describe(positive);
  const genericButter = !parsed.product && (amount.packages||amount.unit==='kg') && /(?<![а-я])масл(?:о|а)(?![а-я])/.test(positive) &&
    !/растительн|кокосов|пальмов|кунжут|рапсов|льнян/.test(positive);
  const product = genericButter ? 'масло сливочное' : parsed.product;
  const productUnit = genericButter ? 'kg' : parsed.unit;
  const required=describe(positive,product).traits;
  const prohibited = excludes(clean, product);
  if (/(?:не\s+допускать|нельзя|не\s+подойдет)\s+заморож/.test(clean)) prohibited.state='замороженное';
  const offered = permitted(syntax,product,required,{});
  const conflict=Object.entries(offered).some(([field,rule])=>prohibited[field]===rule.value)
    || Object.entries(required).some(([field,value])=>prohibited[field]===value);
  const allowed = permitted(syntax,product,required,prohibited);
  if (/(?:^|\s)только\s+охлажд/.test(clean)) delete allowed.state;
  return {text,product,unit:amount.unit ?? productUnit,productUnit,required,allowed,prohibited,...amount,
    packSize:pack.amount,packUnit:pack.unit,packRequired:Boolean(packRule),conflict};
}

export function parseList(text) {
  const rows=[];
  const continuation = new RegExp('\\r?\\n\\s*(?=(?:'+permissionWords+'|если)(?![а-яё]))','giu');
  const list = text.replace(continuation, ', ').replace(/^\s*(?:[•*–—]|\d+[.)])\s+/gmu, '');
  for (const paragraph of list.split(new RegExp('\\n+|;(?!\\s*(?:'+permissionWords+'|если)(?![а-яё]))\\s*','iu')).filter(part=>part.trim())) {
    let offset=0;
    for (const separator of paragraph.matchAll(/\s+и\s+|,\s+(?!\d+%)/giu)) {
      const after=separator.index+separator[0].length;
      const left=paragraph.slice(offset,separator.index);
      const right=paragraph.slice(after);
      const start=parse(left);
      const end=parse(right);
      if(/^\s+и\s+$/i.test(separator[0])&&!end.product&&start.unit===end.unit) continue;
      if (start.product && start.amount && end.amount &&
          (end.product || /^\s+и\s+$/i.test(separator[0])) &&
          !new RegExp('^(?:'+permissionWords+'|если|но|только по|фасовк[аи])(?![а-яё])','iu').test(right)) {
        rows.push(start);
        offset=after;
      }
    }
    rows.push(parse(paragraph.slice(offset).trim()));
  }
  return rows;
}

export function revise(previous, text) {
  const clean = normalize(text);
  const next = parse(text);
  if (next.product && next.product !== previous.product) return next;
  const firstPart = clean.split(/\s+вместо\s+/)[0];
  const changed = readAmount(firstPart);
  const permissionOnly = new RegExp('^(?:(?:а|тогда|ладно)\\s+)*(?:'+permissionWords+')\\s').test(firstPart);
  const traits = permissionOnly ? {} : describe(firstPart.replace(denial,' ').replace(optional,' '),previous.product).traits;
  const required={...previous.required,...traits};
  const prohibited={...previous.prohibited,...excludes(clean,previous.product)};
  const freshAllowed=permitted(text,previous.product,required,{});
  for(const [field,rule] of Object.entries(freshAllowed)) if(prohibited[field]===rule.value&&!excludes(clean,previous.product)[field]) delete prohibited[field];
  const allowed = {...previous.allowed,...permitted(text,previous.product,required,prohibited)};
  for (const [field,value] of Object.entries(traits)) {
    if (previous.required[field]!==value) delete allowed[field];
  }
  if (/только\s+охлажд|без\s+замороз|не\s+заморож/.test(clean)) delete allowed.state;
  for(const [field,rule] of Object.entries(allowed)) if(prohibited[field]===rule.value||clearReplacements.test(clean)) delete allowed[field];
  if (!changed.amount && !changed.packages && !Object.keys(traits).length && !permissionOnly && !/заморо/.test(clean)&&!clearReplacements.test(clean)) return next;
  const clearPack = changed.amount ? {packages:undefined} : changed.packages ? {amount:undefined,quantity:undefined} : {};
  if(next.packRequired) Object.assign(clearPack,{packRequired:true,packSize:next.packSize,packUnit:next.packUnit});
  return {...previous,...clearPack,...changed,text,originalText:previous.originalText??previous.text,required,allowed,prohibited};
}
