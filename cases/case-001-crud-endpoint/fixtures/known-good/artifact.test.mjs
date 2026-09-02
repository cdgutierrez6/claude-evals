// Pruebas del artefacto CRUD: happy paths + error paths.
// Cubren los invariantes frágiles del contrato (códigos de estado, aislamiento
// de estado entre instancias) para que no vivan solo como comentarios.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNotesApi } from './artifact.mjs';

test('crea una nota válida y devuelve 201', () => {
  const api = createNotesApi();
  const result = api.createNote({ title: 'Comprar café', body: 'Molido, 500g' });
  assert.equal(result.status, 201);
  assert.equal(result.body.data.title, 'Comprar café');
  assert.ok(result.body.data.id, 'debe asignar un id');
});

test('rechaza una nota sin título con 400', () => {
  const api = createNotesApi();
  const result = api.createNote({ body: 'sin título' });
  assert.equal(result.status, 400);
  assert.match(result.body.error, /título/i);
});

test('devuelve 404 al leer una nota inexistente', () => {
  const api = createNotesApi();
  const result = api.getNote('id-que-no-existe');
  assert.equal(result.status, 404);
});

test('actualiza una nota existente y refleja el nuevo título', () => {
  const api = createNotesApi();
  const created = api.createNote({ title: 'v1' });
  const updated = api.updateNote(created.body.data.id, { title: 'v2' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.title, 'v2');
});

test('elimina una nota (204) y luego devuelve 404', () => {
  const api = createNotesApi();
  const created = api.createNote({ title: 'temporal' });
  const deleted = api.deleteNote(created.body.data.id);
  assert.equal(deleted.status, 204);
  assert.equal(api.getNote(created.body.data.id).status, 404);
});

test('dos instancias no comparten estado (una fuente de verdad por almacén)', () => {
  const first = createNotesApi();
  const second = createNotesApi();
  first.createNote({ title: 'solo en la primera' });
  assert.equal(second.listNotes().body.data.length, 0);
});
