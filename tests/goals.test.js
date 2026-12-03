import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// A minimal DOM exercises initialization and nested back navigation without
// depending on Telegram or a network connection.
test('Goals registers, opens and delegates back to its nested screen', () => {
  const listeners = new Map();
  const elements = new Map();
  const element = key => {
    if (!elements.has(key)) elements.set(key, {
      value: key === '#lgFilter' ? 'active' : '',
      addEventListener(type, callback) { listeners.set(key + ':' + type, callback); },
      click() { listeners.get(key + ':click')?.(); },
      innerHTML: ''
    });
    return elements.get(key);
  };
  let nested = false;
  const root = {
    classList: { remove() {}, add() {} }, innerHTML: '',
    querySelector(key) {
      if (key === '.lg-task-backdrop') return null;
      if (key === '[data-goals-back]') return nested ? element(key) : null;
      return element(key);
    },
    querySelectorAll() { return []; }
  };
  const store = new Map();
  const context = {
    document: { getElementById: id => id === 'goalsView' ? root : null, addEventListener() {} },
    window: { addEventListener() {} }, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    Date, Math, JSON, String, Number, Array, Set
  };
  runInNewContext(readFileSync('web/js/goals.js', 'utf8'), context);
  assert.equal(typeof context.window.ShytphoneGoals.open, 'function');
  context.window.ShytphoneGoals.open();
  assert.match(root.innerHTML, /My Goals/);
  assert.equal(context.window.ShytphoneGoals.back(), false);
  let clicked = false;
  element('[data-goals-back]').addEventListener('click', () => { clicked = true; });
  nested = true;
  assert.equal(context.window.ShytphoneGoals.back(), true);
  assert.equal(clicked, true);
});

test('Goals refuses to upload a dirty local snapshot over a newer cloud version', () => {
  const store = new Map([
    ['shytphone:user:123:shytphone-goals-v1', JSON.stringify([{id:'g',title:'Local'}])],
    ['shytphone:user:123:shytphone-goal-tasks-v1', '[]'],
    ['shytphone:user:123:shytphone-goals-sync-v1', JSON.stringify({revision:1,dirty:true})],
  ]);
  const elements = new Map();
  const element = key => {
    if (!elements.has(key)) elements.set(key, { value:key === '#lgFilter'?'active':'', innerHTML:'', addEventListener() {} });
    return elements.get(key);
  };
  const root = { innerHTML:'', classList:{remove(){},add(){},contains(){return false}},
    querySelector: key => key === '[data-goals-back]' || key === '.lg-task-backdrop' ? null : element(key), querySelectorAll:()=>[] };
  const calls = []; let warning = '';
  const tg = {initDataUnsafe:{user:{id:123}}, BackButton:{show(){}}, showAlert(msg){warning=msg},
    Serverless:{call(name,input,cb){calls.push(input);cb(null,{goals:[{id:'g',title:'Cloud'}],tasks:[],revision:2})}}};
  const context = {document:{getElementById:id=>id==='goalsView'?root:null,addEventListener(){}},window:{Telegram:{WebApp:tg},addEventListener(){}},
    localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)}, Date,Math,JSON,String,Number,Array,Set,console:{warn(){}}};
  runInNewContext(readFileSync('web/js/goals.js','utf8'),context);
  context.window.ShytphoneGoals.open();
  assert.equal(calls.length,1);
  assert.equal(calls[0].action,'load');
  assert.match(warning,/another device/);
  assert.equal(JSON.parse(store.get('shytphone:user:123:shytphone-goals-v1'))[0].title,'Local');
});
