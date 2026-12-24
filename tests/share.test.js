import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createAccountUI } from '../src/account.js';
import { defaults } from '../src/store.js';
import { PENDING_KEY, addSharedRoutine, capturePendingImport, pendingImport, mailtoLink } from '../src/share.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const SHARE = '1b4e28ba-2fa1-4d2b-9f5c-0123456789ab';
const routine = { name: 'Pierna', exercises: [{ slug: 'squat', sets: [{ w: 60, r: 8, done: true }] }] };

function setup(t, { url = `https://gym.example/?import=${SHARE}`, rpc, insert } = {}) {
  const dom = new JSDOM('<body></body>', { url });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.localStorage = dom.window.localStorage;
  globalThis.FormData = dom.window.FormData;
  globalThis.confirm = () => true;
  t.after(() => dom.window.close());
  let listener;
  let state = defaults();
  const calls = [];
  const writes = [];
  const client = {
    auth: { onAuthStateChange: (fn) => { listener = fn; } },
    rpc: async (name, args) => { calls.push([name, args]); return rpc ? rpc(args) : { data: routine, error: null }; },
    from: (table) => {
      const q = {
        select: () => q, eq: () => q,
        single: async () => (insert ? insert() : { data: { id: SHARE }, error: null }),
        insert: (row) => { if (table === 'shared_routines') calls.push([table, row]); else writes.push(row.state); return q; },
        update: (row) => { writes.push(row.state); return q; },
        maybeSingle: async () => ({ data: writes.length ? { revision: writes.length } : null, error: null }),
      };
      return q;
    },
  };
  let account;
  const render = () => { document.body.innerHTML = `<div id="account-root">${account.html()}</div>`; };
  account = createAccountUI({ replaceState: (n) => { state = n; }, getState: () => state, render }, { client });
  account.start();
  const emit = (id) => listener(id ? 'SIGNED_IN' : 'INITIAL_SESSION', id ? { user: { id, email: `${id}@example.com` } } : null);
  return { account, emit, calls, writes, getState: () => state, dom };
}

test('captura el enlace, lo quita de la URL y avisa en la pantalla de acceso', async (t) => {
  const ctx = setup(t);
  ctx.emit(null);
  await settle();
  assert.equal(ctx.dom.window.location.search, '');
  assert.equal(pendingImport(), SHARE);
  assert.match(document.body.textContent, /Te han compartido una rutina/);
});

test('ignora tokens con formato inválido', (t) => {
  setup(t, { url: 'https://gym.example/?import=../../x' });
  assert.equal(localStorage.getItem(PENDING_KEY), null);
});

test('al iniciar sesión guarda la rutina en favoritas una sola vez y sin marcas', async (t) => {
  const ctx = setup(t);
  ctx.emit('b');
  await settle(); await settle();
  assert.deepEqual(ctx.calls[0], ['claim_shared_routine', { share_id: SHARE }]);
  assert.deepEqual(ctx.getState().routines, [{ id: `shared-${SHARE}`, name: 'Pierna', exercises: [{ slug: 'squat', sets: [{ w: 60, r: 8 }] }] }]);
  assert.equal(pendingImport(), null);
  assert.match(document.body.textContent, /Rutina «Pierna» guardada/);
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(ctx.writes.at(-1).routines.length, 1);
  assert.equal(addSharedRoutine(ctx.getState(), SHARE, routine).id, `shared-${SHARE}`);
  assert.equal(ctx.getState().routines.length, 1);
});

test('si el enlace es de otro destinatario lo explica y descarta el token', async (t) => {
  const ctx = setup(t, { rpc: () => ({ data: null, error: { message: 'share_wrong_recipient' } }) });
  ctx.emit('b');
  await settle(); await settle();
  assert.match(document.body.textContent, /se envió a otro correo/);
  assert.equal(pendingImport(), null);
  assert.equal(ctx.getState().routines.length, 0);
});

test('un fallo de red conserva el token para reintentar', async (t) => {
  const ctx = setup(t, { rpc: () => ({ data: null, error: { message: 'Failed to fetch' } }) });
  ctx.emit('b');
  await settle(); await settle();
  assert.equal(pendingImport(), SHARE);
});

test('compartir guarda una copia limpia y prepara el mailto con el enlace', async (t) => {
  let reply = null;
  const ctx = setup(t, { url: 'https://gym.example/', insert: () => reply || { data: { id: SHARE }, error: null } });
  ctx.emit('a');
  await settle();
  assert.equal(ctx.account.canShare, true);
  const ok = await ctx.account.shareRoutine({ id: 'x', ...routine }, ' B@Example.com ');
  assert.equal(ok.ok, true);
  assert.equal(ok.link, `https://gym.example/?import=${SHARE}`);
  assert.deepEqual(ctx.calls.at(-1), ['shared_routines', {
    recipient_email: 'b@example.com',
    routine: { name: 'Pierna', exercises: [{ slug: 'squat', sets: [{ w: 60, r: 8 }] }] },
  }]);
  const mail = new URL(ok.mailto);
  assert.equal(mail.protocol, 'mailto:');
  assert.equal(decodeURIComponent(mail.pathname), 'b@example.com');
  assert.match(mail.searchParams.get('subject'), /a@example.com te ha compartido la rutina «Pierna»/);
  assert.ok(mail.searchParams.get('body').includes(ok.link));

  assert.match((await ctx.account.shareRoutine(routine, 'a@example.com')).message, /a ti mismo/);
  assert.match((await ctx.account.shareRoutine(routine, 'no-es-correo')).message, /correo válido/);
  reply = { data: null, error: { message: 'share_rate_limited' } };
  assert.match((await ctx.account.shareRoutine(routine, 'b@example.com')).message, /demasiadas rutinas/);
});

test('el mailto escapa caracteres especiales del nombre', () => {
  const href = mailtoLink({ to: 'b@x.es', sender: 'Ana & Co', routine: { name: 'Pecho?&body=x', exercises: routine.exercises }, link: 'https://g/?import=1' });
  const url = new URL(href);
  assert.equal(url.searchParams.get('subject'), 'Ana & Co te ha compartido la rutina «Pecho?&body=x»');
  assert.equal([...url.searchParams.keys()].join(), 'subject,body');
});

test('capturePendingImport no hace nada sin parámetro', (t) => {
  setup(t, { url: 'https://gym.example/' });
  capturePendingImport();
  assert.equal(pendingImport(), null);
});
