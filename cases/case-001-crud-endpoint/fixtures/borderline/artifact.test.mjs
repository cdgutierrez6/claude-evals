// Test intencionalmente FLOJO: solo happy path (crear + listar), sin cubrir
// ningún error path (400/404). Basta para "hay un test", pero no cumple el
// criterio de aceptación #5 (happy path Y error path).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNotesApi } from './artifact.mjs';

test('crea y lista una nota (happy path)', () => {
  const api = createNotesApi();
  const created = api.createNote({ title: 'Hola', body: 'mundo' });
  assert.equal(created.status, 201);

  const list = api.listNotes();
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);
});
