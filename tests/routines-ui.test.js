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

function setup(t, stored) {
  const dom = new JSDOM('<div id="app"></div><div id="toast"></div><div id="timer"></div>', {
    url: 'https://gym.example/', runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;
  window.scrollTo = () => {};
  window.confirm = () => true;
  if (stored) window.localStorage.setItem('gym-tracker:v1', JSON.stringify(stored));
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
  const submitName = (name) => {
    input('#routine-name', name);
    doc.getElementById('routine-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  };
  const state = () => JSON.parse(window.localStorage.getItem('gym-tracker:v1'));
  click('[data-account-act="guest"]');
  return { window, doc, click, input, submitName, state };
}

test('crea una rutina sin terminar el entreno, la carga completa y mantiene copias independientes', (t) => {
  const { window, doc, click, input, submitName, state } = setup(t);
  click('[data-id="routines"]');
  assert.match(doc.getElementById('view').textContent, /Todavía no tienes rutinas/);
  click('[data-act="go-catalog"]');
  for (const slug of ['bench-press', 'pull-up']) {
    click(`.card[data-slug="${slug}"]`);
    click('.modal [data-act="add"]');
    click('.modal [data-act="close"]');
  }
  click('[data-id="workout"]');
  input('[data-ei="0"][data-si="0"][data-k="w"]', '42,5');
  input('[data-ei="0"][data-si="0"][data-k="r"]', '8');
  input('[data-ei="1"][data-si="0"][data-k="r"]', '12');
  click('[data-act="add-set"][data-ei="0"]');
  const original = state().workout;
  click('[data-act="save-routine"]');
  assert.equal(doc.activeElement.id, 'routine-name');
  assert.equal(doc.getElementById('routine-name').maxLength, 80);
  submitName('   ');
  assert.match(doc.getElementById('routine-error').textContent, /Escribe un nombre/);
  assert.equal(state().routines.length, 0);
  click('#routine-form [data-act="close"]');
  assert.equal(doc.querySelector('#routine-form'), null);
  click('[data-act="save-routine"]');
  const name = '  Torso <img src=x onerror=alert(1)>  ';
  submitName(name);
  const saved = state();
  assert.equal(saved.routines.length, 1);
  assert.equal(saved.routines[0].name, name.trim());
  assert.equal(saved.history.length, 0);
  assert.deepEqual(saved.workout, original);
  assert.equal(doc.querySelector('.routine-card h2').textContent, name.trim());
  assert.equal(doc.querySelector('.routine-card img'), null);
  const routine = saved.routines[0];
  assert.deepEqual(routine.exercises.map((e) => e.slug), ['bench-press', 'pull-up']);
  assert.deepEqual(routine.exercises.map((e) => e.sets.length), [4, 3]);
  assert.equal(Object.hasOwn(routine.exercises[0].sets[0], 'done'), false);

  click('[data-id="workout"]');
  click('[data-act="toggle"][data-ei="0"][data-si="0"]');
  assert.ok(doc.querySelector('#timer .timer-bar'));
  click('[data-act="go-routines"]');
  const beforeCancel = state();
  let confirmations = 0;
  window.confirm = () => { confirmations += 1; return false; };
  click('[data-act="load-routine"]');
  assert.equal(confirmations, 1);
  assert.deepEqual(state(), beforeCancel);
  assert.ok(doc.querySelector('#timer .timer-bar'));
  window.confirm = () => true;
  click('[data-act="load-routine"]');
  const loaded = state().workout;
  assert.notEqual(loaded.id, original.id);
  assert.ok(loaded.startedAt >= original.startedAt);
  assert.deepEqual(loaded.exercises.map((e) => e.slug), ['bench-press', 'pull-up']);
  assert.deepEqual(loaded.exercises.map((e) => e.sets.length), [4, 3]);
  assert.deepEqual(loaded.exercises[0].sets[0], { w: '42,5', r: '8', done: false });
  assert.equal(loaded.exercises.flatMap((e) => e.sets).every((s) => !s.done), true);
  assert.equal(doc.querySelector('#timer .timer-bar'), null);
  assert.equal(doc.querySelector('#tabs .on').dataset.id, 'workout');
  input('[data-ei="0"][data-si="0"][data-k="w"]', '99');
  click('[data-act="del-ex"][data-ei="1"]');
  assert.deepEqual(state().routines[0], routine);
  click('[data-act="go-routines"]');
  click('[data-act="load-routine"]');
  assert.equal(state().workout.exercises[0].sets[0].w, '42,5');
  click('[data-act="go-routines"]');
  click('[data-act="rename-routine"]');
  assert.equal(doc.getElementById('routine-name').value, name.trim());
  submitName('Mi rutina');
  assert.equal(state().routines[0].id, routine.id);
  assert.equal(state().routines[0].name, 'Mi rutina');

  const reloaded = setup(t, state());
  reloaded.click('[data-id="routines"]');
  assert.equal(reloaded.doc.querySelector('.routine-card h2').textContent, 'Mi rutina');
  reloaded.click('[data-id="workout"]');
  reloaded.click('[data-act="discard"]');
  reloaded.click('[data-act="go-routines"]');
  reloaded.window.confirm = () => assert.fail('No debe confirmar cuando no hay sesión');
  reloaded.click('[data-act="load-routine"]');
  assert.equal(reloaded.state().workout.exercises.length, 2);

  click('[data-id="workout"]');
  click('[data-act="toggle"][data-ei="0"][data-si="0"]');
  click('[data-act="finish"]');
  assert.equal(state().history.length, 1);
  click('[data-act="save-history-routine"]');
  submitName('Desde historial');
  assert.equal(state().routines.length, 2);
  assert.equal(state().routines[0].exercises[0].sets.length, 1);
  assert.deepEqual(state().routines[0].exercises, state().history[0].exercises);
  const beforeDelete = state();
  window.confirm = () => false;
  click('[data-act="delete-routine"]');
  assert.deepEqual(state(), beforeDelete);
  window.confirm = () => true;
  click('[data-act="delete-routine"]');
  click('[data-act="load-routine"]');
  click('[data-act="go-routines"]');
  const workout = state().workout;
  click('[data-act="delete-routine"]');
  assert.deepEqual(state().workout, workout);
  assert.equal(state().history.length, 1);
  assert.equal(state().routines.length, 0);
});

test('rechaza rutinas sin series, permite cancelar con Escape y protege ante ejercicios no disponibles', (t) => {
  const { window, doc, click, state } = setup(t, {
    workout: { id: 'old', startedAt: 1, exercises: [{ slug: 'bench-press', sets: [] }] },
    history: [],
    routines: [{ id: 'unknown', name: 'Catálogo anterior', exercises: [{ slug: 'unknown', sets: [{ w: '', r: 1 }] }] }],
  });
  click('[data-id="workout"]');
  click('[data-act="save-routine"]');
  assert.equal(doc.querySelector('#routine-form'), null);
  assert.match(doc.getElementById('toast').textContent, /al menos una serie/);
  click('[data-act="add-set"][data-ei="0"]');
  click('[data-act="save-routine"]');
  const name = doc.getElementById('routine-name');
  doc.querySelector('#routine-form [data-act="close"]').focus();
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.equal(doc.activeElement, name);
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(doc.querySelector('#routine-form'), null);
  assert.equal(state().routines.length, 1);
  click('[data-act="go-routines"]');
  const before = state();
  window.confirm = () => assert.fail('No debe reemplazar la sesión con ejercicios desconocidos');
  click('[data-act="load-routine"]');
  assert.deepEqual(state(), before);
  assert.match(doc.getElementById('toast').textContent, /no disponibles/);
});

test('no oculta el aviso de error cuando el navegador no puede guardar una rutina', (t) => {
  const { window, doc, click, submitName } = setup(t, {
    workout: { id: 'w1', startedAt: 1, exercises: [{ slug: 'bench-press', sets: [{ w: '', r: '', done: false }] }] },
    history: [],
  });
  click('[data-id="workout"]');
  click('[data-act="save-routine"]');
  window.Storage.prototype.setItem = () => { throw new Error('quota'); };
  submitName('Sin espacio');
  assert.match(doc.getElementById('toast').textContent, /No se pudo guardar/);
  assert.equal(doc.querySelector('.routine-card h2').textContent, 'Sin espacio');
  click('[data-act="load-routine"]');
  assert.match(doc.getElementById('toast').textContent, /No se pudo guardar/);
});
