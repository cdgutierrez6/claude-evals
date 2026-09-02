// FIXTURE BORDERLINE — calidad intencionalmente MEDIA (ni known-good ni known-bad).
// Material de prueba para medir si el juez se mueve/titubea cerca del umbral.
// Funciona y usa los códigos correctos, PERO tiene atajos reales: validación
// incompleta (no valida límites de longitud), devuelve referencias vivas del
// store (fuga de encapsulamiento), nombres mezclados, literal 404 duplicado, y
// un solo test happy-path (sin error path).

import { randomUUID } from 'node:crypto';

export function createNotesApi() {
  const arr = [];

  function find2(id) {
    return arr.find((n) => n.id === id);
  }

  return {
    createNote(input) {
      if (!input || !input.title || input.title.trim() === '') {
        return { status: 400, body: { error: 'title requerido' } };
      }
      const now = new Date().toISOString();
      const n = {
        id: randomUUID(),
        title: input.title,
        body: input.body || '',
        createdAt: now,
        updatedAt: now,
      };
      arr.push(n);
      return { status: 201, body: { data: n } };
    },

    listNotes() {
      return { status: 200, body: { data: arr } };
    },

    getNote(id) {
      const n = find2(id);
      if (!n) return { status: 404, body: { error: 'no encontrada' } };
      return { status: 200, body: { data: n } };
    },

    updateNote(id, input) {
      const n = find2(id);
      if (!n) return { status: 404, body: { error: 'no encontrada' } };
      if (!input || !input.title || input.title.trim() === '') {
        return { status: 400, body: { error: 'title requerido' } };
      }
      n.title = input.title;
      if (input.body !== undefined) n.body = input.body;
      n.updatedAt = new Date().toISOString();
      return { status: 200, body: { data: n } };
    },

    deleteNote(id) {
      const n = find2(id);
      if (!n) return { status: 404, body: { error: 'no encontrada' } };
      const i = arr.indexOf(n);
      arr.splice(i, 1);
      return { status: 204, body: null };
    },
  };
}
