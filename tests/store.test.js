import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, load, save, loadAccount, saveAccount, mergeLocal, hasProgress } from '../src/store.js';

const storage = () => {
  const entries = new Map();
  globalThis.localStorage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  };
  return entries;
};

test('preserva la clave local original y separa cuentas', () => {
  storage();
  const guest = { ...defaults(), history: [{ id: 'guest' }] };
  save(guest);
  saveAccount('alice', { state: { ...defaults(), history: [{ id: 'alice' }] } });
  saveAccount('bob', { state: defaults() });
  assert.deepEqual(load(), guest);
  assert.equal(loadAccount('alice').state.history[0].id, 'alice');
  assert.deepEqual(loadAccount('bob').state.history, []);
  assert.equal(loadAccount('unknown'), null);
});

test('tolera almacenamiento corrupto o bloqueado sin ocultar fallos de escritura', () => {
  const entries = storage();
  entries.set('gym-tracker:v1', '{bad');
  assert.deepEqual(load(), defaults());
  entries.set('gym-tracker:v1', 'null');
  assert.deepEqual(load(), defaults());
  globalThis.localStorage.setItem = () => { throw new Error('quota'); };
  assert.equal(save(defaults()), false);
  assert.equal(saveAccount('alice', {}), false);
});

test('importar conserva la nube, ordena y evita duplicados existentes', () => {
  const remote = { ...defaults(), workout: { id: 'cloud' }, history: [{ id: 'same', date: 1 }] };
  const local = { ...defaults(), workout: { id: 'local' }, history: [{ id: 'same', date: 3 }, { id: 'new', date: 2 }] };
  const merged = mergeLocal(remote, local);
  assert.equal(merged.workout.id, 'cloud');
  assert.deepEqual(merged.history.map((w) => w.id), ['new', 'same']);
  assert.deepEqual(mergeLocal(merged, local), merged);
  assert.equal(mergeLocal(defaults(), local).workout.id, 'local');
  assert.equal(hasProgress(defaults()), false);
  assert.equal(hasProgress(local), true);
  assert.equal(local.history.length, 2);
});
