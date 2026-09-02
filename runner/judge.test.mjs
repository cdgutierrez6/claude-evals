// Tests del juez: la invariante frágil de este harness es la FORMA del veredicto
// del juez. validateJudgeResponse es la función cuyo trabajo ES atrapar veredictos
// malformados; si ella falla en silencio, todo el eval miente. Por eso se prueba
// en vez de comentarse (REGLA #9). También se cubren parseEnvelope y extractJson.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { validateJudgeResponse, extractJson, parseEnvelope } from './judge.mjs';

// Rubric mínimo con los mismos ids que case-001, para que los tests sean realistas.
const RUBRIC = {
  case_id: 'test-case',
  threshold: 7.0,
  criteria: [
    { id: 'correctness', peso: 0.4 },
    { id: 'error_handling', peso: 0.3 },
    { id: 'tests_present', peso: 0.3 },
  ],
};

function validResponse() {
  return {
    score: 8,
    per_criterion: [
      { id: 'correctness', score: 8, reason: 'bien' },
      { id: 'error_handling', score: 7, reason: 'ok' },
      { id: 'tests_present', score: 9, reason: 'cubre paths' },
    ],
    reasons: ['resumen'],
  };
}

test('validateJudgeResponse acepta un veredicto bien formado', () => {
  assert.doesNotThrow(() => validateJudgeResponse(validResponse(), RUBRIC));
});

test('validateJudgeResponse rechaza score global fuera de [0,10]', () => {
  const r = validResponse();
  r.score = 11;
  assert.throws(() => validateJudgeResponse(r, RUBRIC), /rango \[0,10\]/);
});

test('validateJudgeResponse rechaza per_criterion que no es arreglo', () => {
  const r = validResponse();
  r.per_criterion = { correctness: 8 };
  assert.throws(() => validateJudgeResponse(r, RUBRIC), /per_criterion debe ser un arreglo/);
});

test('validateJudgeResponse rechaza un id faltante del rubric', () => {
  const r = validResponse();
  r.per_criterion = r.per_criterion.filter((c) => c.id !== 'tests_present');
  assert.throws(() => validateJudgeResponse(r, RUBRIC), /Faltan: tests_present/);
});

test('validateJudgeResponse rechaza un id DUPLICADO (el bug que atrapa el harness)', () => {
  const r = validResponse();
  // Dos "correctness": sin el guard, computeWeightedScore usaría el último (0).
  r.per_criterion.push({ id: 'correctness', score: 0, reason: 'contradictorio' });
  assert.throws(() => validateJudgeResponse(r, RUBRIC), /id duplicado: correctness/);
});

test('validateJudgeResponse rechaza un id AJENO al rubric', () => {
  const r = validResponse();
  r.per_criterion.push({ id: 'inventado', score: 5, reason: 'no existe' });
  assert.throws(() => validateJudgeResponse(r, RUBRIC), /ajeno al rubric: inventado/);
});

test('validateJudgeResponse rechaza un score de criterio fuera de rango', () => {
  const r = validResponse();
  r.per_criterion[0].score = -1;
  assert.throws(() => validateJudgeResponse(r, RUBRIC), /score del criterio correctness/);
});

test('validateJudgeResponse rechaza un reason vacío', () => {
  const r = validResponse();
  r.per_criterion[1].reason = '   ';
  assert.throws(() => validateJudgeResponse(r, RUBRIC), /reason no vacío/);
});

test('validateJudgeResponse rechaza reasons que no es arreglo', () => {
  const r = validResponse();
  r.reasons = 'un solo string';
  assert.throws(() => validateJudgeResponse(r, RUBRIC), /reasons debe ser un arreglo/);
});

test('extractJson parsea JSON crudo', () => {
  const parsed = extractJson('{"score": 5, "ok": true}');
  assert.equal(parsed.score, 5);
});

test('extractJson quita fences ```json', () => {
  const parsed = extractJson('```json\n{"score": 6}\n```');
  assert.equal(parsed.score, 6);
});

test('extractJson lanza con texto vacío', () => {
  assert.throws(() => extractJson('   '), /resultado vacío/);
});

test('extractJson lanza con JSON inválido', () => {
  assert.throws(() => extractJson('{no es json'), /No se pudo parsear el JSON del juez/);
});

test('parseEnvelope devuelve el envelope cuando result es string', () => {
  const env = parseEnvelope(JSON.stringify({ is_error: false, result: '{"score":8}' }));
  assert.equal(env.result, '{"score":8}');
});

test('parseEnvelope lanza con stdout vacío', () => {
  assert.throws(() => parseEnvelope('   '), /no devolvió salida/);
});

test('parseEnvelope lanza si result no es string', () => {
  assert.throws(() => parseEnvelope(JSON.stringify({ is_error: false, result: 42 })), /campo result string/);
});
