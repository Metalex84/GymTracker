import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudStore, ConflictError, supabaseRepository } from '../src/cloud-store.js';
import { defaults } from '../src/store.js';

const state = (id) => ({ ...defaults(), history: [{ id }] });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

function setup(repository, cache = new Map()) {
  let latest;
  const store = createCloudStore(repository, (next) => { latest = next; }, {
    readCache: (id) => structuredClone(cache.get(id)),
    writeCache: (id, value) => { cache.set(id, structuredClone(value)); return true; },
    delay: 60_000,
  });
  return { store, cache, latest: () => latest };
}

test('carga remota sin subir automáticamente datos de invitado', async () => {
  const ctx = setup({ read: async () => ({ state: state('cloud'), revision: 3 }), write: () => assert.fail() });
  await ctx.store.connect('a');
  assert.equal(ctx.latest().state.history[0].id, 'cloud');
  assert.equal(ctx.latest().status, 'saved');
  assert.equal(ctx.cache.get('a').revision, 3);
  ctx.store.disconnect();
});

test('serializa escrituras, conserva cambios hechos durante una petición y usa revisiones nuevas', async () => {
  const first = deferred();
  const calls = [];
  const ctx = setup({
    read: async () => null,
    write: async (id, data, revision) => {
      calls.push({ id, data, revision });
      return calls.length === 1 ? first.promise : 2;
    },
  });
  await ctx.store.connect('a');
  ctx.store.save(state('first'));
  const flush = ctx.store.flush();
  ctx.store.save(state('second'));
  await ctx.store.flush();
  assert.equal(calls.length, 1);
  first.resolve(1);
  await flush;
  assert.equal(calls.length, 2);
  assert.equal(calls[1].revision, 1);
  assert.equal(calls[1].data.history[0].id, 'second');
  assert.equal(ctx.latest().pending, false);
  ctx.store.disconnect();
});

test('error de red conserva pendientes y permite reintentar', async () => {
  let offline = true;
  const ctx = setup({
    read: async () => null,
    write: async () => { if (offline) throw new Error('network'); return 1; },
  });
  await ctx.store.connect('a');
  ctx.store.save(state('offline'));
  await ctx.store.flush();
  assert.equal(ctx.latest().status, 'error');
  assert.equal(ctx.cache.get('a').pending, true);
  offline = false;
  await ctx.store.flush();
  assert.equal(ctx.latest().status, 'saved');
  assert.equal(ctx.cache.get('a').pending, false);
  ctx.store.disconnect();
});

test('reabre pendientes solo si la revisión remota sigue siendo la misma', async () => {
  const cache = new Map([['a', { state: state('pending'), revision: 1, pending: true }]]);
  let writes = 0;
  const ctx = setup({
    read: async () => ({ state: state('remote'), revision: 2 }),
    write: async () => { writes += 1; },
  }, cache);
  await ctx.store.connect('a');
  assert.equal(ctx.latest().status, 'conflict');
  assert.equal(ctx.store.save(state('no')), false);
  await ctx.store.flush();
  assert.equal(writes, 0);
  assert.equal(cache.get('a').state.history[0].id, 'pending');
  await ctx.store.connect('a', { discardPending: true });
  assert.equal(ctx.latest().state.history[0].id, 'remote');
  assert.equal(cache.get('a').pending, false);
  ctx.store.disconnect();
});

test('restaura y envía pendientes tras recargar con la misma revisión', async () => {
  const cache = new Map([['a', { state: state('pending'), revision: 1, pending: true }]]);
  const ctx = setup({
    read: async () => ({ state: state('old'), revision: 1 }),
    write: async (id, data, revision) => {
      assert.equal(id, 'a');
      assert.equal(data.history[0].id, 'pending');
      assert.equal(revision, 1);
      return 2;
    },
  }, cache);
  await ctx.store.connect('a');
  assert.equal(ctx.latest().status, 'saved');
  assert.equal(cache.get('a').revision, 2);
  ctx.store.disconnect();
});

