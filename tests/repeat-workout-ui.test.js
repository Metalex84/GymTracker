import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { build } from 'vite';
import { JSDOM } from 'jsdom';

const bundle = await build({
  configFile: false, envDir: false, logLevel: 'silent',
  define: {
    'import.meta.env.VITE_SUPABASE_URL': '""',
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': '""',
    'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
  },
  build: {
    write: false, minify: false,
    lib: { entry: resolve('src/main.js'), formats: ['iife'], name: 'GymTracker' },
  },
});
const output = (Array.isArray(bundle) ? bundle : [bundle]).flatMap((result) => result.output);
const code = output.find((item) => item.type === 'chunk' && item.isEntry).code;
const repeat = '[data-act="repeat-last-workout"]';
const history = () => [{
  id: 'latest', date: 1700000000000, duration: 600000,
  exercises: [
    { slug: 'bench-press', sets: [{ w: '42,5', r: '8' }, { w: 40, r: 10, done: true }] },
    { slug: 'pull-up', sets: [{ w: '', r: 12 }] },
    { slug: 'plank', sets: [{ w: '', r: 60 }] },
  ],
}, {
  id: 'older', date: 1600000000000, duration: 60000,
  exercises: [{ slug: 'deadlift', sets: [{ w: 100, r: 5 }] }],
}];

function setup(t, stored = {}) {
  const dom = new JSDOM('<div id="app"></div><div id="toast"></div><div id="timer"></div>', {
    url: 'https://gym.example/', runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;
  window.scrollTo = () => {};
  window.confirm = () => assert.fail('No debe confirmar sin entreno en curso');
  window.localStorage.setItem('gym-tracker:v1', JSON.stringify(stored));
  window.eval(code);
  const click = (selector) => {
    const button = doc.querySelector(selector);
    assert.ok(button, selector);
    button.click();
  };
  const input = (selector, value) => {
    const el = doc.querySelector(selector);
    assert.ok(el, selector);
    el.value = value;
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const state = () => JSON.parse(window.localStorage.getItem('gym-tracker:v1'));
  click('[data-account-act="guest"]');
  return { window, doc, click, input, state };
}

test('repite la última sesión completa, conserva orden y valores y no modifica el historial', (t) => {
  const original = history();
  const { doc, click, input, state } = setup(t, { history: original });
  click('[data-id="history"]');
  assert.equal(doc.querySelector(repeat).textContent, 'Repetir último entrenamiento');
  const startedBefore = Date.now();
  click(repeat);
  const loaded = state().workout;
  assert.equal(doc.querySelector('#tabs .on').dataset.id, 'workout');
  assert.ok(!original.some((w) => w.id === loaded.id));
  assert.ok(loaded.startedAt >= startedBefore && loaded.startedAt <= Date.now());
  assert.equal(Object.hasOwn(loaded, 'date'), false);
  assert.equal(Object.hasOwn(loaded, 'duration'), false);
  assert.deepEqual(loaded.exercises, original[0].exercises.map((e) => ({
    slug: e.slug, sets: e.sets.map((s) => ({ w: s.w, r: s.r, done: false })),
  })));
  assert.equal(doc.querySelectorAll('.sets tbody tr').length, 4);
  assert.equal(doc.querySelectorAll('.tick.on, tr.done').length, 0);
  const references = [...doc.querySelectorAll('.ex-head')].map((el) => el.textContent);
  assert.equal(references.length, 3);
  assert.match(references[0], /Última vez \(.+\): 42,5×8 · 40×10/);
  assert.match(references[1], /Última vez \(.+\): 12 reps/);
  assert.match(references[2], /Última vez \(.+\): 60 s/);
  assert.deepEqual(state().history, original);

  input('[data-ei="0"][data-si="0"][data-k="w"]', '99');
  click('[data-act="toggle"][data-ei="0"][data-si="0"]');
  click('[data-act="del-set"][data-ei="0"][data-si="1"]');
  click('[data-act="del-ex"][data-ei="1"]');
  assert.deepEqual(state().history, original);
  assert.match(doc.querySelector('.ex-head').textContent, /42,5×8 · 40×10/);

  const reloaded = setup(t, state());
  reloaded.click('[data-id="workout"]');
  assert.deepEqual(reloaded.state().workout, state().workout);
  assert.match(reloaded.doc.querySelector('.ex-head').textContent, /42,5×8 · 40×10/);
  click('[data-act="finish"]');
  assert.equal(state().history.length, 3);
  assert.equal(state().history[0].id, loaded.id);
  assert.deepEqual(state().history.slice(1), original);
});

test('cancelar conserva el entreno y descanso; confirmar crea otra sesión y limpia el descanso', (t) => {
  const { window, doc, click, state } = setup(t, { history: history() });
  click('[data-id="workout"]');
  click(repeat);
  click('[data-act="toggle"][data-ei="0"][data-si="0"]');
  assert.ok(doc.querySelector('#timer .timer-bar'));
  const before = state();
  let confirmations = 0;
  window.confirm = (message) => {
    confirmations += 1;
    assert.match(message, /Reemplazar el entreno en curso/);
    return false;
  };
  click(repeat);
  assert.equal(confirmations, 1);
  assert.deepEqual(state(), before);
  assert.ok(doc.querySelector('#timer .timer-bar'));

  click('[data-id="history"]');
  window.confirm = () => { confirmations += 1; return true; };
  click(repeat);
  assert.equal(confirmations, 2);
  assert.notEqual(state().workout.id, before.workout.id);
  assert.ok(state().workout.exercises.flatMap((e) => e.sets).every((s) => s.done === false));
  assert.deepEqual(state().history, before.history);
  assert.equal(doc.querySelector('#timer .timer-bar'), null);
});

test('no permite repetir sin historial ni cargar parcialmente ejercicios no disponibles', (t) => {
  const empty = setup(t);
  for (const tab of ['workout', 'history']) {
    empty.click(`[data-id="${tab}"]`);
    assert.equal(empty.doc.querySelector(repeat).disabled, true);
    const before = empty.state();
    empty.click(repeat);
    assert.deepEqual(empty.state(), before);
  }
  const unavailable = history();
  unavailable[0].exercises.push({ slug: 'not-in-catalog', sets: [{ w: 5, r: 8 }] });
  const existing = { id: 'active', startedAt: 1, exercises: [] };
  const app = setup(t, { history: unavailable, workout: existing });
  app.click('[data-id="workout"]');
  const before = app.state();
  app.click(repeat);
  assert.deepEqual(app.state(), before);
  assert.match(app.doc.getElementById('toast').textContent, /no disponibles/);
});

test('confirma incluso si el entreno actual está vacío y mantiene visible un error de guardado', (t) => {
  const { window, doc, click, state } = setup(t, {
    history: history(), workout: { id: 'empty', startedAt: 1, exercises: [] },
  });
  click('[data-id="workout"]');
  const before = state();
  let confirmations = 0;
  window.confirm = () => { confirmations += 1; return false; };
  click(repeat);
  assert.equal(confirmations, 1);
  assert.deepEqual(state(), before);
  window.confirm = () => true;
  window.Storage.prototype.setItem = () => { throw new Error('quota'); };
  click(repeat);
  assert.match(doc.getElementById('toast').textContent, /No se pudo guardar/);
  assert.equal(doc.querySelectorAll('.sets').length, 3);
});
