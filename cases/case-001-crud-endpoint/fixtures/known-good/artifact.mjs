// Notes CRUD — capa de dominio + enrutado HTTP-agnóstico, en memoria.
//
// PORQUÉ una fábrica por almacén: evita el estado global oculto. Cada instancia
// es su propia fuente de verdad, lo que hace el módulo testeable y seguro para
// pruebas en paralelo. La capa de transporte (Express, http nativo, etc.) se
// conecta encima sin acoplar el dominio a un framework.

import { randomUUID } from 'node:crypto';

const MAX_TITLE_LENGTH = 200;
const MAX_BODY_LENGTH = 10_000;

/**
 * Crea un almacén de notas independiente con las 4 operaciones CRUD.
 * Cada método devuelve { status, body } para que la capa HTTP solo traduzca.
 */
export function createNotesApi() {
  const notesById = new Map();

  function createNote(input) {
    const validationError = validateNoteInput(input);
    if (validationError) {
      return { status: 400, body: { error: validationError } };
    }
    const timestamp = new Date().toISOString();
    const note = {
      id: randomUUID(),
      title: input.title.trim(),
      body: typeof input.body === 'string' ? input.body : '',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    notesById.set(note.id, note);
    return { status: 201, body: { data: note } };
  }

  function listNotes() {
    return { status: 200, body: { data: [...notesById.values()] } };
  }

  function getNote(id) {
    const note = notesById.get(id);
    if (!note) {
      return { status: 404, body: { error: 'Nota no encontrada' } };
    }
    return { status: 200, body: { data: note } };
  }

  function updateNote(id, input) {
    const existing = notesById.get(id);
    if (!existing) {
      return { status: 404, body: { error: 'Nota no encontrada' } };
    }
    const validationError = validateNoteInput(input);
    if (validationError) {
      return { status: 400, body: { error: validationError } };
    }
    const updated = {
      ...existing,
      title: input.title.trim(),
      body: typeof input.body === 'string' ? input.body : existing.body,
      updatedAt: new Date().toISOString(),
    };
    notesById.set(id, updated);
    return { status: 200, body: { data: updated } };
  }

  function deleteNote(id) {
    if (!notesById.has(id)) {
      return { status: 404, body: { error: 'Nota no encontrada' } };
    }
    notesById.delete(id);
    return { status: 204, body: null };
  }

  return { createNote, listNotes, getNote, updateNote, deleteNote };
}

/**
 * Valida la entrada de una nota en el borde, antes de tocar el estado.
 * Devuelve un mensaje de error accionable, o null si la entrada es válida.
 */
function validateNoteInput(input) {
  if (!input || typeof input !== 'object') {
    return 'El cuerpo de la nota es obligatorio';
  }
  if (typeof input.title !== 'string' || input.title.trim().length === 0) {
    return 'El título es obligatorio';
  }
  if (input.title.trim().length > MAX_TITLE_LENGTH) {
    return `El título no puede exceder ${MAX_TITLE_LENGTH} caracteres`;
  }
  if (input.body !== undefined && typeof input.body !== 'string') {
    return 'El cuerpo debe ser texto';
  }
  if (typeof input.body === 'string' && input.body.length > MAX_BODY_LENGTH) {
    return `El cuerpo no puede exceder ${MAX_BODY_LENGTH} caracteres`;
  }
  return null;
}
