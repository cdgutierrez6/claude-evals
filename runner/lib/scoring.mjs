// Funciones PURAS de scoring (sin I/O, sin red): son los invariantes
// deterministas del slice y se pueden testear sin auth ni el LLM.
//
// AUTORIDAD DE PESOS: la nota que gatea la RECOMPUTA este código desde
// per_criterion + los pesos del rubric. El score global que devuelve el juez es
// solo advisory. El invariante (ponderación + suma de pesos) vive en código,
// no en el prompt.

const WEIGHT_SUM_EPSILON = 1e-9;

/** Banda de rango (max-min) por encima de la cual se emite variance_warning. */
export const DEFAULT_VARIANCE_BAND = 2.0;

/**
 * Valida el contrato del rubric. Lanza (rojo) si los pesos no suman 1.0
 * (±epsilon) o si falta el threshold. Devuelve el rubric para encadenar.
 */
export function validateRubric(rubric) {
  if (!rubric || typeof rubric !== 'object') {
    throw new Error('rubric inválido: se esperaba un objeto.');
  }
  if (typeof rubric.threshold !== 'number' || Number.isNaN(rubric.threshold)) {
    throw new Error('rubric.threshold ausente o no numérico.');
  }
  if (!Array.isArray(rubric.criteria) || rubric.criteria.length === 0) {
    throw new Error('rubric.criteria ausente o vacío.');
  }

  const seenIds = new Set();
  let weightSum = 0;
  for (const criterion of rubric.criteria) {
    if (!criterion || typeof criterion.id !== 'string' || criterion.id.length === 0) {
      throw new Error('cada criterio del rubric requiere un id string no vacío.');
    }
    if (seenIds.has(criterion.id)) {
      throw new Error(`id de criterio duplicado en el rubric: ${criterion.id}`);
    }
    seenIds.add(criterion.id);
    if (typeof criterion.peso !== 'number' || criterion.peso < 0) {
      throw new Error(`peso inválido para el criterio ${criterion.id}.`);
    }
    weightSum += criterion.peso;
  }

  if (Math.abs(weightSum - 1) > WEIGHT_SUM_EPSILON) {
    throw new Error(`los pesos del rubric deben sumar 1.0; suman ${weightSum}.`);
  }
  return rubric;
}

/**
 * Recomputa la nota ponderada 0-10 desde los scores por criterio y los pesos
 * del rubric. Lanza (rojo) si per_criterion no cubre algún id del rubric o si
 * un score sale de [0,10] — invariante frágil validado en código, no comentado.
 */
export function computeWeightedScore(perCriterion, rubric) {
  if (!Array.isArray(perCriterion)) {
    throw new Error('computeWeightedScore: per_criterion debe ser un arreglo.');
  }

  const scoreById = new Map();
  for (const entry of perCriterion) {
    if (!entry || typeof entry.id !== 'string') {
      throw new Error('cada entrada de per_criterion requiere un id string.');
    }
    scoreById.set(entry.id, entry.score);
  }

  let weighted = 0;
  for (const criterion of rubric.criteria) {
    if (!scoreById.has(criterion.id)) {
      throw new Error(`per_criterion no cubre el criterio del rubric: ${criterion.id}`);
    }
    const criterionScore = scoreById.get(criterion.id);
    if (typeof criterionScore !== 'number' || Number.isNaN(criterionScore) || criterionScore < 0 || criterionScore > 10) {
      throw new Error(`score fuera de rango [0,10] para ${criterion.id}: ${criterionScore}`);
    }
    weighted += criterionScore * criterion.peso;
  }
  return weighted;
}

/**
 * Agrega los scores de N corridas. Reporta la dispersión para no esconder alta
 * varianza detrás de la media.
 */
export function aggregate(scores) {
  if (!Array.isArray(scores) || scores.length === 0) {
    throw new Error('aggregate: se requiere al menos un score.');
  }

  const count = scores.length;
  const mean = scores.reduce((sum, score) => sum + score, 0) / count;
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  const range = max - min;

  // Desviación estándar MUESTRAL (n-1): estima la variabilidad del juez a partir
  // de la muestra de corridas. Con una sola corrida no hay dispersión que estimar.
  const stdev = count > 1
    ? Math.sqrt(scores.reduce((sum, score) => sum + (score - mean) ** 2, 0) / (count - 1))
    : 0;

  return { mean, min, max, stdev, range };
}

/** True si el rango (max-min) supera la banda: señal informativa de varianza alta. */
export function flagVariance(range, band = DEFAULT_VARIANCE_BAND) {
  return range > band;
}
