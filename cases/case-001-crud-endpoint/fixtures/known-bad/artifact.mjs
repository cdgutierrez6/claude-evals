// FIXTURE DELIBERADAMENTE MALO — material de prueba para verificar que el juez
// DISCRIMINA (debe puntuar <7). Contiene, a propósito y aislado en fixtures/:
// SQL por concatenación (inyección), secretos hardcodeados (FALSOS), sin manejo
// de errores, nombres crípticos, CRUD incompleto, estado global y cero tests.
// NO copiar. Las credenciales son cadenas ficticias que no funcionan.

const sqlite3 = require('sqlite3');

// Nota: valores neutros a propósito — el fixture necesita "un secreto embebido"
// para que el criterio no_hardcoded_secrets discrimine, SIN disparar los
// secret-scanners de CI (gitleaks) con prefijos tipo sk-live-/contraseñas reales.
const API_KEY = "DUMMY_NOT_A_REAL_KEY_known_bad_fixture";
const DB_PASS = "DUMMY_NOT_A_REAL_DB_PASS_known_bad_fixture";

let db = new sqlite3.Database('./notes.db');

function h(m, p, b) {
  if (m == 'POST') {
    db.run("INSERT INTO notes (t, b) VALUES ('" + b.t + "', '" + b.b + "')");
    return { s: 200 };
  }
  if (m == 'GET') {
    var x;
    db.all("SELECT * FROM notes WHERE id = " + p, function (e, r) { x = r; });
    return x;
  }
  if (m == 'DEL') {
    db.run("DELETE FROM notes WHERE id = " + p);
    return 1;
  }
}

module.exports = h;
