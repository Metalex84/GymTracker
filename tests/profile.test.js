import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { defaults, normalize, save, load, mergeLocal } from '../src/store.js';
import { normalizeProfile, validBirthDate, preparePhoto, MAX_PHOTO_BYTES } from '../src/profile.js';
import { bindProfileUI, profileView } from '../src/profile-ui.js';

const photo = 'data:image/jpeg;base64,/9j/AAAA';
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(t, { processPhoto = async () => photo, persistResult = true } = {}) {
  const dom = new JSDOM('<body></body>', { url: 'https://gym.example/' });
  globalThis.document = dom.window.document;
  globalThis.FormData = dom.window.FormData;
  globalThis.localStorage = dom.window.localStorage;
  t.after(() => dom.window.close());
  let state = defaults();
  let editable = true;
  let saves = 0;
  const render = () => { document.body.innerHTML = profileView(state, true); };
  bindProfileUI({
    getState: () => state,
    canEdit: () => editable,
    persist: () => { saves++; return persistResult && save(state); },
  }, { processPhoto });
  render();
  return {
    dom, render, get state() { return state; }, get saves() { return saves; },
    lock: () => { editable = false; },
    switchAccount: () => { state = defaults(); render(); },
    submit: () => document.getElementById('profile-form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })),
    upload: () => {
      const input = document.getElementById('profile-photo');
      Object.defineProperty(input, 'files', { configurable: true, value: [new dom.window.File(['image'], 'photo.png', { type: 'image/png' })] });
      input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    },
  };
}

test('migra estados antiguos y normaliza preferencias y perfiles inválidos', () => {
  assert.deepEqual(normalize({ settings: { rest: 120 } }).profile, { name: '', birthDate: '', photo: '' });
  assert.equal(normalize({ settings: { rest: 120 } }).settings.exerciseView, 'grid');
  assert.equal(normalize({ settings: { exerciseView: 'list' } }).settings.exerciseView, 'list');
  assert.equal(normalize({ settings: { exerciseView: 'invalid' } }).settings.exerciseView, 'grid');
  assert.deepEqual(normalizeProfile({ name: 123, birthDate: {}, photo: 'javascript:alert(1)' }), defaults().profile);
  assert.equal(normalizeProfile({ name: ' Ana ', photo }).name, 'Ana');
  assert.equal(normalizeProfile({ photo }).photo, photo);
  assert.equal(normalizeProfile({ photo: 'data:image/svg+xml;base64,AAAA' }).photo, '');
  assert.equal(normalizeProfile({ photo: `data:image/jpeg;base64,${'A'.repeat(100000)}` }).photo, '');
  assert.equal(normalizeProfile({ name: 'a'.repeat(100) }).name.length, 80);
});

test('reduce la foto a JPEG cuadrado y libera la URL temporal', async (t) => {
  setup(t);
  const previousImage = globalThis.Image;
  t.after(() => { globalThis.Image = previousImage; });
  globalThis.Image = class {
    naturalWidth = 800;
    naturalHeight = 600;
    set src(value) { this.onload(); }
  };
  const revoke = t.mock.method(URL, 'revokeObjectURL', () => {});
  t.mock.method(URL, 'createObjectURL', () => 'blob:test');
  let drawArgs;
  const canvas = {
    getContext: () => ({
      fillRect: () => {},
      drawImage: (...args) => { drawArgs = args; },
    }),
    toDataURL: (type, quality) => {
      assert.equal(type, 'image/jpeg');
      assert.equal(quality, 0.8);
      return photo;
    },
  };
  t.mock.method(document, 'createElement', () => canvas);
  assert.equal(await preparePhoto({ type: 'image/png', size: 100 }), photo);
  assert.equal(canvas.width, 256);
  assert.equal(canvas.height, 256);
  assert.deepEqual(drawArgs.slice(1), [100, 0, 600, 600, 0, 0, 256, 256]);
  assert.equal(revoke.mock.callCount(), 1);
  assert.equal(revoke.mock.calls[0].arguments[0], 'blob:test');
});

test('una imagen dañada muestra error y libera la URL temporal', async (t) => {
  const previousImage = globalThis.Image;
  t.after(() => { globalThis.Image = previousImage; });
  globalThis.Image = class { set src(value) { this.onerror(); } };
  const revoke = t.mock.method(URL, 'revokeObjectURL', () => {});
  t.mock.method(URL, 'createObjectURL', () => 'blob:broken');
  await assert.rejects(preparePhoto({ type: 'image/jpeg', size: 100 }), /No se pudo abrir/);
  assert.equal(revoke.mock.callCount(), 1);
});

test('valida fechas reales, bisiestos y límites', () => {
  for (const value of ['', '2000-02-29', '1995-06-15']) assert.equal(validBirthDate(value), true);
  for (const value of ['2001-02-29', '2020-02-30', '2999-01-01', '1899-12-31', 'not-a-date', '2000-13-01']) {
    assert.equal(validBirthDate(value), false, value);
  }
});

test('editar perfil y vista guarda y recupera los datos sin cambiar el entreno', (t) => {
  const ctx = setup(t);
  ctx.state.workout = { id: 'active' };
  document.getElementById('profile-name').value = ' Ana ';
  document.getElementById('profile-birth-date').value = '1995-06-15';
  document.querySelector('[value="list"]').checked = true;
  ctx.submit();
  assert.equal(ctx.saves, 1);
  assert.deepEqual(load().profile, { name: 'Ana', birthDate: '1995-06-15', photo: '' });
  assert.equal(load().settings.exerciseView, 'list');
  assert.equal(load().workout.id, 'active');
  ctx.render();
  assert.equal(document.getElementById('profile-name').value, 'Ana');
  assert.equal(document.querySelector('[value="list"]').checked, true);
  document.getElementById('profile-birth-date').value = '2999-01-01';
  ctx.submit();
  assert.equal(ctx.saves, 1);
  ctx.lock();
  ctx.submit();
  assert.equal(ctx.saves, 1);
});

test('foto tiene vista previa, solo se guarda al confirmar y se puede quitar', async (t) => {
  const ctx = setup(t);
  document.getElementById('profile-name').value = 'Borrador';
  ctx.upload();
  assert.equal(document.querySelector('[type="submit"]').disabled, true);
  ctx.submit();
  assert.equal(ctx.saves, 0);
  await settle();
  assert.equal(ctx.state.profile.photo, '');
  assert.equal(document.querySelector('#profile-preview img').src, photo);
  assert.equal(document.getElementById('profile-name').value, 'Borrador');
  ctx.submit();
  assert.equal(load().profile.photo, photo);
  document.querySelector('[data-profile-remove]').click();
  assert.equal(ctx.state.profile.photo, photo);
  assert.equal(document.querySelector('#profile-preview img'), null);
  ctx.submit();
  assert.equal(load().profile.photo, '');
});

test('un error de foto conserva la anterior y permite reintentar', async (t) => {
  const ctx = setup(t, { processPhoto: async () => { throw new Error('Imagen no válida'); } });
  ctx.state.profile.photo = photo;
  ctx.render();
  ctx.upload();
  await settle();
  assert.match(document.querySelector('[role="alert"]').textContent, /Imagen no válida/);
  assert.equal(document.querySelector('#profile-preview img').src, photo);
  assert.equal(document.querySelector('[type="submit"]').disabled, false);
  assert.equal(ctx.state.profile.photo, photo);
});

test('descarta el resultado de una foto si cambia la cuenta durante el proceso', async (t) => {
  let resolve;
  const ctx = setup(t, { processPhoto: () => new Promise((done) => { resolve = done; }) });
  ctx.upload();
  ctx.switchAccount();
  resolve(photo);
  await settle();
  assert.equal(ctx.state.profile.photo, '');
  assert.equal(document.querySelector('#profile-preview img'), null);
  assert.equal(ctx.saves, 0);
});

test('escapa el nombre y avisa si falla la persistencia', (t) => {
  const ctx = setup(t, { persistResult: false });
  ctx.state.profile.name = '"><img src=x onerror=alert(1)>';
  ctx.render();
  assert.equal(document.querySelector('#profile-name').value, ctx.state.profile.name);
  assert.equal(document.querySelector('img'), null);
  ctx.submit();
  assert.match(document.querySelector('[role="alert"]').textContent, /No se pudieron guardar/);
});

test('importar entrenos mantiene el perfil y las preferencias remotas', () => {
  const remote = { ...defaults(), profile: { name: 'Remoto', birthDate: '2000-01-01', photo }, settings: { rest: 120, exerciseView: 'list' } };
  const local = { ...defaults(), profile: { name: 'Local' }, history: [{ id: 'local', date: 1 }] };
  const merged = mergeLocal(remote, local);
  assert.deepEqual(merged.profile, remote.profile);
  assert.deepEqual(merged.settings, remote.settings);
  assert.equal(merged.history.length, 1);
});

test('rechaza formatos y tamaños de foto antes de decodificar', async () => {
  await assert.rejects(preparePhoto({ type: 'image/svg+xml', size: 100 }), /JPG, PNG o WebP/);
  await assert.rejects(preparePhoto({ type: 'image/png', size: MAX_PHOTO_BYTES + 1 }), /5 MB/);
  await assert.rejects(preparePhoto({ type: 'image/jpeg', size: 0 }), /vacía/);
});
