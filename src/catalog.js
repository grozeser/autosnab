export function normalize(text) {
  return text.toLowerCase().replaceAll('ё', 'е')
    .replace(/(?<![а-я])(?:пастерез|сливош|пщен|грутк|тамат|охложд|замораж|замарож|безлактас)/g, stem => ({пастерез:'пастериз',сливош:'сливоч',пщен:'пшен',грутк:'грудк',тамат:'томат',охложд:'охлажд',замораж:'заморож',замарож:'заморож',безлактас:'безлактоз'})[stem])
    .replace(/(?<![а-яa-z/])[cс]\s*[-–—]?\s*([0123])(?![\dа-яa-z])/g,'с$1')
    .replace(/(\d),\s*(\d)/g,'$1.$2')
    .replace(/(\d)\s+процент[а-я]*/g,'$1%')
    .replace(/(?<=\d)\s*(kg|ml|pcs|l|g)(?![a-zа-я])/g,(_,unit)=>' '+({kg:'кг',ml:'мл',pcs:'шт',l:'л',g:'г'})[unit]);
}

const products = [
  ['молоко', /молок/, 'l'], ['масло сливочное', /сливочн|масл[а-я]* слив\./, 'kg'],
  ['мука', /мук/, 'kg'], ['яйца', /яйц|яиц/, 'pcs'], ['томаты', /томат|помидор/, 'kg'],
  ['филе', /филе|грудк/, 'kg'], ['сливки', /слив(ки|ок|кам)/, 'l'],
  ['моцарелла', /моцарел/, 'kg'], ['подсолнечное масло', /подсолнеч|оливков/, 'l'],
  ['рис', /(?<![а-я])рис(?![а-я])|(?<![а-я])рис[ауеом]+(?![а-я])/, 'kg'],
];
const distractors = /напиток овсяный|растительно-сливочный|сырный продукт|сулугуни/;
const attributes = {
  treatment: [['топлёное', /топлен/], ['ультрапастеризованное', /ультра[\s-]*паст|(?<![а-я])(?:uht|упт)(?![а-яa-z])/], ['стерилизованное', /стерилиз/], ['пастеризованное', /пастериз|(?<![а-я])паст(?![а-я])/], ['консервированные', /консерв/], ['свежие', /свеж/]],
  state: [['замороженное', /заморож|заморозк|(?<![а-я])замор(?![а-я])/], ['охлаждённое', /охлажд|(?<![а-я])охл(?![а-я])/]],
  animal: [['перепелиное', /перепел/], ['индейка', /индей/], ['куриное', /курин|куриц|(?<![а-я])кур(?![а-я])/], ['коровье', /коров/], ['козье', /козь/], ['утиное', /утин|утк/], ['лосось', /лосос|семг/], ['говядина', /говяж|говядин/]],
  cut: [['грудка', /грудк/], ['бедро', /бедр/], ['голень', /голен/], ['крылья', /крыл/]],
  grade: [['высший', /высш|(?<![а-я])в\s*(?:\/|\.)\s*с(?![а-я])/], ['первый', /перв(ый|ого)|(?<!\d)1(?:[\s-]*(?:й|го))?\s+сорт/], ['второй', /втор(ой|ого)|(?<!\d)2(?:[\s-]*(?:й|го))?\s+сорт/]],
  grain: [['пшеничная', /пшен/], ['ржаная', /ржан/]],
  rice: [['басмати', /басмати/], ['жасмин', /жасмин/], ['бурый', /бур(ый|ого)/], ['круглозёрный', /кругл[\s-]*(?:озер|ый|ого)|кругл[а-я]+\s+зерн/], ['длиннозёрный', /длинно[\s-]*зер/]],
  riceProcess: [['пропаренный', /(?<![а-я])пропар/]],
  egg: [['С1', /с1(?!\d)/], ['С0', /с0(?!\d)/], ['С2', /с2(?!\d)/], ['С3', /с3(?!\d)/]],
  variety: [['сливка', /слив(ка|ку|ки|овид)/], ['круглые', /кругл(ые|ых|ыми)/], ['черри', /черри/], ['резаные', /резан/]],
  oil: [['подсолнечное', /подсолнеч/], ['оливковое', /оливков/]],
  refine: [['нерафинированное', /не[\s-]*раф/], ['рафинированное', /рафинир|(?<![а-я])раф(?![а-я])/]],
  cheese: [['для пиццы', /пицц/], ['в рассоле', /рассол/]],
  lactose: [['безлактозное', /безлактоз|без лактоз/]],
  salt: [['несолёное', /несолен|без соли/], ['солёное', /солен|с солью/]],
  color: [['розовые', /(?<![а-я])розов/], ['жёлтые', /желт/], ['красные', /красн/], ['чёрные', /черн(?!и)/]],
  container: [['стекло', /стекл/], ['пластик', /пластик/], ['картон', /картон/]],
  gluten: [['без глютена', /без\s+глютен|безглютен/]],
  sugar: [['без сахара', /без\s+сахар|без\s+добавлени[яе]\s+сахар/]],
  additives: [['без добавок', /без\s+добавок|без\s+консервант/]],
  cream: [['растительные', /растительн/], ['молочные', /молочн|питьев/]],
  milkType: [['растительное', /растительн|овсян|миндальн|соев|кокосов/], ['сгущённое', /сгущен/], ['сухое', /сух(?:ое|ого)/]],
  eggProcess: [['варёные', /(?<![а-я])варен|вкрутую/], ['жидкие', /(?<![а-я])жидк|меланж/]],
};
const fields = {
  молоко: ['milkType','treatment','animal','fat'], 'масло сливочное': ['fat','salt'],
  мука: ['grain','grade'], яйца: ['animal','egg','eggProcess'], томаты: ['variety','treatment','color'],
  филе: ['animal','state','cut'], сливки: ['cream','fat'], моцарелла: ['cheese'],
  'подсолнечное масло': ['oil','refine'], рис: ['rice','riceProcess','color'],
};
const commonFields=['lactose','container','gluten','sugar','additives'];

