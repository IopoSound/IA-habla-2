/* =============================================================================
 * config.js — Estado compartido, configuración y estadísticas
 * =============================================================================
 * Este script declara el ESTADO GLOBAL (nivel, historial, glosario, etc.).
 * app.js lo CONSUME y MUTA directamente, sin redeclararlo.
 * ============================================================================ */

'use strict';

// -----------------------------------------------------------------------------
// Estado persistente
// -----------------------------------------------------------------------------
let historial = (function () {
  try { return JSON.parse(localStorage.getItem('tutor_historial') || '[]'); }
  catch (_) { return []; }
})();

let nivel = (function () {
  const n = parseInt(localStorage.getItem('tutor_nivel') || '1', 10);
  return (n >= 1 && n <= 4) ? n : 1;   // guarda contra NaN / valores fuera de rango
})();

let glosarioAprendido = (function () {
  try { return JSON.parse(localStorage.getItem('tutor_glosario_auto') || '[]'); }
  catch (_) { return []; }
})();

let palabraEnPractica = '';
let numeroIntento     = 1;

// -----------------------------------------------------------------------------
// Definición de niveles
// -----------------------------------------------------------------------------
const NIVELES = {
  1: { titulo: 'Nivel 1: Palabras Base',   regla: 'Palabras de 2 sílabas con P, B, M, T, D, L. Separa en sílabas.', meta: 15,  tasa: 75 },
  2: { titulo: 'Nivel 2: Palabras Largas', regla: 'Palabras de 3-4 sílabas y L, N, S, R suave. Pide ritmo pausado.', meta: 20,  tasa: 75 },
  3: { titulo: 'Nivel 3: Sílabas Trabadas',regla: 'Grupos PR, BR, TR, CL, GL y R fuerte. Da pista de lengua o labios.', meta: 25, tasa: 80 },
  4: { titulo: 'Nivel 4: Oraciones',       regla: 'Evalúa frase completa y fuerza al final de la oración.',         meta: 999, tasa: 85 }
};

// Exponer explícitamente por si algún otro script lo necesita como window.NIVELES
window.NIVELES = NIVELES;

// -----------------------------------------------------------------------------
// Arranque
// -----------------------------------------------------------------------------
window.addEventListener('load', function () {
  const api = document.getElementById('apiKey');
  if (api) api.value = localStorage.getItem('gemini_key') || '';

  const sel = document.getElementById('nivelActual');
  if (sel) sel.value = String(nivel);

  const obj = localStorage.getItem('tutor_objetivos');
  if (obj) {
    const ta = document.getElementById('objetivosHabla');
    if (ta) ta.value = obj;
  }

  sincronizarGlosario();
  actualizarBadge();
  actualizarEstadisticas();
});

// -----------------------------------------------------------------------------
// Badge / glosario / stats
// -----------------------------------------------------------------------------
function actualizarBadge() {
  const el = document.getElementById('badgeNivel');
  if (!el) return;
  const info = NIVELES[nivel] || NIVELES[1];
  el.innerText = info.titulo;
}

function sincronizarGlosario() {
  const ta = document.getElementById('glosarioPersonal');
  if (!ta) return;

  const manual = (localStorage.getItem('tutor_glosario_manual') || '').trim();
  const autoLineas = glosarioAprendido.map(i => i.dijo + ' -> ' + i.significado);

  // Combinar sin duplicar líneas (case-sensitive y sin espacios extra)
  const vistas = new Set();
  const lineas = [];
  for (const l of (manual + '\n' + autoLineas.join('\n')).split('\n')) {
    const t = l.trim();
    if (!t || vistas.has(t)) continue;
    vistas.add(t);
    lineas.push(t);
  }
  ta.value = lineas.join('\n');
}

function actualizarEstadisticas() {
  const panel = document.getElementById('panelEstadisticas');
  if (!panel) return;

  if (historial.length === 0) {
    panel.innerHTML = 'Sin datos registrados aún.';
    return;
  }

  const total    = historial.length;
  const aciertos = historial.filter(h => h.acierto === true).length;
  const pct      = Math.round((aciertos / total) * 100);
  const info     = NIVELES[nivel] || NIVELES[1];
  const notas    = historial.slice(-4)
    .map(h => '[N' + h.nivel + '] ' + (h.nota || 'OK'))
    .join('<br>');

  panel.innerHTML =
    '<strong>Nivel:</strong> ' + info.titulo + '<br>' +
    '<strong>Total:</strong> ' + total + ' | <strong>Acierto:</strong> ' + pct + '%<br>' + notas;
}

// -----------------------------------------------------------------------------
// Modal de configuración
// -----------------------------------------------------------------------------
function abrirConfig() {
  const sel = document.getElementById('nivelActual');
  if (sel) sel.value = String(nivel);
  actualizarEstadisticas();
  const m = document.getElementById('modalConfig');
  if (m) m.style.display = 'block';
}

function cerrarConfig() {
  const m = document.getElementById('modalConfig');
  if (m) m.style.display = 'none';
}

function guardarConfig() {
  const keyEl = document.getElementById('apiKey');
  const key   = keyEl ? keyEl.value.trim() : '';
  if (!key) {
    alert('Falta la clave API de Gemini.');
    return;
  }
  localStorage.setItem('gemini_key', key);

  const sel = document.getElementById('nivelActual');
  const nuevoNivel = sel ? parseInt(sel.value, 10) : nivel;
  nivel = (nuevoNivel >= 1 && nuevoNivel <= 4) ? nuevoNivel : 1;
  localStorage.setItem('tutor_nivel', String(nivel));

  const obj = document.getElementById('objetivosHabla');
  if (obj) localStorage.setItem('tutor_objetivos', obj.value.trim());

  const glos = document.getElementById('glosarioPersonal');
  if (glos) localStorage.setItem('tutor_glosario_manual', glos.value.trim());

  actualizarBadge();
  actualizarEstadisticas();
  cerrarConfig();
}

function exportarProgreso() {
  const datos = { nivel, glosarioAprendido, historial };
  const blob  = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
  const a     = document.createElement('a');
  a.href      = URL.createObjectURL(blob);
  a.download  = 'progreso-habla.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}