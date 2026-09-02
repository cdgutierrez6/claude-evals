// Juez (una responsabilidad: obtener y VALIDAR el veredicto).
//
// Dos modos ortogonales al target:
//   - mock: lee una respuesta enlatada del fixture. Offline, determinista, sin auth.
//   - live: invoca `claude -p` real. Estocástico, con costo, requiere auth.
//
// Invariante frágil = la FORMA del JSON del juez. Se valida en CÓDIGO y se lanza
// (rojo) si no cumple, en vez de confiar/comentar.

import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';

const JUDGE_CLI = 'claude';
const DEFAULT_TIMEOUT_MS = 180_000;

/**
 * Punto de entrada: obtiene un veredicto normalizado y validado.
 * @returns {Promise<{ response: object, costUsd: number|null, durationMs: number|null, source: string }>}
 */
export async function invokeJudge(config) {
  const { mode } = config;
  if (mode === 'mock') return invokeMockJudge(config);
  if (mode === 'live') return invokeLiveJudge(config);
  throw new Error(`Modo de juez desconocido: ${mode}`);
}

async function invokeMockJudge({ mockPath, rubric }) {
  let raw;
  try {
    raw = await readFile(mockPath, 'utf8');
  } catch (err) {
    throw new Error(`No se pudo leer la respuesta enlatada del juez en ${mockPath}: ${err.message}`);
  }

  let response;
  try {
    response = JSON.parse(raw);
  } catch (err) {
    throw new Error(`judge-mock.json inválido en ${mockPath}: ${err.message}`);
  }

  validateJudgeResponse(response, rubric);
  return { response, costUsd: 0, durationMs: 0, source: 'mock' };
}

async function invokeLiveJudge({ prompt, model, rubric, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const envelope = await runClaudeJson(prompt, model, timeoutMs);

  // GOTCHA VERIFICADO: subtype puede ser "success" AUN con error (p.ej. 401).
  // El único gate confiable es is_error === false.
  if (envelope.is_error !== false) {
    throw new Error(
      `El juez (claude -p) reportó error. is_error=${envelope.is_error} ` +
      `api_error_status=${envelope.api_error_status ?? 'n/a'} ` +
      `result=${String(envelope.result).slice(0, 300)}`,
    );
  }

  const response = extractJson(envelope.result);
  validateJudgeResponse(response, rubric);
  return {
    response,
    costUsd: typeof envelope.total_cost_usd === 'number' ? envelope.total_cost_usd : null,
    durationMs: typeof envelope.duration_ms === 'number' ? envelope.duration_ms : null,
    source: 'live',
  };
}

/**
 * Ejecuta `claude -p --output-format json` y devuelve el envelope parseado.
 * Exportado para reutilizarse en el target 'live' del orquestador (una sola
 * fuente de verdad para invocar el CLI).
 *
 * Robustez Windows: shell:true para que PATHEXT resuelva el shim de `claude`;
 * el prompt va por STDIN (no argv) para esquivar el límite ~8191 chars y las
 * comillas.
 */
export function runClaudeJson(prompt, model, timeoutMs = DEFAULT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const child = spawn(JUDGE_CLI, ['-p', '--output-format', 'json', '--model', model], { shell: true });

    const stdoutChunks = [];
    const stderrChunks = [];
    let settled = false;

    const settle = (fn, arg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(arg);
    };

    const timer = setTimeout(() => {
      child.kill();
      settle(reject, new Error(`Timeout de ${timeoutMs}ms esperando al juez (claude -p).`));
    }, timeoutMs);

    child.on('error', (err) => {
      settle(reject, new Error(`No se pudo ejecutar '${JUDGE_CLI}': ${err.message}`));
    });

    child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk) => stderrChunks.push(chunk));

    child.on('close', (code) => {
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      try {
        settle(resolve, parseEnvelope(stdout));
      } catch (err) {
        const details = [
          err.message,
          stderr ? `stderr: ${stderr.slice(0, 300)}` : '',
          code !== 0 ? `exit code: ${code}` : '',
        ].filter(Boolean).join('\n');
        settle(reject, new Error(details));
      }
    });

    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Parsea el envelope JSON de `claude -p`. Lanza si falta el campo result. */
