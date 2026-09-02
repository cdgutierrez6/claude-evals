// Orquestador del eval (una responsabilidad: coordinar). No contiene lógica de
// scoring ni de invocación del juez: la delega a lib/scoring y judge.mjs.
//
// Flujo:
//   1. Parsear args (lib/cli) y cargar+validar el rubric (autoridad de pesos).
//   2. Resolver el ARTEFACTO según --target (fixture: concatena archivos;
//      live: shell al pipeline real, experimental).
//   3. Correr el juez N veces (judge.mjs) y recomputar la nota ponderada en código.
//   4. Agregar stats (media/rango/stdev) y decidir observed = pass/fail vs threshold.
//   5. En fixture: PASS si observed === expectation (self-test: ¿discrimina el juez?).
//      En live: PASS si observed === "pass" (gate real de calidad).
//   6. Escribir results/<nombre-windows-safe>.json y salir 0 (PASS) / 1 (FAIL).

import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { parseArgs, usage } from './lib/cli.mjs';
import {
  validateRubric,
  computeWeightedScore,
  aggregate,
  flagVariance,
  DEFAULT_VARIANCE_BAND,
} from './lib/scoring.mjs';
import { invokeJudge, runClaudeJson } from './judge.mjs';

const PROJECT_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const TEMPLATE_PATH = path.join(PROJECT_ROOT, 'runner', 'judge-prompt.template.md');

// Archivos de control del fixture: NO forman parte del artefacto que ve el juez.
const CONTROL_FILES = new Set(['expectation.json', 'judge-mock.json']);

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(usage());
    return 0;
  }

  const caseDir = path.join(PROJECT_ROOT, 'cases', options.case);
  const rubric = await loadRubric(caseDir);
  const task = await readTaskFile(caseDir);

  const { artifactText, expectation } = await resolveArtifact(options, caseDir, task);

  const promptTemplate = await readFile(TEMPLATE_PATH, 'utf8');
  const prompt = fillTemplate(promptTemplate, { task, rubric, artifact: artifactText });

  const mockPath = path.join(caseDir, 'fixtures', options.fixture, 'judge-mock.json');
  const runs = await runJudgeRepeatedly({ options, prompt, rubric, mockPath });

  const stats = aggregate(runs.map((run) => run.weighted_score));
  // Se decide con el MISMO valor redondeado que se reporta, para que un borde
  // como 6.999 no muestre "media 7.0" junto a un FAIL (reporte honesto y literal).
  const observed = round2(stats.mean) >= rubric.threshold ? 'pass' : 'fail';
  const varianceWarning = flagVariance(stats.range, rubric.variance_band ?? DEFAULT_VARIANCE_BAND);
  const { expected, result } = decideResult(options, observed, expectation);

  const report = buildReport({ options, rubric, runs, stats, expected, observed, result, varianceWarning });
  const outputPath = await writeReport(report, options);

  printSummary({ report, outputPath });
  return result === 'PASS' ? 0 : 1;
}

// --- Carga del caso ---

async function loadRubric(caseDir) {
  const rubricPath = path.join(caseDir, 'rubric.json');
  let raw;
  try {
    raw = await readFile(rubricPath, 'utf8');
  } catch (err) {
    throw new Error(`No se pudo leer rubric.json en ${caseDir}: ${err.message}`);
  }
  let rubric;
  try {
    rubric = JSON.parse(raw);
  } catch (err) {
    throw new Error(`rubric.json inválido: ${err.message}`);
  }
  return validateRubric(rubric);
}

async function readTaskFile(caseDir) {
  const taskPath = path.join(caseDir, 'task.md');
  try {
    return await readFile(taskPath, 'utf8');
  } catch (err) {
    throw new Error(`No se pudo leer task.md en ${caseDir}: ${err.message}`);
  }
}

// --- Resolución del artefacto a juzgar ---

async function resolveArtifact(options, caseDir, task) {
  if (options.target === 'fixture') {
    const fixtureDir = path.join(caseDir, 'fixtures', options.fixture);
    const artifactText = await concatenateFixture(fixtureDir);
    const expectation = await loadExpectation(fixtureDir);
    return { artifactText, expectation };
  }
  // target === 'live' (experimental, FUERA del gate de CI): no hay expectativa,
  // se usa observed directo como gate de calidad.
  const artifactText = await runPipelineLive(task, options.model);
  return { artifactText, expectation: null };
}

/** El "output" que ve el juez = todos los archivos del fixture salvo los de control. */
async function concatenateFixture(fixtureDir) {
  let entries;
  try {
    entries = await readdir(fixtureDir, { withFileTypes: true });
  } catch (err) {
    throw new Error(`No se pudo leer el fixture ${fixtureDir}: ${err.message}`);
  }

  const artifactFiles = entries
    .filter((entry) => entry.isFile() && !CONTROL_FILES.has(entry.name))
    .map((entry) => entry.name)
    .sort(); // orden estable => concatenación determinista

  if (artifactFiles.length === 0) {
    throw new Error(`El fixture ${fixtureDir} no contiene archivos de artefacto.`);
  }

  const sections = [];
  for (const name of artifactFiles) {
    const content = await readFile(path.join(fixtureDir, name), 'utf8');
    sections.push(`===== ARCHIVO: ${name} =====\n${content}`);
  }
  return sections.join('\n\n');
}

