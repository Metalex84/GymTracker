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
