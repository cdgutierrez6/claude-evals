# claude-evals — proof slice

Mide la **calidad** del meta-pipeline senior de desarrollo
(`senior-project-planner` → `backend/frontend-senior` → `tech-lead-senior` +
`senior-security-auditor` + `senior-qa-engineer` → `llm-judge`) contra **casos
dorados**, con un veredicto **verde/rojo** y control de la **varianza del juez**.

Es un *slice* deliberadamente pequeño: **1 caso, cero dependencias npm, sin DB,
sin servidor**. Node.js ESM (`.mjs`), Windows-friendly.

## Qué prueba de verdad

Un harness que solo verifica "el bueno pasa" no demuestra nada: podría estar
dando 8 a todo. La prueba real es que el juez **discrimina**:

- El artefacto **`known-good`** obtiene una nota **≥ umbral (7.0)** → verde.
- El artefacto **`known-bad`** (SQL concatenado, secreto hardcodeado, sin tests,
  nombres crípticos) obtiene **< 7.0** → rojo.

Ambos, de forma **repetible**.

## Dos ejes ortogonales

| Eje | Valores | Qué controla |
|---|---|---|
| `--target` | `fixture` \| `live` | De DÓNDE sale el artefacto a juzgar |
| `--judge`  | `mock` \| `live`    | CÓMO se obtiene el veredicto |

## Los 3 modos

### 1. CI / plumbing — `fixture` + `mock` (determinista, gratis, sin auth)

El artefacto sale de un fixture; el veredicto es una respuesta enlatada. Es lo
que corre el gate de CI.

```bash
# desde la raíz del proyecto
node runner/run-eval.mjs --target fixture --fixture known-good --judge mock
node runner/run-eval.mjs --target fixture --fixture known-bad  --judge mock
# o ambos de una:
npm run eval:ci
```

Los **defaults son offline y seguros** (`--target fixture --fixture known-good
--judge mock`): un `npm run eval` sin flags corre ese smoke test sin auth ni
costo. El juez real exige `--judge live` **explícito**.

Comando exacto en **modo fixture** (default), known-good, veredicto offline:

```bash
node runner/run-eval.mjs --case case-001-crud-endpoint --target fixture --fixture known-good --judge mock
```

### 2. Estudio de varianza — `fixture` + `live` (entrada fija, juez real)

La entrada está fija, así que la variación que midas es **la del juez**. Requiere
auth (`claude login` o `ANTHROPIC_API_KEY`).

```bash
node runner/run-eval.mjs --target fixture --fixture known-good --judge live --runs 5
```

### 3. E2E manual — `live` + `live` (caro, opt-in)

Corre el pipeline real y luego lo juzga. Experimental, **fuera del gate de CI**.

```bash
node runner/run-eval.mjs --target live --judge live
```

## Cómo puntúa

1. El juez puntúa cada criterio del rubric (0-10) y devuelve JSON con contrato fijo.
2. La **forma** del JSON se valida en código (`judge.mjs`): si falta un campo, un
   score sale de `[0,10]`, o `per_criterion` no cubre **exactamente** los ids del
   rubric (falta uno, lo repite, o mete uno ajeno) → rojo. Es el corazón del
   harness y está cubierto por `runner/judge.test.mjs`.
3. La **nota que gatea** la RECOMPUTA el runner en código
   (`lib/scoring.computeWeightedScore`) desde `per_criterion` + los pesos del
   rubric. El score global del juez es solo *advisory*. **La autoridad de los
   pesos vive en código, no en el prompt.**
4. `weighted_score = Σ (score_criterio × peso_criterio)`, escala 0-10.
5. Sobre N corridas se agrega `{mean, min, max, stdev, range}`.
   `observed = mean ≥ threshold ? pass : fail`.

**Resultado del slice**
- `target fixture`: PASS si `observed === expectation.expect` (¿discrimina el juez?).
- `target live`: PASS si `observed === "pass"` (gate real de calidad).
- Exit code `0` en PASS, `1` en FAIL (apto para CI).

## Limitaciones (honestas)

- **El determinismo real solo existe en `--judge mock`.** El fixture fija la
  ENTRADA del juez, no su SALIDA: en `--judge live` el juez sigue siendo
  **estocástico**. "Fixture" no es "determinista".
- **`fixture` ≠ `live`.** Un fixture es una salida congelada elegida a mano; no
  prueba que el pipeline real produzca algo así.
- **1 solo caso.** Un CRUD acotado. No hay cobertura de dominios ni regresión
  histórica todavía (YAGNI: `results/` existe pero sin analítica).
- **Sesgo de mismo-modelo.** Si Opus juzga output de Opus, los puntos ciegos
  están correlacionados. El modelo del juez es configurable (`--model`, default
  `opus`); se recomienda un estudio cross-model (juez Sonnet vs Opus).
- **La varianza se mide, no se elimina.** El gate del slice usa la media;
  `variance_warning` avisa si `range > banda` (2.0) pero no falla el gate.
- **El juez real requiere auth** y tiene costo/latencia. El núcleo determinista
  (`mock` + funciones puras) es testeable sin nada de eso.
- **Gotcha del envelope:** `claude -p --output-format json` puede devolver
  `subtype:"success"` **aun con error** (p.ej. 401). El gate confiable es
  `is_error === false`, nunca `subtype`.

## Estructura

```
claude-evals/
├─ cases/case-001-crud-endpoint/
│  ├─ task.md                      # la tarea de dev (input)
│  ├─ rubric.json                  # criterios ponderados + threshold
│  └─ fixtures/
│     ├─ known-good/               # artefacto bueno + test + control
│     └─ known-bad/                # artefacto malo + control
├─ runner/
│  ├─ run-eval.mjs                 # orquestador (coordina)
│  ├─ judge.mjs                    # obtiene y valida el veredicto
│  ├─ judge.test.mjs               # tests del invariante frágil (forma del veredicto)
│  ├─ judge-prompt.template.md     # prompt del juez (dato)
│  └─ lib/
│     ├─ scoring.mjs               # funciones puras (invariantes)
│     ├─ scoring.test.mjs
│     ├─ cli.mjs                   # parseo de argumentos
│     └─ cli.test.mjs
├─ results/                        # histórico JSON (git-ignored salvo .gitkeep)
└─ .github/workflows/eval.yml      # gate CI 100% offline
```

## Requisitos

- Node.js ≥ 18 (probado en v24). Cero dependencias externas.
- Solo para los modos `live`: CLI `claude` en el PATH y sesión autenticada.

---

## English Summary

Zero-dependency Node.js ESM evaluation harness to benchmark AI coding pipelines against golden cases with weighted rubrics (scored deterministically in code) and judge-variance tracking across runs. Runs 100% offline in CI via `npm run eval:ci`.

---

## Support & License

- **GitHub Sponsors:** [Sponsor `@cdgutierrez6`](https://github.com/sponsors/cdgutierrez6)
- **License:** MIT — see [LICENSE](LICENSE).
