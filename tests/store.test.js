import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, normalize, load, save, loadAccount, saveAccount, mergeLocal, hasProgress } from '../src/store.js';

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

test('rutinas persisten en modo local, se aíslan por cuenta y son compatibles con estados antiguos', () => {
  storage();
  const routine = { id: 'r1', name: 'Torso', exercises: [{ slug: 'bench-press', sets: [{ w: '40', r: '8' }] }] };
  const state = { ...defaults(), routines: [routine] };
  assert.deepEqual(normalize({ history: [] }).routines, []);
  assert.deepEqual(normalize({ routines: {} }).routines, []);
  save(state);
  saveAccount('a', { state });
  saveAccount('b', { state: defaults() });
  assert.deepEqual(load().routines, [routine]);
  assert.deepEqual(loadAccount('a').state.routines, [routine]);
  assert.deepEqual(loadAccount('b').state.routines, []);
  assert.equal(hasProgress(state), true);
});

test('importa solo nuevas rutinas, conserva la versión remota y no modifica los originales', () => {
  const routine = (id, name) => ({ id, name, exercises: [{ slug: 'bench-press', sets: [{ w: '', r: '8' }] }] });
  const remote = { ...defaults(), routines: [routine('same', 'Nube')] };
  const local = { ...defaults(), routines: [routine('same', 'Local'), routine('new', 'Piernas')] };
  const merged = mergeLocal(remote, local);
  assert.deepEqual(merged.routines.map((r) => r.name), ['Nube', 'Piernas']);
  assert.deepEqual(mergeLocal(merged, local), merged);
  merged.routines[1].exercises[0].sets[0].r = '99';
  assert.equal(local.routines[1].exercises[0].sets[0].r, '8');
  assert.equal(remote.routines.length, 1);
  assert.deepEqual(mergeLocal({ history: [] }, { history: [] }).routines, []);
});
