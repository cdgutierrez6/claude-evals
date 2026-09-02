// Pruebas de las funciones puras de scoring. Offline y deterministas: no
// requieren auth ni el LLM. Son los invariantes del núcleo.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateRubric,
  computeWeightedScore,
  aggregate,
  flagVariance,
  DEFAULT_VARIANCE_BAND,
} from './scoring.mjs';

const VALID_RUBRIC = {
  threshold: 7.0,
  criteria: [
    { id: 'a', peso: 0.5 },
    { id: 'b', peso: 0.5 },
  ],
};

test('validateRubric acepta un rubric cuyos pesos suman 1.0', () => {
  assert.doesNotThrow(() => validateRubric(VALID_RUBRIC));
});

test('validateRubric lanza si los pesos no suman 1.0', () => {
  const badWeights = { threshold: 7, criteria: [{ id: 'a', peso: 0.4 }, { id: 'b', peso: 0.4 }] };
  assert.throws(() => validateRubric(badWeights), /suman/);
});

test('validateRubric lanza si falta el threshold', () => {
  const noThreshold = { criteria: [{ id: 'a', peso: 1 }] };
  assert.throws(() => validateRubric(noThreshold), /threshold/);
});

test('validateRubric lanza ante ids duplicados', () => {
  const dup = { threshold: 7, criteria: [{ id: 'a', peso: 0.5 }, { id: 'a', peso: 0.5 }] };
  assert.throws(() => validateRubric(dup), /duplicado/);
});

test('computeWeightedScore pondera correctamente un vector conocido', () => {
  const perCriterion = [{ id: 'a', score: 10 }, { id: 'b', score: 0 }];
  assert.equal(computeWeightedScore(perCriterion, VALID_RUBRIC), 5);
});

test('computeWeightedScore usa los pesos del rubric, no el orden del arreglo', () => {
  const rubric = { threshold: 7, criteria: [{ id: 'x', peso: 0.3 }, { id: 'y', peso: 0.7 }] };
  const perCriterion = [{ id: 'y', score: 10 }, { id: 'x', score: 0 }];
  assert.equal(computeWeightedScore(perCriterion, rubric), 7);
});

test('computeWeightedScore lanza si falta un id del rubric', () => {
  const incomplete = [{ id: 'a', score: 8 }];
  assert.throws(() => computeWeightedScore(incomplete, VALID_RUBRIC), /no cubre/);
});

test('computeWeightedScore lanza si un score sale de [0,10]', () => {
  const outOfRange = [{ id: 'a', score: 11 }, { id: 'b', score: 5 }];
  assert.throws(() => computeWeightedScore(outOfRange, VALID_RUBRIC), /fuera de rango/);
});

test('aggregate calcula mean, min, max y range', () => {
  const stats = aggregate([6, 8, 10]);
  assert.equal(stats.mean, 8);
  assert.equal(stats.min, 6);
  assert.equal(stats.max, 10);
  assert.equal(stats.range, 4);
});

test('aggregate con una sola corrida no reporta dispersión', () => {
  const stats = aggregate([7.5]);
  assert.equal(stats.mean, 7.5);
  assert.equal(stats.stdev, 0);
  assert.equal(stats.range, 0);
});

test('aggregate lanza con arreglo vacío', () => {
  assert.throws(() => aggregate([]), /al menos un score/);
});

test('flagVariance marca solo cuando el rango supera la banda', () => {
  assert.equal(flagVariance(1.5, DEFAULT_VARIANCE_BAND), false);
  assert.equal(flagVariance(2.5, DEFAULT_VARIANCE_BAND), true);
});
