export function parseTable(text) {
  const firstLine = text.split(/\r?\n/)[0];
  const delimiter = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ',';
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i=0;i<text.length;i++) {
    const char = text[i];
    if (char === '"' && (quoted || !cell)) {
      if (quoted && text[i+1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (char === delimiter || char === '\n')) {
      row.push(cell.replace(/\r$/,''));
      cell = '';
      if (char === '\n') { rows.push(row); row = []; }
    } else cell += char;
  }
  if (quoted) throw new Error('В таблице не закрыты кавычки');
  if (cell || row.length) rows.push([...row,cell.replace(/\r$/,'')]);
  return rows;
}

export function asRequests(rows) {
  const first = rows[0]?.map(x=>x.toLowerCase().replace(/^\uFEFF/,'').trim()) ?? [];
  const product = first.findIndex(x=>['товар','наименование','product','text','заявка'].includes(x));
  const quantity = first.findIndex(x=>['количество','объём','amount','quantity'].includes(x));
  const unit = first.findIndex(x=>['единица','ед.','ед. изм.','unit'].includes(x));
  if (rows.length > 101) throw new Error('В файле больше 100 строк');
  const data=product>=0?rows.slice(1):rows.slice();
  while(data.length&&!data.at(-1).some(value=>value.trim())) data.pop();
  return data.map(row=>{
    if (product < 0) return row.join(' ').trim();
    return [row[product],row[quantity],row[unit]].filter(Boolean).join(' ').trim();
  });
}

export async function readXlsx(file) {
  if (file.size>2_000_000) throw new Error('XLSX больше 2 МБ');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if(bytes.length<22) throw new Error('Файл XLSX повреждён или пуст');
  const view = new DataView(bytes.buffer);
  const u16 = i=>view.getUint16(i,true);
  const u32 = i=>view.getUint32(i,true);
  let end = bytes.length-22;
  while (end>=Math.max(0,bytes.length-65557) && u32(end)!==0x06054b50) end--;
  if (end<Math.max(0,bytes.length-65557)) throw new Error('Некорректный архив XLSX');
  const count = u16(end+10);
  if (count>500) throw new Error('Слишком много частей XLSX');
  const entries = new Map(), decode = new TextDecoder();
  let at=u32(end+16);
  for(let i=0;i<count;i++) {
    if (at+46>bytes.length || u32(at)!==0x02014b50) throw new Error('Некорректный каталог XLSX');
    const size=u32(at+20), rawSize=u32(at+24), len=u16(at+28);
    entries.set(decode.decode(bytes.subarray(at+46,at+46+len)),{
      local:u32(at+42), method:u16(at+10), size, rawSize
    });
    at+=46+len+u16(at+30)+u16(at+32);
  }
  async function xml(name) {
    const entry=entries.get(name);
    if (!entry) return null;
    const {local,method,size,rawSize}=entry;
    if (rawSize>2_000_000||local+30>bytes.length||u32(local)!==0x04034b50) throw new Error('Недопустимый размер части XLSX');
    const start=local+30+u16(local+26)+u16(local+28);
    if(start+size>bytes.length) throw new Error('Файл XLSX обрывается до конца листа');
    let data=bytes.subarray(start,start+size);
    if (method===8) {
      const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const parts=[];
      let length=0;
      for (;;) {
        const {done,value}=await reader.read();
        if (done) break;
        length+=value.length;
        if (length>2_000_000) { await reader.cancel(); throw new Error('Слишком большой XML'); }
        parts.push(value);
      }
      data=new Uint8Array(await new Blob(parts).arrayBuffer());
    } else if (method!==0) throw new Error('Неподдерживаемое сжатие XLSX');
    const content=decode.decode(data);
    if (/<!DOCTYPE/i.test(content)) throw new Error('Некорректный XML');
    const document=new DOMParser().parseFromString(content,'application/xml');
    if (document.querySelector('parsererror')) throw new Error('Некорректный XML');
    return document;
  }
  const workbook=await xml('xl/workbook.xml');
  const relations=await xml('xl/_rels/workbook.xml.rels');
  const sheetId=workbook?.querySelector('sheet')?.getAttribute('r:id');
  const target=Array.from(relations?.querySelectorAll('Relationship') ?? []).find(r=>r.getAttribute('Id')===sheetId)?.getAttribute('Target');
  const sheet=await xml(target ? target.startsWith('/') ? target.slice(1) : 'xl/'+target : 'xl/worksheets/sheet1.xml');
  if(!sheet) throw new Error('В книге нет листа');
  const strings=await xml('xl/sharedStrings.xml');
  const shared=Array.from(strings?.querySelectorAll('si') ?? [], item=>item.textContent);
  return Array.from(sheet.querySelectorAll('sheetData > row'), row=>{
    const columns=[];
    for (const cell of row.querySelectorAll('c')) {
      const letters=cell.getAttribute('r')?.match(/^[A-Z]{1,3}/)?.[0] ?? 'A';
      const index=[...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
      if(index>80) continue;
      const value=cell.querySelector('v,is')?.textContent ?? '';
      columns[index]=cell.querySelector('f') ? '' : cell.getAttribute('t')==='s' ? shared[Number(value)] ?? '' : value;
    }
    return columns;
  });
}
