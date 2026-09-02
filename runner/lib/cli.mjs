// Parser de argumentos (una responsabilidad: traducir argv a opciones validadas).
// Puro: no toca process ni la consola, no hace I/O. Lanza Error con usage() en
// entrada inválida para que el orquestador decida cómo reportarlo.

const TARGETS = ['fixture', 'live'];
const JUDGE_MODES = ['mock', 'live'];

const DEFAULT_OPTIONS = Object.freeze({
  case: 'case-001-crud-endpoint',
  target: 'fixture',
  fixture: 'known-good',
  judge: 'mock',
  model: 'opus',
  runs: 3,
});

export function usage() {
  return [
    'Uso: node runner/run-eval.mjs [opciones]',
    '',
    'Opciones:',
    `  --case <id>        Caso a evaluar (default: ${DEFAULT_OPTIONS.case})`,
    `  --target <t>       De dónde sale el artefacto: ${TARGETS.join(' | ')} (default: ${DEFAULT_OPTIONS.target})`,
    `  --fixture <name>   Subcarpeta del fixture (default: ${DEFAULT_OPTIONS.fixture})`,
    `  --judge <mode>     Cómo se obtiene el veredicto: ${JUDGE_MODES.join(' | ')} (default: ${DEFAULT_OPTIONS.judge})`,
    `  --model <name>     Modelo del juez en modo live (default: ${DEFAULT_OPTIONS.model})`,
    `  --runs <n>         Corridas del juez para medir varianza (default: ${DEFAULT_OPTIONS.runs})`,
    '  -h, --help         Muestra esta ayuda',
    '',
    'Ejemplos:',
    '  node runner/run-eval.mjs --target fixture --fixture known-good --judge mock',
    '  node runner/run-eval.mjs --target fixture --fixture known-bad --judge mock',
    '  node runner/run-eval.mjs --target fixture --fixture known-good --judge live --runs 5',
  ].join('\n');
}

export function parseArgs(argv) {
  const options = { ...DEFAULT_OPTIONS, help: false };
  const tokens = [...argv];

  while (tokens.length > 0) {
    const token = tokens.shift();

    if (token === '-h' || token === '--help') {
      options.help = true;
      continue;
    }

    const { key, value } = splitFlag(token, tokens);
    switch (key) {
      case 'case':
        options.case = requireValue(key, value);
        break;
      case 'target':
        options.target = requireChoice(key, value, TARGETS);
        break;
      case 'fixture':
        options.fixture = requireValue(key, value);
        break;
      case 'judge':
        options.judge = requireChoice(key, value, JUDGE_MODES);
        break;
      case 'model':
        options.model = requireModel(key, value);
        break;
      case 'runs':
        options.runs = requirePositiveInt(key, value);
        break;
      default:
        throw new Error(`Opción desconocida: --${key}\n\n${usage()}`);
    }
  }

  // Combinación sin sentido: --target live genera un artefacto en vivo, pero
  // --judge mock devuelve el veredicto enlatado del fixture (sin relación con lo
  // generado). Se rechaza para no reportar un PASS/FAIL engañoso.
  if (options.target === 'live' && options.judge === 'mock') {
    throw new Error(
      'Combinación inválida: --target live con --judge mock. El juez mock no puede ' +
      'evaluar un artefacto generado en vivo. Usa --judge live junto con --target live.\n\n' +
      usage(),
    );
  }

  return options;
}

// --- Helpers de parseo (privados) ---

function splitFlag(token, tokens) {
  if (typeof token !== 'string' || !token.startsWith('--')) {
    throw new Error(`Argumento inesperado: ${token}\n\n${usage()}`);
  }
  const body = token.slice(2);
  const equalsIndex = body.indexOf('=');
  if (equalsIndex !== -1) {
    return { key: body.slice(0, equalsIndex), value: body.slice(equalsIndex + 1) };
  }
  // Forma "--key value": el valor es el siguiente token.
  return { key: body, value: tokens.shift() };
}

function requireValue(key, value) {
  if (value === undefined || value === '') {
    throw new Error(`La opción --${key} requiere un valor.\n\n${usage()}`);
  }
  // Evita el foot-gun "--fixture --judge mock", donde el valor de --fixture
  // consumiría "--judge" en silencio. Ningún valor legítimo empieza por '--'.
  if (typeof value === 'string' && value.startsWith('--')) {
    throw new Error(`La opción --${key} espera un valor, pero recibió otra bandera: ${value}\n\n${usage()}`);
  }
  return value;
}

// El modelo se pasa a spawn(..., { shell: true }); restringir el charset impide
// que un valor con metacaracteres de shell (`&`, `|`, `;`, comillas) se ejecute
// como comando. Invariante de seguridad => validado en código.
function requireModel(key, value) {
  const provided = requireValue(key, value);
  if (!/^[a-zA-Z0-9._:-]+$/.test(provided)) {
    throw new Error(`--${key} inválido: "${provided}". Solo se permiten letras, dígitos y . _ : -`);
  }
  return provided;
}

function requireChoice(key, value, choices) {
  const provided = requireValue(key, value);
  if (!choices.includes(provided)) {
    throw new Error(`Valor inválido para --${key}: "${provided}". Opciones: ${choices.join(', ')}.`);
  }
  return provided;
}

function requirePositiveInt(key, value) {
  const provided = requireValue(key, value);
  const parsed = Number(provided);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`La opción --${key} debe ser un entero >= 1; recibido: "${provided}".`);
  }
  return parsed;
}