export function describe(text, inheritedProduct, isOffer = false) {
  const clean = normalize(text).replace(/(?<![а-яa-z])[cс][oо](?![а-яa-z])/g,'с0');
  const known = !distractors.test(clean) && products.find(([, match]) => match.test(clean));
  const product = inheritedProduct ?? known?.[0];
  const unit = products.find(([name]) => name === product)?.[2];
  const traits = {};
  for (const field of product ? [...fields[product],...commonFields] : []) {
    if (field === 'fat') {
      const match = clean.match(/(\d+(?:\.\d+)?)\s*%/) ?? (
        product === 'молоко' ? clean.match(/(\d+\.\d+)(?!\d|\s*(?:л(?![а-я])|литр|мл|миллилитр))/) : null
      );
      if (match) traits.fat = Number(match[1]);
      else if (/обезжир/.test(clean)) traits.fat = 0;
      continue;
    }
    const match = attributes[field].find(([, pattern]) => pattern.test(clean));
    if (match) traits[field] = match[0];
    if(field==='egg'&&!match&&/(?<![а-я])перв(?:ой|ая|ого)\s+категори/.test(clean)) traits.egg='С1';
  }
  if (isOffer && product === 'молоко') traits.animal ??= 'коровье';
  if (isOffer && product === 'сливки') traits.cream ??= 'молочные';
  return { product, unit, traits };
}

export function minor(quantity, unit) {
  const scaled = quantity * (unit === 'pcs' ? 1 : 1000);
  const rounded = Math.round(scaled);
  if (!Number.isSafeInteger(rounded) || Math.abs(rounded - scaled) > 1e-6) {
    throw new Error('Недопустимая точность количества');
  }
  return rounded;
}

export function loadCatalog(records) {
  const ids = new Set();
  return records.map(offer => {
    const { offer_id: id, supplier_id: supplier, name, base_unit: unit } = offer;
    if (!id || ids.has(id) || !supplier || typeof name !== 'string' || !['kg','l','pcs'].includes(unit)
      || !(offer.pack_quantity > 0) || !(offer.pack_price_rub >= 0)
      || !Number.isSafeInteger(offer.stock_packs) || offer.stock_packs < 0) {
      throw new Error('Некорректное предложение ' + id);
    }
    ids.add(id);
    return {
      id, supplier, name, category:offer.category, unit, ...describe(name, undefined, true),
      unit, size: minor(offer.pack_quantity, unit),
      price: Math.round(offer.pack_price_rub * 100), stock: offer.stock_packs
    };
  });
}
