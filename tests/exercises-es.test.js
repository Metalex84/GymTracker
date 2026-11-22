import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { exerciseNamesEs, exerciseAliasesEs } from '../src/exercises-es.js';

const require = createRequire(import.meta.url);
const manifest = require('@bryllim/workout-guide/manifest.json');

test('Todos los ejercicios del catálogo tienen nombre español y no hay slugs sobrantes', () => {
  assert.deepEqual(Object.keys(exerciseNamesEs).sort(), manifest.map((e) => e.slug).sort());
  for (const { slug } of manifest) {
    assert.equal(typeof exerciseNamesEs[slug], 'string', slug);
    assert.ok(exerciseNamesEs[slug].trim(), slug);
  }
});

test('Los sinónimos españoles pertenecen a ejercicios existentes y no están vacíos', () => {
  for (const [slug, aliases] of Object.entries(exerciseAliasesEs)) {
    assert.ok(Object.hasOwn(exerciseNamesEs, slug), slug);
    assert.ok(Array.isArray(aliases) && aliases.length > 0, slug);
    for (const alias of aliases) {
      assert.equal(typeof alias, 'string', slug);
      assert.ok(alias.trim(), slug);
    }
  }
});
