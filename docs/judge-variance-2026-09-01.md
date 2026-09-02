# Estudio de varianza del juez real — 2026-09-01

Objetivo: verificar que el **juez real** (`llm-judge`, Opus) discrimina la calidad del
código y medir **cuánto se mueve entre corridas** — en especial cerca del umbral de
aprobación (7.0/10), que es donde el gate se la juega.

## Metodología

- El juez se corrió con **agentes in-session de Claude Code** (autenticados por el host),
  NO con `claude -p` headless (ver nota de auth abajo).
- Cada corrida: el juez lee `task.md`, `rubric.json`, el contrato del juez y el artefacto
  del fixture; devuelve el veredicto estructurado.
- La nota se **recomputó con el código real del harness** (`computeWeightedScore`) y cada
  veredicto se validó con `validateJudgeResponse` (mismo camino que el gate).
- Umbral de aprobación: **7.0/10**. Banda de alarma de varianza: **2.0**.

## Resultados (3 niveles de calidad)

| Fixture | Corridas | Media | Rango | Stdev | Veredicto | ¿Voltea? | Válidos |
|---|---|---|---|---|---|---|---|
| `known-good` | 5 | **9.05** | 0.25 | 0.11 | 5/5 PASS | No | 5/5 |
| `borderline` | 8 | **5.83** | 0.60 | 0.22 | 8/8 FAIL | No | 8/8 |
| `known-bad` | 3 | **0.68** | 0.25 | 0.14 | 3/3 FAIL | No | 3/3 |

Notas por corrida del borderline: `5.95, 5.95, 5.6, 5.75, 5.75, 6.1, 5.5, 6.05`.

## Conclusiones

1. **El juez discrimina y es monótono**: bueno (9.05) > mediano (5.83) > malo (0.68), con
   separación amplia entre bueno y el resto.
2. **Varianza baja en los 3 niveles** (rango ≤ 0.6, muy por debajo de la banda 2.0). El
   juez no "da 8 a todo": cazó bugs reales embebidos a propósito en el borderline (un 500
   evitable por `title.trim()` sobre un título no-string, validación de longitud faltante,
   fugas de referencias del store, tests solo happy-path).
3. **Nunca se voltea dentro de un fixture** (16/16 veredictos coherentes con la media).

## Límite conocido (honesto)

El fixture `borderline` cayó en **5.83** — reprobado claro, **no en el filo exacto (~7.0)**.
Por tanto **no se probó el punto de decisión** (nota real 6.8–7.2), que es donde un flip es
más probable. Con el spread observado (~0.6), un artefacto cuya nota real esté a **±0.3 del
umbral** podría ocasionalmente cruzar la línea entre corridas.

**Mitigación recomendada (ya parcialmente implementada):**
- Gatear sobre la **media de N corridas**, no una sola (el runner ya promedia, default 3).
- Tratar una **"zona gris"** cercana al umbral (p. ej. ±0.5) como *"requiere revisión
  humana"* en vez de pass/fail duro.
- Para casos de frontera, subir N.

## Pendiente

- Un fixture straddler real (~7.0) para medir el flip en el borde.
- Estudio **cross-model** (juez Sonnet vs Opus) para el sesgo de mismo-modelo.

## Nota de auth

El juez se corre **in-session** a propósito: un `claude -p` headless lee el token OAuth de
disco (`~/.claude/.credentials.json`), que la app host no refresca → 401. Los agentes
in-session heredan la auth viva del host, sin API key ni costo aparte. La API key
(`ANTHROPIC_API_KEY`) queda reservada para CI/automatización desatendida.
