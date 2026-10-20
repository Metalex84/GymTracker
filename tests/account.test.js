import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createAccountUI } from '../src/account.js';
import { defaults, save } from '../src/store.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 15));

function setup(t, { configured = true } = {}) {
  const dom = new JSDOM('<body></body>', { url: 'https://gym.example/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.localStorage = dom.window.localStorage;
  globalThis.FormData = dom.window.FormData;
  globalThis.confirm = () => true;
  t.after(() => dom.window.close());
  let listener;
  let state = defaults();
  const calls = [];
  const remote = new Map();
  const emit = (event, id) => listener(event, id ? { user: { id, email: `${id}@example.com` } } : null);
  const auth = {
    onAuthStateChange: (fn) => { listener = fn; },
    signInWithPassword: async (data) => {
      calls.push(['signin', data]);
      emit('SIGNED_IN', 'a');
      return { error: null };
    },
    signUp: async (data) => { calls.push(['signup', data]); return { error: null }; },
    resetPasswordForEmail: async (...args) => { calls.push(['reset', ...args]); return { error: null }; },
    updateUser: async (data) => { calls.push(['update', data]); return { error: null }; },
    signInWithOAuth: async (data) => { calls.push(['google', data]); return { error: null }; },
    signOut: async () => { emit('SIGNED_OUT', null); return { error: null }; },
  };
  const client = { auth, from: () => {
    let userId;
    const query = {
      select: () => query,
      eq: (key, value) => { if (key === 'user_id') userId = value; return query; },
      maybeSingle: async () => ({ data: remote.get(userId) || null, error: null }),
    };
    return query;
  } };
  let account;
  const render = () => {
    document.body.innerHTML = `<div id="account-root">${account.html()}</div><main id="workspace" ${account.locked() ? 'inert' : ''}>${account.allowed() ? state.history.map((w) => w.id).join(',') : ''}</main>`;
  };
  account = createAccountUI({
    replaceState: (next) => { state = next; },
    getState: () => state,
    render,
  }, { client: configured ? client : null });
  const click = (action) => {
    const el = document.querySelector(`[data-account-act="${action}"]`);
    assert.ok(el, `button ${action}`);
    el.click();
  };
  const submit = () => document.getElementById('auth-form')
    .dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  account.start();
  return { account, emit, calls, auth, remote, click, submit, getState: () => state };
}

test('sin configuración explica cómo activarla y permite usar el progreso local', (t) => {
  const ctx = setup(t, { configured: false });
  save({ ...defaults(), history: [{ id: 'legacy' }] });
  assert.match(document.body.textContent, /Falta configurar Supabase/);
  assert.equal(document.querySelector('fieldset').disabled, true);
  ctx.click('guest');
  assert.equal(ctx.account.isGuest, true);
  assert.equal(ctx.getState().history[0].id, 'legacy');
  ctx.click('login');
  assert.equal(ctx.account.allowed(), false);
});

test('login por correo carga la cuenta y salir no muestra datos de esa cuenta', async (t) => {
  const ctx = setup(t);
  ctx.remote.set('a', { state: { ...defaults(), history: [{ id: 'private-a' }] }, revision: 1 });
  ctx.emit('INITIAL_SESSION', null);
  await settle();
  document.getElementById('auth-email').value = 'a@example.com';
  document.getElementById('auth-password').value = 'test-password';
  ctx.submit();
  await settle();
  assert.equal(ctx.calls[0][0], 'signin');
  assert.equal(ctx.account.allowed(), true);
  assert.match(document.getElementById('workspace').textContent, /private-a/);
  ctx.emit('TOKEN_REFRESHED', 'a');
  await settle();
  assert.equal(ctx.getState().history[0].id, 'private-a');
  ctx.click('logout');
  await settle();
  assert.equal(ctx.account.allowed(), false);
  assert.deepEqual(ctx.getState().history, []);
  assert.doesNotMatch(document.body.textContent, /private-a/);
});

test('Google usa OAuth y la URL de retorno de la aplicación', async (t) => {
  const ctx = setup(t);
  ctx.emit('INITIAL_SESSION', null);
  await settle();
  const button = document.querySelector('[data-account-act="google"]');
  assert.equal(button.textContent.trim(), 'Continuar con Google');
  const icon = button.querySelector('svg');
  assert.ok(icon);
  assert.equal(icon.getAttribute('aria-hidden'), 'true');
  assert.equal(icon.getAttribute('focusable'), 'false');
  icon.querySelector('path').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await settle();
  assert.deepEqual(ctx.calls[0], ['google', {
    provider: 'google', options: { redirectTo: 'https://gym.example/' },
  }]);
});

test('registro, solicitud de recuperación y actualización de contraseña', async (t) => {
  const ctx = setup(t);
  ctx.emit('INITIAL_SESSION', null);
  await settle();
  ctx.click('mode');
  document.getElementById('auth-email').value = 'new@example.com';
  document.getElementById('auth-password').value = 'test-password';
  ctx.submit();
  await settle();
  assert.equal(ctx.calls[0][0], 'signup');
  assert.match(document.body.textContent, /confirmación/);
  ctx.click('mode');
  document.querySelector('[data-mode="reset"]').click();
  document.getElementById('auth-email').value = 'new@example.com';
  ctx.submit();
  await settle();
  assert.equal(ctx.calls[1][0], 'reset');
  assert.match(document.body.textContent, /recibirás un enlace/);
  ctx.emit('PASSWORD_RECOVERY', 'a');
  await settle();
  assert.equal(ctx.account.allowed(), false);
  assert.match(document.body.textContent, /Nueva contraseña/);
  document.getElementById('auth-password').value = 'new-test-password';
  ctx.submit();
  await settle();
  assert.equal(ctx.calls[2][0], 'update');
  assert.equal(ctx.account.allowed(), true);
  assert.match(document.body.textContent, /Contraseña actualizada/);
});

test('un error de login se muestra sin habilitar el progreso privado', async (t) => {
  const ctx = setup(t);
  ctx.emit('INITIAL_SESSION', null);
  await settle();
  ctx.auth.signInWithPassword = async () => ({ error: { code: 'invalid_credentials' } });
  document.getElementById('auth-email').value = 'a@example.com';
  document.getElementById('auth-password').value = 'incorrect';
  ctx.submit();
  await settle();
  assert.match(document.querySelector('[role="alert"]').textContent, /incorrectos/);
  assert.equal(ctx.account.allowed(), false);
  assert.equal(document.querySelector('fieldset').disabled, false);
});
