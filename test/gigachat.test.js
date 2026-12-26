import test from 'node:test';
import assert from 'node:assert/strict';
import {createGigaChat} from '../gigachat.mjs';

test('Разбор ответа GigaChat, повторное использование токена и отказ при ошибке формата',async()=>{
  const calls=[];
  const outputs=[
    {access_token:'test-access-token',expires_at:Date.now()+60_000},
    {choices:[{message:{content:'{"text":"750 г масла сливочного 82,5%"}'}}]},
    {choices:[{message:{content:'{"offer_id":"P022"}'}}]},
  ];
  const rewrite=createGigaChat({key:'test-authorization-key',transport:async(...args)=>{
    calls.push(args);
    return outputs.shift();
  }});
  assert.deepEqual(await rewrite('тестовая заявка'),{text:'750 г масла сливочного 82,5%'});
  await assert.rejects(rewrite('тестовая заявка'),/не вернула текст/);
  assert.equal(calls.length,3);
  assert.equal(calls[0][2].Authorization,'Basic test-authorization-key');
  assert.equal(calls[1][2].Authorization,'Bearer test-access-token');
  assert.equal(calls[1][0],'https://api.giga.chat/v1/chat/completions');
});

test('Имитации GigaChat: без ключа, тайм-аут, отмена и повтор после отказа сети',async()=>{
  let transportCalls=0;
  const unavailable=async()=>{transportCalls++;throw new Error('Нет сети');};
  await assert.rejects(createGigaChat({transport:unavailable})('заявка'),/не задан серверный ключ/);
  assert.equal(transportCalls,0);
  const retry=createGigaChat({key:'fake',transport:unavailable});
  await assert.rejects(retry('заявка'),/Нет сети/);
  await assert.rejects(retry('ещё заявка'),/Нет сети/);
  assert.equal(transportCalls,2);
  const keepAlive=setTimeout(()=>{},250);
  try{
    const stalled=(_url,_body,_headers,_ca,signal)=>new Promise((resolve,reject)=>{
      if(signal.aborted) reject(signal.reason);
      else signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    });
    await assert.rejects(createGigaChat({key:'fake',transport:stalled,deadlineMs:10})('заявка'),{name:'TimeoutError'});
    const controller=new AbortController();
    const canceled=createGigaChat({key:'fake',transport:stalled})('заявка',controller.signal);
    controller.abort();
    await assert.rejects(canceled,{name:'AbortError'});
  } finally {clearTimeout(keepAlive);}
});