async function loadExpectation(fixtureDir) {
  const expectationPath = path.join(fixtureDir, 'expectation.json');
  let raw;
  try {
    raw = await readFile(expectationPath, 'utf8');
  } catch (err) {
    throw new Error(`No se pudo leer expectation.json en ${fixtureDir}: ${err.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`expectation.json inválido en ${fixtureDir}: ${err.message}`);
  }
  if (parsed.expect !== 'pass' && parsed.expect !== 'fail') {
    throw new Error(`expectation.expect debe ser 'pass' o 'fail' en ${expectationPath}.`);
  }
  return parsed;
}

/**
 * EXPERIMENTAL — fuera del gate de CI. Invoca el pipeline real vía `claude -p`
 * pasando la tarea por STDIN y captura el texto final como artefacto a juzgar.
 * Requiere auth (claude login o ANTHROPIC_API_KEY), es lento y con costo, y su
 * captura multi-archivo no está resuelta en el slice. Ver README, sección
 * "target live".
 */
async function runPipelineLive(task, model) {
  const envelope = await runClaudeJson(task, model);
  if (envelope.is_error !== false) {
    throw new Error(
      `El pipeline live (claude -p) reportó error. is_error=${envelope.is_error} ` +
      `api_error_status=${envelope.api_error_status ?? 'n/a'}`,
    );
  }
  return envelope.result;
}

// --- Corridas del juez + scoring ---

async function runJudgeRepeatedly({ options, prompt, rubric, mockPath }) {
  const runs = [];
  for (let index = 0; index < options.runs; index += 1) {
    const outcome = await invokeJudge({
      mode: options.judge,
      mockPath,
      prompt,
      model: options.model,
      rubric,
    });
    // La nota que gatea se RECOMPUTA en código desde per_criterion + pesos.
    const weightedScore = computeWeightedScore(outcome.response.per_criterion, rubric);
    runs.push({
      index,
      weighted_score: round2(weightedScore),
      judge_overall_score: outcome.response.score,
      per_criterion: outcome.response.per_criterion,
      cost_usd: outcome.costUsd,
      duration_ms: outcome.durationMs,
    });
  }
  return runs;
}

// --- Decisión y reporte ---

function decideResult(options, observed, expectation) {
  if (options.target === 'fixture') {
    // Self-test: el slice PASA si el juez discrimina como esperamos.
    const expected = expectation.expect;
    return { expected, result: observed === expected ? 'PASS' : 'FAIL' };
  }
  // target live: gate real — PASA si el artefacto alcanza el umbral.
  return { expected: 'pass', result: observed === 'pass' ? 'PASS' : 'FAIL' };
}

function buildReport({ options, rubric, runs, stats, expected, observed, result, varianceWarning }) {
  const now = new Date();
  return {
    run_id: windowsSafeTimestamp(now),
    case_id: rubric.case_id ?? options.case,
    target: options.target,
    fixture: options.fixture,
    judge_mode: options.judge,
    judge_model: options.model,
    threshold: rubric.threshold,
    runs,
    aggregate: {
      mean: round2(stats.mean),
      min: round2(stats.min),
      max: round2(stats.max),
      stdev: round2(stats.stdev),
      range: round2(stats.range),
    },
    expected,
    observed,
    result,
    variance_warning: varianceWarning,
    timestamp: now.toISOString(),
  };
}

async function writeReport(report, options) {
  const resultsDir = path.join(PROJECT_ROOT, 'results');
  await mkdir(resultsDir, { recursive: true });
  const fileName = `${report.run_id}__${options.case}__${options.target}__${options.fixture}.json`;
  const outputPath = path.join(resultsDir, fileName);
  try {
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  } catch (err) {
    throw new Error(`No se pudo escribir el resultado en ${outputPath}: ${err.message}`);
  }
  return outputPath;
}

function printSummary({ report, outputPath }) {
  const varianceNote = report.variance_warning
    ? ` (VARIANZA ALTA: rango ${report.aggregate.range} > banda)`
    : '';
  console.log('');
  console.log(`[eval] caso=${report.case_id} target=${report.target} fixture=${report.fixture} juez=${report.judge_mode}`);
  console.log(`[eval] nota media=${report.aggregate.mean}/10 (umbral ${report.threshold}) rango=${report.aggregate.range}${varianceNote}`);
  console.log(`[eval] observado=${report.observed} esperado=${report.expected} -> ${report.result}`);
  console.log(`[eval] resultado guardado en: ${outputPath}`);
}

// --- Helpers ---

function fillTemplate(template, { task, rubric, artifact }) {
  return template
    .replaceAll('{{TASK}}', task)
    .replaceAll('{{RUBRIC}}', JSON.stringify(rubric, null, 2))
    .replaceAll('{{ARTIFACT}}', artifact);
}

/**
 * ISO 8601 lleva ':' (ilegal en nombres de archivo Windows) y '.' en los
 * milisegundos. Se reemplazan ambos por '-' CONSERVANDO los milisegundos, para
 * que dos corridas de la misma config dentro del mismo segundo no colisionen y
 * la segunda sobrescriba a la primera en results/ (que es el histórico).
 * Ej: 2026-09-01T14:30:05.123Z -> 2026-09-01T14-30-05-123Z
 */
function windowsSafeTimestamp(date) {
  return date.toISOString().replace(/[:.]/g, '-');
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

main()
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((err) => {
    console.error(`\n[eval] ERROR: ${err.message}`);
    process.exitCode = 1;
  });
