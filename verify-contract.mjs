import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export function assertContract(requests,responses) {
  assert.ok(Array.isArray(requests)&&Array.isArray(responses));
  const pending=new Set(requests.map(r=>r.request_id));
  assert.equal(pending.size,requests.length);
  assert.equal(responses.length,requests.length);
  const fields=['offer_id','packs','quantity','request_id','status','total_rub','unit'];
  for(const row of responses){
    assert.deepEqual(Object.keys(row).sort(),fields,row.request_id);
    assert.ok(typeof row.request_id==='string'&&pending.delete(row.request_id),row.request_id);
    assert.ok(['kg','l','pcs'].includes(row.unit),row.request_id);
    assert.ok(['exact','analog','no_match'].includes(row.status),row.request_id);
    if(row.status==='no_match'){
      for(const field of ['offer_id','packs','quantity','total_rub']) assert.equal(row[field],null,row.request_id);
    } else {
      assert.ok(typeof row.offer_id==='string'&&row.offer_id.length>0,row.request_id);
      assert.ok(Number.isInteger(row.packs)&&row.packs>0,row.request_id);
      assert.ok(Number.isFinite(row.quantity)&&row.quantity>0,row.request_id);
      assert.ok(Number.isFinite(row.total_rub)&&row.total_rub>=0,row.request_id);
    }
  }
  assert.equal(pending.size,0);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [input,output]=process.argv.slice(2);
  const json=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
  const requests=json(input);
  assertContract(requests,json(output));
  console.log('Контракт подтверждён для '+requests.length+' строк');
}