test('ignora cargas antiguas tras cambiar de cuenta', async () => {
  const old = deferred();
  const ctx = setup({ read: (id) => id === 'a' ? old.promise : Promise.resolve(null) });
  const first = ctx.store.connect('a');
  await ctx.store.connect('b');
  old.resolve({ state: state('private-a'), revision: 7 });
  await first;
  assert.deepEqual(ctx.latest().state.history, []);
  assert.equal(ctx.cache.has('a'), false);
  ctx.store.disconnect();
});

test('una escritura en vuelo no contamina la cuenta siguiente ni pierde pendientes', async () => {
  const flight = deferred();
  const calls = [];
  const ctx = setup({
    read: async () => null,
    write: async (id) => { calls.push(id); return flight.promise; },
  });
  await ctx.store.connect('a');
  ctx.store.save(state('first'));
  const flushing = ctx.store.flush();
  ctx.store.save(state('latest'));
  ctx.store.disconnect();
  await ctx.store.connect('b');
  flight.resolve(1);
  await flushing;
  assert.deepEqual(calls, ['a']);
  assert.deepEqual(ctx.latest().state.history, []);
  assert.equal(ctx.cache.get('a').pending, true);
  assert.equal(ctx.cache.get('a').state.history[0].id, 'latest');
  ctx.store.disconnect();
});

test('no permite editar ni subir si falla la carga inicial', async () => {
  const ctx = setup({ read: async () => { throw new Error('RLS/schema/network'); }, write: () => assert.fail() });
  await ctx.store.connect('a');
  assert.equal(ctx.latest().ready, false);
  assert.equal(ctx.latest().status, 'error');
  assert.equal(ctx.store.save(state('blocked')), false);
  ctx.store.disconnect();
});

test('conflicto en escritura conserva caché y no sigue subiendo', async () => {
  const ctx = setup({
    read: async () => ({ state: defaults(), revision: 1 }),
    write: async () => { throw new ConflictError(); },
  });
  await ctx.store.connect('a');
  ctx.store.save(state('local'));
  await ctx.store.flush();
  assert.equal(ctx.latest().status, 'conflict');
  assert.equal(ctx.cache.get('a').pending, true);
  ctx.store.disconnect();
});

test('repositorio filtra por usuario/revisión y trata colisiones como conflictos', async () => {
  const calls = [];
  let response = { data: { revision: 2 }, error: null };
  const query = Object.fromEntries(['insert', 'update', 'eq', 'select'].map((method) => [
    method, (...args) => { calls.push([method, ...args]); return query; },
  ]));
  query.maybeSingle = async () => response;
  const repo = supabaseRepository({ from: (name) => { assert.equal(name, 'user_progress'); return query; } });
  assert.equal(await repo.write('a', defaults(), 1), 2);
  assert.deepEqual(calls.slice(1, 3), [['eq', 'user_id', 'a'], ['eq', 'revision', 1]]);
  response = { data: null, error: null };
  await assert.rejects(repo.write('a', defaults(), 1), ConflictError);
  response = { data: null, error: { code: '23505' } };
  await assert.rejects(repo.write('a', defaults(), null), ConflictError);
});

test('sincroniza rutinas completas, conserva copias y las aísla entre cuentas', async () => {
  const routine = { id: 'r1', name: 'Torso', exercises: [{ slug: 'bench-press', sets: [{ w: '40', r: '8' }] }] };
  const writes = [];
  const ctx = setup({
    read: async (id) => id === 'a' ? { state: { ...defaults(), routines: [routine] }, revision: 1 } : null,
    write: async (id, data) => { writes.push({ id, data }); return 2; },
  });
  await ctx.store.connect('a');
  assert.deepEqual(ctx.latest().state.routines, [routine]);
  const updated = ctx.latest().state;
  updated.routines[0].name = 'Torso favorito';
  ctx.store.save(updated);
  updated.routines[0].exercises[0].sets[0].w = '999';
  await ctx.store.flush();
  assert.equal(writes[0].data.routines[0].name, 'Torso favorito');
  assert.equal(writes[0].data.routines[0].exercises[0].sets[0].w, '40');
  assert.equal(ctx.cache.get('a').state.routines[0].name, 'Torso favorito');
  await ctx.store.connect('b');
  assert.deepEqual(ctx.latest().state.routines, []);
  assert.equal(routine.name, 'Torso');
  ctx.store.disconnect();
});
