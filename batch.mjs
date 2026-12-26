import {readFile, writeFile} from 'node:fs/promises';
import {loadCatalog} from './src/catalog.js';
import {batch} from './src/solve.js';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('node batch.mjs examples.json submission.json');
const read = async path => JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''));
const catalog = loadCatalog(await read(new URL('./data/catalog.json',import.meta.url)));
await writeFile(output,JSON.stringify(batch(await read(input),catalog),null,2)+'\n');
