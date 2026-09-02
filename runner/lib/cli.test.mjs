// Pruebas del parser de argumentos. Puro y determinista.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from './cli.mjs';

test('aplica los defaults cuando no hay argumentos', () => {
  const options = parseArgs([]);
  assert.equal(options.case, 'case-001-crud-endpoint');
  assert.equal(options.target, 'fixture');
  assert.equal(options.fixture, 'known-good');
  assert.equal(options.judge, 'mock'); // default seguro/offline; live es explícito
  assert.equal(options.model, 'opus');
  assert.equal(options.runs, 3);
  assert.equal(options.help, false);
});

test('parsea la forma "--key value"', () => {
  const options = parseArgs(['--judge', 'mock', '--fixture', 'known-bad']);
  assert.equal(options.judge, 'mock');
  assert.equal(options.fixture, 'known-bad');
});

test('parsea la forma "--key=value"', () => {
  const options = parseArgs(['--judge=mock', '--runs=5']);
  assert.equal(options.judge, 'mock');
  assert.equal(options.runs, 5);
});

test('rechaza un choice inválido en --target', () => {
  assert.throws(() => parseArgs(['--target', 'nube']), /inválido para --target/);
});

test('rechaza un choice inválido en --judge', () => {
  assert.throws(() => parseArgs(['--judge', 'humano']), /inválido para --judge/);
});

test('rechaza --runs no entero o menor que 1', () => {
  assert.throws(() => parseArgs(['--runs', '0']), /entero >= 1/);
  assert.throws(() => parseArgs(['--runs', 'x']), /entero >= 1/);
});

test('rechaza una opción desconocida', () => {
  assert.throws(() => parseArgs(['--turbo']), /Opción desconocida/);
});

test('-h y --help activan la ayuda', () => {
  assert.equal(parseArgs(['-h']).help, true);
  assert.equal(parseArgs(['--help']).help, true);
});

test('rechaza --model con metacaracteres de shell (anti-inyección)', () => {
  assert.throws(() => parseArgs(['--model', 'opus & calc']), /--model inválido/);
  assert.doesNotThrow(() => parseArgs(['--model', 'claude-opus-4-8']));
});

test('rechaza la combinación --target live --judge mock', () => {
  assert.throws(() => parseArgs(['--target', 'live', '--judge', 'mock']), /Combinación inválida/);
});

test('rechaza que un valor consuma otra bandera (--fixture --judge)', () => {
  assert.throws(() => parseArgs(['--fixture', '--judge', 'mock']), /recibió otra bandera/);
});
