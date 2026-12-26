import test from 'node:test';
import assert from 'node:assert/strict';
import {classify,interpret} from '../src/intent.js';
import {parse} from '../src/parse.js';

test('Маршрутизация диалога на новых репликах',()=>{
  const examples=[
    ['Уменьши объем до 500 граммов','revise'],
    ['Пересчитай на 900 г','revise'],
    ['Поясни, почему выбран именно этот поставщик','explain'],
    ['Откуда взялась такая цена','explain'],
    ['Новая заявка для кухни','new'],
    ['Хочу купить муку','new'],
    ['Вчера было облачно','uncertain'],
    ['Спасибо','uncertain']
  ];
  for (const [phrase,expected] of examples) assert.equal(classify(phrase),expected,phrase);
});

test('Модель маршрутизирует правку, а неизвестное сообщение оставляет заявку прежней',()=>{
  const previous=parse('750 г масла сливочного 82,5%');
  const step=interpret('Уменьши объем до 500 граммов',previous);
  assert.equal(step.intent,'revise');
  assert.equal(step.request.amount,500);
  assert.equal(step.request.required.fat,82.5);
  assert.equal(interpret('Вчера было облачно',previous).intent,'uncertain');
  assert.equal(interpret('Поясни, почему выбран именно этот поставщик',previous).intent,'explain');
  assert.equal(interpret('Измени на 10 кг риса круглозерного',previous).request.product,'рис');
});
