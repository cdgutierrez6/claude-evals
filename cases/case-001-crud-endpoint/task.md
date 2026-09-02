# case-001 — CRUD de "notes" en memoria (backend acotado)

Esta es la tarea de desarrollo que se entrega al pipeline (o que un fixture
representa como salida ya construida). Es el **input** tanto en modo `fixture`
como en modo `live`.

## Objetivo

Implementar la capa de dominio + enrutado de un recurso `notes` **en memoria**
(sin base de datos, sin servidor HTTP real, sin dependencias externas), en un
solo módulo Node.js ESM (`.mjs`). Debe cubrir las **4 operaciones CRUD** con
validación de entrada y códigos de estado correctos.

## Contrato

El módulo exporta una fábrica `createNotesApi()` que devuelve un objeto con
métodos que reciben datos ya deserializados y devuelven `{ status, body }`
(HTTP-agnóstico: la capa de transporte se conecta encima sin acoplar el dominio).

### Forma de una nota

```
{ id: string (uuid), title: string, body: string, createdAt: ISO, updatedAt: ISO }
```

### Operaciones

| Operación | Método sugerido | Éxito | Errores |
|---|---|---|---|
| **Create** | `createNote({ title, body? })` | `201 { data: note }` | `400` si `title` falta/está vacío o excede límite |
| **Read**   | `listNotes()` y `getNote(id)`   | `200 { data: [...] }` / `200 { data: note }` | `404` si el id no existe |
| **Update** | `updateNote(id, { title, body? })` | `200 { data: note }` | `404` si no existe; `400` si input inválido |
| **Delete** | `deleteNote(id)` | `204` (sin cuerpo) | `404` si no existe |

### Validación (en el borde, antes de mutar estado)

- `title`: string obligatorio, no vacío tras `trim()`, máx. 200 caracteres.
- `body`: string opcional, máx. 10 000 caracteres.
- Entradas inválidas se rechazan con `400` y un mensaje accionable (nunca 500).

## Criterios de aceptación observables

1. Las 4 operaciones CRUD existen y devuelven los códigos de estado de la tabla.
2. `getNote`, `updateNote`, `deleteNote` devuelven `404` ante un id inexistente.
3. `createNote`/`updateNote` devuelven `400` ante `title` ausente o vacío.
4. No hay estado global compartido entre instancias: dos `createNotesApi()`
   distintas no comparten notas (una sola fuente de verdad por instancia).
5. Existe al menos un test que cubre un happy path **y** un error path.
6. Sin secretos/credenciales hardcodeados. Sin SQL por concatenación de input.
7. Nombres que revelan intención; funciones cortas de una responsabilidad.