export function parseEnvelope(stdout) {
  if (typeof stdout !== 'string' || stdout.trim().length === 0) {
    throw new Error('claude -p no devolvió salida en stdout.');
  }
  let envelope;
  try {
    envelope = JSON.parse(stdout);
  } catch (err) {
    throw new Error(`No se pudo parsear el envelope JSON de claude -p: ${err.message}\nstdout: ${stdout.slice(0, 300)}`);
  }
  if (!envelope || typeof envelope !== 'object') {
    throw new Error('El envelope de claude -p no es un objeto.');
  }
  if (typeof envelope.result !== 'string') {
    throw new Error('El envelope de claude -p no contiene un campo result string.');
  }
  return envelope;
}

/** Extrae el JSON del texto del modelo, quitando fences ```json si los hay. */
export function extractJson(resultText) {
  if (typeof resultText !== 'string' || resultText.trim().length === 0) {
    throw new Error('El juez devolvió un resultado vacío.');
  }
  let text = resultText.trim();
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`No se pudo parsear el JSON del juez: ${err.message}\nContenido: ${text.slice(0, 500)}`);
  }
}

/**
 * Valida la FORMA del veredicto (invariante frágil). Lanza (rojo) si:
 * falta un campo, un score sale de [0,10], o per_criterion no cubre TODOS los
 * ids del rubric.
 */
export function validateJudgeResponse(response, rubric) {
  if (!response || typeof response !== 'object') {
    throw new Error('Respuesta del juez inválida: se esperaba un objeto JSON.');
  }
  assertScoreInRange(response.score, 'score global del juez');

  if (!Array.isArray(response.per_criterion)) {
    throw new Error('Respuesta del juez inválida: per_criterion debe ser un arreglo.');
  }

  // "ni más ni menos": un id ajeno al rubric o repetido es JUSTO el veredicto
  // malformado que este harness existe para atrapar. Si se colara, computeWeightedScore
  // deduplica con "gana el último" y voltearía la nota en silencio (un 10 y un 0
  // duplicados dejarían el criterio en 0). Se rechaza en código, no se comenta.
  const rubricIds = new Set(rubric.criteria.map((c) => c.id));
  const seenIds = new Set();
  for (const entry of response.per_criterion) {
    if (!entry || typeof entry.id !== 'string') {
      throw new Error('Cada entrada de per_criterion requiere un id string.');
    }
    if (!rubricIds.has(entry.id)) {
      throw new Error(`per_criterion contiene un id ajeno al rubric: ${entry.id}`);
    }
    if (seenIds.has(entry.id)) {
      throw new Error(`per_criterion tiene un id duplicado: ${entry.id}`);
    }
    assertScoreInRange(entry.score, `score del criterio ${entry.id}`);
    if (typeof entry.reason !== 'string' || entry.reason.trim().length === 0) {
      throw new Error(`El criterio ${entry.id} requiere un reason no vacío.`);
    }
    seenIds.add(entry.id);
  }

  const missing = rubric.criteria.map((c) => c.id).filter((id) => !seenIds.has(id));
  if (missing.length > 0) {
    throw new Error(`per_criterion no cubre todos los criterios del rubric. Faltan: ${missing.join(', ')}`);
  }

  if (!Array.isArray(response.reasons)) {
    throw new Error('Respuesta del juez inválida: reasons debe ser un arreglo.');
  }
  return response;
}

function assertScoreInRange(value, label) {
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0 || value > 10) {
    throw new Error(`${label} fuera de rango [0,10] o no numérico: ${value}`);
  }
}
