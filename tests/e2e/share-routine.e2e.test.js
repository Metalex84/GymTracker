// Prueba end-to-end del flujo de compartir rutinas entre dos usuarios.
// Usa un Supabase local real (Postgres + Auth + PostgREST) y la app compilada en jsdom.
// Requisitos: Docker y `supabase start`. Ejecutar con `npm run test:e2e`.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { build } from 'vite';
import { JSDOM } from 'jsdom';
import { createClient } from '@supabase/supabase-js';

const APP_URL = 'https://gym.example/';
const PASSWORD = 'e2e-Password-123';
const run = Date.now().toString(36);
const users = {
  alice: `alice-${run}@example.test`,
  bob: `bob-${run}@example.test`,
  carol: `carol-${run}@example.test`,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what, timeout = 20000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Tiempo agotado esperando: ${what}`);
    await sleep(100);
  }
}

const status = JSON.parse(execFileSync('supabase', ['status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const API_URL = status.API_URL;
const ANON_KEY = status.ANON_KEY || status.PUBLISHABLE_KEY;

let code;

before(async () => {
  const bundle = await build({
    configFile: false, envDir: false, logLevel: 'silent',
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(API_URL),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(ANON_KEY),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
    },
    build: { write: false, minify: false, lib: { entry: resolve('src/main.js'), formats: ['iife'], name: 'GymTracker' } },
  });
  const output = (Array.isArray(bundle) ? bundle : [bundle]).flatMap((b) => b.output);
  code = output.find((o) => o.type === 'chunk' && o.isEntry).code;

  // Alice y Carol ya tienen cuenta; Bob se registra desde el enlace del correo.
  for (const email of [users.alice, users.carol]) {
    const client = createClient(API_URL, ANON_KEY, { auth: { persistSession: false } });
    const { error } = await client.auth.signUp({ email, password: PASSWORD });
    assert.ifError(error);
  }
}, { timeout: 300000 });


// Abre la app compilada en un navegador simulado con su propio almacenamiento.
function openApp(t, url = APP_URL) {
  const dom = new JSDOM('<div id="app"></div><div id="toast"></div><div id="timer"></div>', {
    url, runScripts: 'outside-only', pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;
  Object.assign(window, { fetch, Headers, Request, Response, AbortController, scrollTo() {}, confirm: () => true });
  window.eval(code);
  const $ = (sel) => doc.querySelector(sel);
  const click = (sel) => { const el = $(sel); assert.ok(el, sel); el.click(); };
  const fill = (sel, value) => { const el = $(sel); assert.ok(el, sel); el.value = value; el.dispatchEvent(new window.Event('input', { bubbles: true })); };
  const submit = (sel) => $(sel).dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  const text = () => doc.body.textContent;
  const wait = (re, what = String(re)) => until(() => re.test(text()), what);
  async function signIn(email, { signup = false } = {}) {
    await until(() => $('#auth-form'), 'formulario de acceso');
    if (signup) click('[data-account-act="mode"][data-mode="signup"]');
    fill('#auth-email', email);
    fill('#auth-password', PASSWORD);
    submit('#auth-form');
    await wait(/Progreso sincronizado/, `sesión de ${email}`);
  }
  return { window, doc, $, click, fill, submit, text, wait, signIn };
}

const cloudState = async (email) => {
  const client = createClient(API_URL, ANON_KEY, { auth: { persistSession: false } });
  const { data: { user }, error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  assert.ifError(error);
  const { data } = await client.from('user_progress').select('state').eq('user_id', user.id).maybeSingle();
  return data?.state;
};

let link;

test('Alice crea una rutina y la comparte por correo con Bob', async (t) => {
  const app = openApp(t);
  await app.signIn(users.alice);
  app.click('[data-id="catalog"]');
  for (const slug of ['bench-press', 'pull-up']) {
    app.click(`.card[data-slug="${slug}"]`);
    app.click('.modal [data-act="add"]');
    app.click('.modal [data-act="close"]');
  }
  app.click('[data-id="workout"]');
  app.fill('[data-ei="0"][data-si="0"][data-k="w"]', '60');
  app.fill('[data-ei="0"][data-si="0"][data-k="r"]', '8');
  app.click('[data-act="save-routine"]');
  app.fill('#routine-name', 'Torso E2E');
  app.submit('#routine-form');
  await app.wait(/Torso E2E/);

  app.click('[data-act="share-routine"]');
  app.fill('#share-email', users.alice);
  app.submit('#share-form');
  await until(() => /a ti mismo/.test(app.$('#share-error')?.textContent), 'rechazo del autoenvío');

  app.$('#share-email').value = users.bob;
  app.submit('#share-form');
  const mailto = await until(() => app.$('#share-mailto')?.getAttribute('href'), 'enlace mailto preparado');
  const mail = new URL(mailto);
  assert.equal(decodeURIComponent(mail.pathname), users.bob);
  assert.match(mail.searchParams.get('subject'), /Torso E2E/);
  link = mail.searchParams.get('body').match(/https:\/\/gym\.example\/\?import=[0-9a-f-]{36}/)?.[0];
  assert.ok(link, 'el cuerpo del correo incluye el enlace de importación');
  assert.equal(app.$('#share-link').value, link);
});

test('Bob, sin cuenta, abre el enlace, se registra y la rutina queda en sus favoritas', async (t) => {
  assert.ok(link);
  const app = openApp(t, link);
  assert.equal(app.window.location.search, '', 'el token se quita de la URL');
  await app.wait(/Te han compartido una rutina/);
  await app.signIn(users.bob, { signup: true });
  await app.wait(/Rutina «Torso E2E» guardada en tus favoritas/);
  app.click('[data-id="routines"]');
  await app.wait(/Torso E2E/);
  assert.match(app.text(), /2 ejercicios/);

  const state = await until(async () => {
    const s = await cloudState(users.bob);
    return s?.routines?.length ? s : null;
  }, 'rutina sincronizada en la nube de Bob');
  assert.equal(state.routines[0].name, 'Torso E2E');
  assert.deepEqual(state.routines[0].exercises.map((e) => e.slug), ['bench-press', 'pull-up']);
  assert.deepEqual(state.routines[0].exercises[0].sets[0], { w: '60', r: '8' });
});

test('abrir el enlace otra vez no duplica la rutina de Bob', async (t) => {
  const app = openApp(t, link);
  await app.signIn(users.bob);
  await app.wait(/Rutina «Torso E2E» guardada/);
  await sleep(1500);
  const state = await cloudState(users.bob);
  assert.equal(state.routines.length, 1);
});

test('Carol no puede usar el enlace enviado a Bob', async (t) => {
  const app = openApp(t, link);
  await app.signIn(users.carol);
  await app.wait(/se envió a otro correo/);
  const state = await cloudState(users.carol);
  assert.equal(state?.routines?.length ?? 0, 0);
});

test('la base de datos no deja leer rutinas compartidas ajenas', async () => {
  const client = createClient(API_URL, ANON_KEY, { auth: { persistSession: false } });
  await client.auth.signInWithPassword({ email: users.carol, password: PASSWORD });
  const { data } = await client.from('shared_routines').select('id');
  assert.deepEqual(data, []);
  const anon = createClient(API_URL, ANON_KEY, { auth: { persistSession: false } });
  const { error } = await anon.rpc('claim_shared_routine', { share_id: link.split('=')[1] });
  assert.ok(error, 'un anónimo no puede reclamar el enlace');
});
