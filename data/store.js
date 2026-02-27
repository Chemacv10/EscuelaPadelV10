/**
 * ============================================================
 * CHEMA PÁDEL – store.js con Google Sheets
 * Sincronización híbrida: localStorage (rápido) + Google Sheets (nube)
 * ============================================================
 */

const DB_KEY     = 'chemaPadelDB';
const DB_VERSION = '2.0';
const GS_KEY     = 'chemaPadelGS'; // config Google Sheets

const defaultDB = {
  version:    DB_VERSION,
  alumnos:    [],
  grupos:     [],
  ejercicios: [],
  clases:     [],
  torneos:    []
};

// ── Configuración Google Sheets ──────────────────────────────
function getGSConfig() {
  try {
    const raw = localStorage.getItem(GS_KEY);
    return raw ? JSON.parse(raw) : { url: null, key: 'chemaPadel2024', activo: false };
  } catch(e) {
    return { url: null, key: 'chemaPadel2024', activo: false };
  }
}

function saveGSConfig(config) {
  localStorage.setItem(GS_KEY, JSON.stringify(config));
}

function tieneGoogleSheets() {
  const cfg = getGSConfig();
  return cfg.activo && cfg.url;
}

// ── loadDB (local, instantáneo) ──────────────────────────────
function loadDB() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) return JSON.parse(JSON.stringify(defaultDB));
    return { ...defaultDB, ...JSON.parse(raw) };
  } catch(e) {
    return JSON.parse(JSON.stringify(defaultDB));
  }
}

// ── saveDB (local + sync Google en segundo plano) ────────────
function saveDB(db) {
  try {
    db.version = DB_VERSION;
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    // Sincronizar con Google Sheets en segundo plano (sin bloquear UI)
    if (tieneGoogleSheets()) {
      syncToGoogle(db).catch(e => console.warn('[GS] Error sync:', e));
    }
    return true;
  } catch(e) {
    console.error('[store] Error al guardar:', e);
    return false;
  }
}

// ── Sync a Google Sheets (async, no bloquea) ─────────────────
async function syncToGoogle(db) {
  const cfg = getGSConfig();
  if (!cfg.url) return;

  const url = `${cfg.url}?action=save&key=${cfg.key}&data=${encodeURIComponent(JSON.stringify(db))}`;
  const resp = await fetch(url);
  const result = await resp.json();

  if (result.ok) {
    // Actualizar timestamp de última sync
    cfg.lastSync = new Date().toISOString();
    saveGSConfig(cfg);
    // Mostrar indicador visual si existe
    const el = document.getElementById('syncStatus');
    if (el) {
      el.textContent = '☁️ Sincronizado';
      el.style.color = '#52B788';
      setTimeout(() => { el.textContent = ''; }, 3000);
    }
  }
}

// ── Cargar desde Google Sheets (al iniciar app) ──────────────
async function loadFromGoogle() {
  const cfg = getGSConfig();
  if (!cfg.activo || !cfg.url) return null;

  try {
    const url = `${cfg.url}?action=load&key=${cfg.key}`;
    const resp = await fetch(url);
    const result = await resp.json();

    if (result.ok && result.data) {
      // Guardar en localStorage y devolver
      const db = { ...defaultDB, ...result.data };
      localStorage.setItem(DB_KEY, JSON.stringify(db));
      return db;
    }
  } catch(e) {
    console.warn('[GS] No se pudo cargar desde Google:', e);
  }
  return null;
}

// ── Probar conexión con Google Sheets ────────────────────────
async function probarConexionGoogle(url, key) {
  try {
    const testUrl = `${url}?action=ping&key=${key}`;
    const resp = await fetch(testUrl);
    const result = await resp.json();
    return result.ok === true;
  } catch(e) {
    return false;
  }
}

// ── Exportar / Importar ──────────────────────────────────────
function exportarDatos() {
  const db = loadDB();
  const json = JSON.stringify(db, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  const fecha = new Date().toISOString().slice(0, 10);
  a.href = url; a.download = `chema-padel-backup-${fecha}.json`; a.click();
  URL.revokeObjectURL(url);
}

function importarDatos(jsonStr) {
  try {
    const data = JSON.parse(jsonStr);
    if (!data.alumnos || !data.grupos) throw new Error('Formato inválido');
    saveDB({ ...defaultDB, ...data });
    return true;
  } catch(e) {
    return false;
  }
}

// ── Helpers ──────────────────────────────────────────────────
function generarId(prefijo = 'id') {
  return `${prefijo}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function getGrupoPorId(db, id)         { return db.grupos.find(g => g.id === id) || null; }
function getAlumnoPorId(db, id)        { return db.alumnos.find(a => a.id === id) || null; }
function getAlumnosPorGrupo(db, grupoId) {
  const g = getGrupoPorId(db, grupoId);
  return g ? db.alumnos.filter(a => g.alumnos.includes(a.id)) : [];
}

function asignarAlumnoAGrupo(db, alumnoId, nuevoGrupoId) {
  const alumno = getAlumnoPorId(db, alumnoId);
  if (!alumno) return db;
  if (alumno.grupoId) {
    const ga = getGrupoPorId(db, alumno.grupoId);
    if (ga) ga.alumnos = ga.alumnos.filter(id => id !== alumnoId);
  }
  alumno.grupoId = nuevoGrupoId;
  if (nuevoGrupoId) {
    const ng = getGrupoPorId(db, nuevoGrupoId);
    if (ng && !ng.alumnos.includes(alumnoId)) ng.alumnos.push(alumnoId);
  }
  return db;
}

function eliminarAlumnoDeDB(db, alumnoId) {
  const alumno = getAlumnoPorId(db, alumnoId);
  if (!alumno) return db;
  if (alumno.grupoId) {
    const g = getGrupoPorId(db, alumno.grupoId);
    if (g) g.alumnos = g.alumnos.filter(id => id !== alumnoId);
  }
  db.alumnos = db.alumnos.filter(a => a.id !== alumnoId);
  return db;
}

function eliminarGrupoDB(db, grupoId, accion = 'sin-grupo', destinoGrupoId = null) {
  const grupo = getGrupoPorId(db, grupoId);
  if (!grupo) return db;
  grupo.alumnos.forEach(alumnoId => {
    const alumno = getAlumnoPorId(db, alumnoId);
    if (!alumno) return;
    if (accion === 'mover' && destinoGrupoId) asignarAlumnoAGrupo(db, alumnoId, destinoGrupoId);
    else alumno.grupoId = null;
  });
  db.grupos = db.grupos.filter(g => g.id !== grupoId);
  return db;
}

const AVATAR_COLORES = ['#2ecc71','#3498db','#9b59b6','#e67e22','#e74c3c','#1abc9c','#f39c12','#2980b9'];
function avatarIniciales(nombre) {
  const partes = nombre.trim().split(' ');
  const iniciales = partes.length >= 2
    ? (partes[0][0] + partes[partes.length-1][0]).toUpperCase()
    : nombre.slice(0,2).toUpperCase();
  const color = AVATAR_COLORES[nombre.charCodeAt(0) % AVATAR_COLORES.length];
  return { iniciales, color };
}
function getConfig() {
  const db = loadDB();
  return db.ejerciciosConfig || { categorias:[], tipos:[], materiales:[] };
}
