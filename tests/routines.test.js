import test from 'node:test';
import assert from 'node:assert/strict';
import { copyRoutineExercises, normalizeRoutines, routineName, ROUTINE_NAME_MAX } from '../src/routines.js';

test('copia ejercicios y series en orden sin compartir referencias ni marcas de realización', () => {
  const source = [
    { slug: 'bench-press', sets: [{ w: '42,5', r: '8', done: true }, { w: 50, r: 6, done: false }] },
    { slug: 'plank', sets: [{ r: '60', done: true }] },
  ];
  const copy = copyRoutineExercises(source);
  assert.deepEqual(copy, [
    { slug: 'bench-press', sets: [{ w: '42,5', r: '8' }, { w: 50, r: 6 }] },
    { slug: 'plank', sets: [{ w: '', r: '60' }] },
  ]);
  copy[0].sets[0].w = '100';
  copy.reverse();
  assert.equal(source[0].sets[0].w, '42,5');
  assert.equal(source[0].sets[0].done, true);
});

test('normaliza nombres y descarta rutinas vacías, malformadas o con IDs duplicados', () => {
  const valid = { id: 'r1', name: '  Torso  ', exercises: [{ slug: 'bench-press', sets: [{ w: 0, r: '', done: true }] }] };
  assert.equal(routineName(null), '');
  assert.equal(routineName(' '.repeat(5)), '');
  assert.equal(routineName('a'.repeat(100)).length, ROUTINE_NAME_MAX);
  for (const value of [null, {}, '', 42]) assert.deepEqual(normalizeRoutines(value), []);
  assert.deepEqual(normalizeRoutines([
    null, {}, { ...valid, id: 1 }, { ...valid, name: '  ' }, { ...valid, exercises: [] },
    valid, { ...valid, name: 'Duplicada' },
  ]), [{ id: 'r1', name: 'Torso', exercises: [{ slug: 'bench-press', sets: [{ w: 0, r: '' }] }] }]);
  assert.equal(valid.name, '  Torso  ');
});

test('descarta ejercicios inválidos y duplicados y conserva slugs desconocidos sin romper la carga', () => {
  assert.deepEqual(copyRoutineExercises(null), []);
  assert.deepEqual(copyRoutineExercises([
    null, {}, { slug: 'empty', sets: [] }, { slug: 42, sets: [{}] },
    { slug: 'bench-press', sets: [null, 1, [], { w: {}, r: Infinity }] },
    { slug: 'bench-press', sets: [{ w: 100, r: 1 }] },
    { slug: 'unknown', sets: [{ w: '', r: '' }] },
  ]), [
    { slug: 'bench-press', sets: [{ w: '', r: '' }] },
    { slug: 'unknown', sets: [{ w: '', r: '' }] },
  ]);
});
