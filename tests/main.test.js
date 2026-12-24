import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { build } from 'vite';
import { JSDOM } from 'jsdom';

test('Perfil cambia el catálogo a lista o cuadrícula y conserva filtros, detalle y preferencia al recargar', async (t) => {
  const bundle = await build({
    configFile: false,
    envDir: false,
    logLevel: 'silent',
    define: {
      'import.meta.env.VITE_SUPABASE_URL': '""',
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': '""',
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
    },
    build: {
      write: false,
      minify: false,
      lib: { entry: resolve('src/main.js'), formats: ['iife'], name: 'GymTracker' },
    },
  });
  const output = (Array.isArray(bundle) ? bundle : [bundle]).flatMap((result) => result.output);
  const code = output.find((item) => item.type === 'chunk' && item.isEntry).code;
  const dom = new JSDOM('<div id="app"></div><div id="toast"></div><div id="timer"></div>', {
    url: 'https://gym.example/', runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  dom.window.scrollTo = () => {};
  dom.window.eval(code);
  const doc = dom.window.document;
  const click = (selector) => {
    const button = doc.querySelector(selector);
    assert.ok(button, selector);
    button.click();
  };
  click('[data-account-act="guest"]');
  assert.ok(doc.querySelector('#grid'));
  assert.equal(doc.querySelector('#grid').classList.contains('exercise-list'), false);
  const searchFor = (query) => {
    const input = doc.getElementById('q');
    input.value = query;
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    return [...doc.querySelectorAll('.card')].map((card) => card.dataset.slug);
  };
  const total = doc.querySelectorAll('.card').length;
  for (const [query, slug] of [
    ['press de banca', 'bench-press'],
    ['peso muerto', 'deadlift'],
    ['dominadas', 'pull-up'],
    ['sentadilla bulgara', 'bulgarian-split-squat'],
    ['SENTADILLA BÚLGARA', 'bulgarian-split-squat'],
    ['sentadilla bu\u0301lgara', 'bulgarian-split-squat'],
    ['  rumano   peso muerto  ', 'romanian-deadlift'],
    ['lagartijas', 'push-up'],
    ['pajaros', 'rear-delt-fly'],
    ['bench press', 'bench-press'],
    ['biceps', 'bicep-curl'],
    ['maquina pecho', 'machine-chest-press'],
  ]) {
    assert.ok(searchFor(query).includes(slug), `${query} encuentra ${slug}`);
  }
  assert.deepEqual(searchFor('ejercicio inexistente xyz'), []);
  assert.equal(doc.getElementById('count').textContent, '0 ejercicios');
  assert.equal(searchFor('   ').length, total);

  searchFor('press de banca');
  const equipment = doc.getElementById('f-equip');
  equipment.value = 'Dumbbell';
  equipment.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.ok(doc.querySelector('.card[data-slug="dumbbell-bench-press"]'));
  assert.equal(doc.querySelector('.card[data-slug="bench-press"]'), null);
  equipment.value = '';
  equipment.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const muscle = doc.getElementById('f-muscle');
  muscle.value = 'Quads';
  muscle.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(doc.querySelectorAll('.card').length, 0);
  searchFor('');
  muscle.value = 'Triceps';
  muscle.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const primaryOnly = doc.querySelectorAll('.card').length;
  assert.equal(doc.querySelector('.card[data-slug="bench-press"]'), null, 'bench press tiene tríceps solo como secundario');
  const secondary = doc.getElementById('f-secondary');
  secondary.checked = true;
  secondary.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.ok(doc.querySelectorAll('.card').length > primaryOnly);
  secondary.checked = false;
  secondary.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  muscle.value = '';
  muscle.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.ok(searchFor('estiramiento').includes('hamstring-stretch'));
  const hideStretch = doc.getElementById('f-stretch');
  hideStretch.checked = true;
  hideStretch.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(doc.querySelector('.card[data-slug="hamstring-stretch"]'), null);
  hideStretch.checked = false;
  hideStretch.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(searchFor('').length, total);
  assert.equal(doc.querySelector('.card[data-slug="bench-press"] .name').textContent, 'Bench Press');
  searchFor('ejercicio inexistente xyz');
  muscle.value = 'Quads';
  muscle.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  equipment.value = 'Dumbbell';
  equipment.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  hideStretch.checked = true;
  hideStretch.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const secondaryBeforeClear = doc.getElementById('f-secondary');
  secondaryBeforeClear.checked = true;
  secondaryBeforeClear.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(doc.getElementById('f-secondary').checked, true);
  assert.equal(doc.querySelectorAll('.card').length, 0);
  click('[data-act="clear-filters"]');
  assert.equal(doc.getElementById('q').value, '');
  assert.equal(doc.getElementById('f-muscle').value, '');
  assert.equal(doc.getElementById('f-equip').value, '');
  assert.equal(doc.getElementById('f-stretch').checked, false);
  assert.equal(doc.getElementById('f-secondary').checked, false);
  assert.equal(doc.querySelectorAll('.card').length, total);
  assert.equal(doc.getElementById('count').textContent, `${total} ejercicios`);
  assert.equal(doc.activeElement, doc.getElementById('q'));
  click('[data-act="clear-filters"]');
  click('[data-id="workout"]');
  click('[data-id="catalog"]');
  assert.equal(doc.getElementById('q').value, '');
  assert.equal(doc.querySelectorAll('.card').length, total);
  click('[data-id="profile"]');
  doc.getElementById('profile-name').value = 'Ana';
  doc.querySelector('[value="list"]').checked = true;
  click('#profile-form [type="submit"]');
  click('[data-id="catalog"]');
  assert.equal(doc.getElementById('grid').classList.contains('exercise-list'), true);
  const count = doc.querySelectorAll('.card').length;
  const search = doc.getElementById('q');
  search.value = 'bench';
  search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.ok(doc.querySelectorAll('.card').length > 0);
  assert.ok(doc.querySelectorAll('.card').length < count);
  click('[data-act="clear-filters"]');
  assert.equal(doc.getElementById('grid').classList.contains('exercise-list'), true);
  assert.equal(doc.querySelectorAll('.card').length, count);
  searchFor('bench');
  click('.card');
  assert.ok(doc.querySelector('.modal'));
  click('.modal [data-act="add"]');
  click('.modal [data-act="close"]');
  click('[data-id="workout"]');
  assert.ok(doc.querySelector('.sets'));
  click('[data-id="profile"]');
  assert.equal(doc.getElementById('profile-name').value, 'Ana');
  assert.equal(doc.querySelector('[value="list"]').checked, true);

  const stored = dom.window.localStorage.getItem('gym-tracker:v1');
  click('[data-account-act="login"]');
  click('[data-account-act="guest"]');
  click('[data-id="catalog"]');
  assert.equal(doc.getElementById('grid').classList.contains('exercise-list'), true);
  assert.equal(JSON.parse(stored).profile.name, 'Ana');
  click('[data-id="profile"]');
  doc.querySelector('[value="grid"]').checked = true;
  click('#profile-form [type="submit"]');
  click('[data-id="catalog"]');
  assert.equal(doc.getElementById('grid').classList.contains('exercise-list'), false);
});
