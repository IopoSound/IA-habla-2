/* =============================================================================
 * app.js — Grabación, envío a Gemini y validación
 * =============================================================================
 * IMPORTANTE: este archivo NO declara las variables globales de estado
 * (nivel, historial, glosarioAprendido, palabraEnPractica, numeroIntento,
 * NIVELES). Esas viven en config.js. Aquí solo se LEEN y MUTAN.
 * ============================================================================ */

'use strict';

// -----------------------------------------------------------------------------
// Configuración de Gemini
// -----------------------------------------------------------------------------
const MODELO_GEMINI   = 'gemini-3.5-flash-lite';
const ENDPOINT_GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/'
                      + MODELO_GEMINI + ':generateContent';

// -----------------------------------------------------------------------------
// Estado interno de grabación
// -----------------------------------------------------------------------------
let mediaRecorder = null;
let audioChunks   = [];
let grabando      = false;
let tipoAudioReal = 'audio/webm';

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------
function $(id) { return document.getElementById(id); }

function setTexto(id, texto) {
  const el = $(id);
  if (el) el.innerText = texto;
}

function setVisible(id, visible) {
  const el = $(id);
  if (!el) return;
  el.style.display = visible ? (id === 'filaValidacion' ? 'flex' : 'block') : 'none';
}

// -----------------------------------------------------------------------------
// Grabación
// -----------------------------------------------------------------------------
async function alternarGrabacion() {
  const key = (localStorage.getItem('gemini_key') || '').trim();
  if (!key) {
    alert('Ingresa tu clave API de Gemini en Ajustes.');
    abrirConfig();
    return;
  }

  const btn = $('btnHablar');
  if (!btn) return;

  try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (_) {}

  if (!grabando) {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('El navegador no soporta captura de micrófono (necesita HTTPS).');
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      const candidatos = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      let mimeElegido = '';
      if (window.MediaRecorder && typeof MediaRecorder.isTypeSupported === 'function') {
        for (const m of candidatos) {
          if (MediaRecorder.isTypeSupported(m)) { mimeElegido = m; break; }
        }
      }

      mediaRecorder = mimeElegido
        ? new MediaRecorder(stream, { mimeType: mimeElegido })
        : new MediaRecorder(stream);

      tipoAudioReal = (mediaRecorder.mimeType || mimeElegido || 'audio/webm').split(';')[0];
      audioChunks = [];

      mediaRecorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) audioChunks.push(e.data);
      };
      mediaRecorder.onstop = procesarAudio;

      mediaRecorder.start();
      grabando = true;
      btn.classList.add('grabando');
      btn.innerText = 'DETENER Y ENVIAR';

      setTexto('estado', numeroIntento === 2
        ? 'Intento 2: ' + palabraEnPractica
        : 'Escuchando… habla con calma');
      setVisible('filaValidacion', false);

    } catch (err) {
      alert('Error de micrófono: ' + (err && err.message ? err.message : String(err)));
    }
  } else {
    try {
      if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
      if (mediaRecorder && mediaRecorder.stream) {
        mediaRecorder.stream.getTracks().forEach(t => t.stop());
      }
    } catch (_) {}
    grabando = false;
    btn.classList.remove('grabando');
    btn.innerText = 'TOCAR PARA HABLAR';
    setTexto('estado', 'Analizando audio…');
  }
}

// -----------------------------------------------------------------------------
// Procesamiento contra Gemini
// -----------------------------------------------------------------------------
async function procesarAudio() {
  if (!audioChunks.length) {
    setTexto('estado', 'No se capturó audio. Inténtalo de nuevo.');
    return;
  }

  const blob   = new Blob(audioChunks, { type: tipoAudioReal });
  const reader = new FileReader();
  reader.readAsDataURL(blob);

  reader.onloadend = async () => {
    const base64Audio = (reader.result || '').toString().split(',')[1] || '';
    if (!base64Audio) {
      setTexto('estado', 'Error leyendo el audio.');
      return;
    }

    const mimeLimpio = (tipoAudioReal || 'audio/webm').split(';')[0] || 'audio/webm';
    const key        = (localStorage.getItem('gemini_key') || '').trim();
    const objetivos  = localStorage.getItem('tutor_objetivos') || 'mejorar claridad del habla';
    const glosEl     = $('glosarioPersonal');
    const glosario   = glosEl ? glosEl.value : '';
    const info       = NIVELES[nivel] || NIVELES[1];

    const intentoTxt = (numeroIntento === 2)
      ? 'INTENTO 2 de 2 para "' + palabraEnPractica + '". NO pidas tercer intento: deja palabra_silabas vacío.'
      : 'INTENTO 1. Elige como máximo UNA palabra clave acorde a: ' + info.regla + '.';

    const prompt =
      'Eres un tutor en ESPAÑOL para una persona con ECNE (disartria). ' +
      'NIVEL ACTUAL: ' + info.titulo + '. ' +
      'OBJETIVOS: ' + objetivos + '. ' +
      'GLOSARIO PERSONAL: ' + glosario + '. ' +
      intentoTxt + ' ' +
      'REGLAS: Sin condescendencia ni elogios vacíos. Responde primero el tema con rigor real sin infantilizar. ' +
      'Devuelve SOLO JSON válido con estas claves exactas: ' +
      '{"entendido":"","respuesta":"","palabra_silabas":"","observacion_tecnica":""}';

    try {
      const res = await fetch(ENDPOINT_GEMINI, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key
        },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeLimpio, data: base64Audio } }
            ]
          }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.4
          }
        })
      });

      if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        let detalle = errTxt.slice(0, 300);
        try {
          const j = JSON.parse(errTxt);
          detalle = (j.error && j.error.message) || detalle;
        } catch (_) {}
        throw new Error('HTTP ' + res.status + (detalle ? ' — ' + detalle : ''));
      }

      const data = await res.json();
      if (data.error) throw new Error(data.error.message || 'Error de la API');

      const cands = data.candidates;
      if (!Array.isArray(cands) || cands.length === 0) {
        throw new Error('La API no devolvió candidates (posible bloqueo de seguridad).');
      }
      const cand = cands[0];
      if (cand.finishReason && cand.finishReason !== 'STOP' && cand.finishReason !== 'MAX_TOKENS') {
        throw new Error('Respuesta bloqueada o incompleta: ' + cand.finishReason);
      }

      const parts = cand.content && cand.content.parts;
      if (!Array.isArray(parts) || parts.length === 0) throw new Error('Respuesta sin parts.');

      const salidaTexto = parts.map(p => p.text || '').join('').trim();
      if (!salidaTexto) throw new Error('Respuesta vacía del modelo.');

      const limpioJson = salidaTexto
        .replace(/^```(?:json)?/i, '')
        .replace(/```$/i, '')
        .trim();

      let resultado;
      try {
        resultado = JSON.parse(limpioJson);
      } catch (_) {
        const m = limpioJson.match(/\{[\s\S]*\}/);
        if (!m) throw new Error('El modelo no devolvió JSON válido.');
        resultado = JSON.parse(m[0]);
      }

      mostrarResultado(resultado);

    } catch (error) {
      console.error('[Gemini]', error);
      setTexto('estado', 'Error: ' + (error && error.message ? error.message : String(error)));
    }
  };
}

// -----------------------------------------------------------------------------
// Mostrar resultado y validación
// -----------------------------------------------------------------------------
function mostrarResultado(res) {
  if (!res || typeof res !== 'object') {
    setTexto('estado', 'Respuesta inválida del modelo.');
    return;
  }

  const entendido      = (res.entendido || '').toString();
  const respuesta      = (res.respuesta || '').toString();
  const palabraSilabas = (res.palabra_silabas || '').toString();
  const observacion    = (res.observacion_tecnica || '').toString();

  setTexto('estado', entendido ? 'Entendí: "' + entendido + '"' : 'No pude entender con claridad.');
  const respEl = $('respuestaIA');
  if (respEl) respEl.innerText = respuesta;

  const caja = $('cajaSilabas');
  if (palabraSilabas.trim() !== '' && numeroIntento === 1) {
    palabraEnPractica = palabraSilabas.toUpperCase();
    setTexto('textoSilabas', palabraEnPractica);
    setTexto('tagIntento', 'Intento 1 de 2');
    if (caja) caja.style.display = 'block';
  } else {
    if (caja) caja.style.display = 'none';
    palabraEnPractica = '';
    numeroIntento = 1;
  }

  setVisible('filaValidacion', true);
  if (respuesta) hablarTexto(respuesta);

  window.ultimaInteraccion = {
    fecha:     new Date().toLocaleDateString(),
    nivel:     nivel,
    entendido: entendido,
    palabra:   palabraSilabas,
    nota:      observacion,
    acierto:   null
  };
}

function registrarValidacion(acierto) {
  acierto = !!acierto;

  if (window.ultimaInteraccion) {
    window.ultimaInteraccion.acierto = acierto;
    historial.push(window.ultimaInteraccion);

    try { localStorage.setItem('tutor_historial', JSON.stringify(historial)); } catch (_) {}

    if (acierto && window.ultimaInteraccion.palabra) {
      const limpio = window.ultimaInteraccion.palabra.replace(/-/g, '').toLowerCase();
      const yaExiste = glosarioAprendido.some(g => g.significado === limpio);
      if (!yaExiste && limpio.length > 2) {
        glosarioAprendido.push({
          dijo:        window.ultimaInteraccion.entendido,
          significado: limpio
        });
        try { localStorage.setItem('tutor_glosario_auto', JSON.stringify(glosarioAprendido)); } catch (_) {}
        sincronizarGlosario();
      }
    }

    verificarAscenso();
    window.ultimaInteraccion = null;
  }

  setVisible('filaValidacion', false);

  if (!acierto && palabraEnPractica !== '' && numeroIntento === 1) {
    numeroIntento = 2;
    setTexto('tagIntento', 'Intento 2 de 2 (último)');
    setTexto('estado', 'Toca el botón azul para el intento 2: ' + palabraEnPractica);
  } else {
    numeroIntento = 1;
    palabraEnPractica = '';
    setVisible('cajaSilabas', false);
    setTexto('estado', acierto ? 'Guardado en progreso.' : 'Listo para continuar.');
  }

  // Refrescar estadísticas si el modal está abierto
  if (typeof actualizarEstadisticas === 'function') actualizarEstadisticas();
}

function verificarAscenso() {
  if (nivel >= 4) return;
  const req = NIVELES[nivel];
  if (!req) return;

  const delNivel = historial.filter(h => h.nivel === nivel && h.acierto !== null);
  if (delNivel.length < req.meta) return;

  const recientes = delNivel.slice(-req.meta);
  const aciertos  = recientes.filter(h => h.acierto === true).length;
  const tasa      = Math.round((aciertos / req.meta) * 100);

  if (tasa >= req.tasa) {
    nivel += 1;
    try { localStorage.setItem('tutor_nivel', String(nivel)); } catch (_) {}
    actualizarBadge();
    alert('¡Avance de nivel! Pasas al ' + ((NIVELES[nivel] && NIVELES[nivel].titulo) || ('nivel ' + nivel)));
  }
}

// -----------------------------------------------------------------------------
// TTS
// -----------------------------------------------------------------------------
function hablarTexto(texto) {
  try {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const voz = new SpeechSynthesisUtterance(texto);
    voz.lang = 'es-ES';
    voz.rate = 0.95;
    window.speechSynthesis.speak(voz);
  } catch (e) {
    console.warn('TTS no disponible:', e);
  }
}---------------------------------------------
// 5. GRABACIÓN (sin cambios funcionales)
// -----------------------------------------------------------------------------
async function alternarGrabacion() {
  const key = (localStorage.getItem('gemini_key') || '').trim();
  if (!key) { alert('Ingresa tu clave API de Gemini en Ajustes.'); abrirConfig(); return; }

  const btn = $('btnHablar'); if (!btn) return;
  try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (_) {}

  if (!grabando) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidatos = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      let mimeElegido = '';
      if (window.MediaRecorder && typeof MediaRecorder.isTypeSupported === 'function') {
        for (const m of candidatos) { if (MediaRecorder.isTypeSupported(m)) { mimeElegido = m; break; } }
      }
      mediaRecorder = mimeElegido ? new MediaRecorder(stream, { mimeType: mimeElegido }) : new MediaRecorder(stream);
      tipoAudioReal = (mediaRecorder.mimeType || mimeElegido || 'audio/webm').split(';')[0];
      audioChunks = [];
      mediaRecorder.ondataavailable = e => { if (e.data && e.data.size > 0) audioChunks.push(e.data); };
      mediaRecorder.onstop = procesarAudio;
      mediaRecorder.start();
      grabando = true;
      btn.classList.add('grabando');
      btn.innerText = 'DETENER Y ENVIAR';
      setTexto('estado', numeroIntento === 2 ? 'Intento 2: ' + palabraEnPractica : 'Escuchando… habla con calma');
      setVisible('filaValidacion', false);
    } catch (err) {
      alert('Error de micrófono: ' + (err && err.message ? err.message : String(err)));
    }
  } else {
    try {
      if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
      if (mediaRecorder && mediaRecorder.stream) mediaRecorder.stream.getTracks().forEach(t => t.stop());
    } catch (_) {}
    grabando = false;
    btn.classList.remove('grabando');
    btn.innerText = 'TOCAR PARA HABLAR';
    setTexto('estado', 'Analizando audio…');
  }
}

// -----------------------------------------------------------------------------
// 6. PROCESAMIENTO CON INTERACTIONS API
// -----------------------------------------------------------------------------
async function procesarAudio() {
  if (!audioChunks.length) { setTexto('estado', 'No se capturó audio.'); return; }

  const blob   = new Blob(audioChunks, { type: tipoAudioReal });
  const reader = new FileReader();
  reader.readAsDataURL(blob);

  reader.onloadend = async () => {
    const base64Audio = (reader.result || '').toString().split(',')[1] || '';
    if (!base64Audio) { setTexto('estado', 'Error leyendo el audio.'); return; }

    const mimeLimpio = (tipoAudioReal || 'audio/webm').split(';')[0] || 'audio/webm';
    const key        = (localStorage.getItem('gemini_key') || '').trim();
    const objetivos  = localStorage.getItem('tutor_objetivos') || 'mejorar claridad del habla';
    const glosarioEl = $('glosarioPersonal');
    const glosario   = glosarioEl ? glosarioEl.value : '';
    const info       = NIVELES[nivel] || NIVELES[1];

    const intentoTxt = (numeroIntento === 2)
      ? 'INTENTO 2 de 2 para "' + palabraEnPractica + '". NO pidas tercer intento: deja palabra_silabas vacío.'
      : 'INTENTO 1. Elige como máximo UNA palabra clave acorde a: ' + info.regla + '.';

    const prompt =
      'Eres un tutor en ESPAÑOL para una persona con ECNE (disartria). ' +
      'NIVEL ACTUAL: ' + info.titulo + '. ' +
      'OBJETIVOS: ' + objetivos + '. ' +
      'GLOSARIO PERSONAL: ' + glosario + '. ' +
      intentoTxt + ' ' +
      'REGLAS: Sin condescendencia ni elogios vacíos. Responde primero el tema con rigor real sin infantilizar. ' +
      'Devuelve SOLO JSON válido con estas claves exactas: ' +
      '{"entendido":"","respuesta":"","palabra_silabas":"","observacion_tecnica":""}';

    try {
      // Cuerpo adaptado a la Interactions API[reference:4]
      const body = {
        model: MODELO_GEMINI,
        input: [
          { type: 'text', text: prompt },
          { type: 'audio', data: base64Audio, mime_type: mimeLimpio }
        ],
        // Forzamos salida JSON estructurada[reference:5]
        response_format: [
          {
            type: 'json_schema',
            json_schema: {
              name: 'RespuestaTutor',
              schema: {
                type: 'object',
                properties: {
                  entendido: { type: 'string' },
                  respuesta: { type: 'string' },
                  palabra_silabas: { type: 'string' },
                  observacion_tecnica: { type: 'string' }
                },
                required: ['entendido', 'respuesta', 'palabra_silabas', 'observacion_tecnica']
              }
            }
          }
        ],
        generation_config: {
          temperature: 0.4
        }
      };

      const res = await fetch(ENDPOINT_GEMINI, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key
        },
        body: JSON.stringify(body)
      });

      if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        throw new Error('HTTP ' + res.status + (errTxt ? ' — ' + errTxt.slice(0, 300) : ''));
      }

      const data = await res.json();
      if (data.error) throw new Error(data.error.message || 'Error de la API');

      // La respuesta de Interactions devuelve un array `steps`[reference:6]
      const steps = data.steps;
      if (!Array.isArray(steps) || steps.length === 0) throw new Error('Respuesta sin steps');

      const modeloStep = steps.find(s => s.type === 'model_output');
      if (!modeloStep || !Array.isArray(modeloStep.content)) {
        throw new Error('No se encontró un paso model_output válido');
      }

      const salidaTexto = modeloStep.content.map(c => c.text || '').join('').trim();
      if (!salidaTexto) throw new Error('Respuesta vacía del modelo');

      // Puede venir con markdown a pesar del response_format
      const limpioJson = salidaTexto.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();

      let resultado;
      try {
        resultado = JSON.parse(limpioJson);
      } catch (_) {
        const m = limpioJson.match(/\{[\s\S]*\}/);
        if (!m) throw new Error('El modelo no devolvió JSON válido');
        resultado = JSON.parse(m[0]);
      }

      mostrarResultado(resultado);

    } catch (error) {
      console.error(error);
      setTexto('estado', 'Error: ' + (error && error.message ? error.message : String(error)));
    }
  };
}

// -----------------------------------------------------------------------------
// 7. RESULTADO Y VALIDACIÓN (sin cambios)
// -----------------------------------------------------------------------------
function mostrarResultado(res) {
  if (!res || typeof res !== 'object') { setTexto('estado', 'Respuesta inválida.'); return; }

  const entendido      = (res.entendido || '').toString();
  const respuesta      = (res.respuesta || '').toString();
  const palabraSilabas = (res.palabra_silabas || '').toString();
  const observacion    = (res.observacion_tecnica || '').toString();

  setTexto('estado', entendido ? 'Entendí: "' + entendido + '"' : 'No pude entender con claridad.');
  const respEl = $('respuestaIA'); if (respEl) respEl.innerText = respuesta;

  const caja = $('cajaSilabas');
  if (palabraSilabas.trim() !== '' && numeroIntento === 1) {
    palabraEnPractica = palabraSilabas.toUpperCase();
    window.palabraEnPractica = palabraEnPractica;
    setTexto('textoSilabas', palabraEnPractica);
    setTexto('tagIntento', 'Intento 1 de 2');
    if (caja) caja.style.display = 'block';
  } else {
    if (caja) caja.style.display = 'none';
    palabraEnPractica = ''; window.palabraEnPractica = '';
    numeroIntento = 1;     window.numeroIntento = 1;
  }

  setVisible('filaValidacion', true);
  if (respuesta) hablarTexto(respuesta);

  window.ultimaInteraccion = {
    fecha: new Date().toLocaleDateString(),
    nivel: nivel,
    entendido: entendido,
    palabra: palabraSilabas,
    nota: observacion,
    acierto: null
  };
}

function registrarValidacion(acierto) {
  acierto = !!acierto;
  if (window.ultimaInteraccion) {
    window.ultimaInteraccion.acierto = acierto;
    historial.push(window.ultimaInteraccion);
    try { localStorage.setItem('tutor_historial', JSON.stringify(historial)); } catch (_) {}

    if (acierto && window.ultimaInteraccion.palabra) {
      const limpio = window.ultimaInteraccion.palabra.replace(/-/g, '').toLowerCase();
      if (!glosarioAprendido.some(g => g.significado === limpio) && limpio.length > 2) {
        glosarioAprendido.push({ dijo: window.ultimaInteraccion.entendido, significado: limpio });
        try { localStorage.setItem('tutor_glosario_auto', JSON.stringify(glosarioAprendido)); } catch (_) {}
        sincronizarGlosario();
      }
    }
    verificarAscenso();
    window.ultimaInteraccion = null;
  }

  setVisible('filaValidacion', false);

  if (!acierto && palabraEnPractica !== '' && numeroIntento === 1) {
    numeroIntento = 2; window.numeroIntento = 2;
    setTexto('tagIntento', 'Intento 2 de 2 (último)');
    setTexto('estado', 'Toca el botón azul para el intento 2: ' + palabraEnPractica);
  } else {
    numeroIntento = 1; palabraEnPractica = '';
    window.numeroIntento = 1; window.palabraEnPractica = '';
    setVisible('cajaSilabas', false);
    setTexto('estado', acierto ? 'Guardado en progreso.' : 'Listo para continuar.');
  }
}

function verificarAscenso() {
  if (nivel >= 4) return;
  const req = NIVELES[nivel]; if (!req) return;
  const delNivel = historial.filter(h => h.nivel === nivel && h.acierto !== null);
  if (delNivel.length < req.meta) return;
  const recientes = delNivel.slice(-req.meta);
  const aciertos  = recientes.filter(h => h.acierto === true).length;
  if (Math.round((aciertos / req.meta) * 100) >= req.tasa) {
    nivel += 1; window.nivel = nivel;
    try { localStorage.setItem('tutor_nivel', String(nivel)); } catch (_) {}
    actualizarBadge();
    alert('¡Avance de nivel! Pasas al ' + (NIVELES[nivel]?.titulo || ('nivel ' + nivel)));
  }
}

function hablarTexto(texto) {
  try {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const voz = new SpeechSynthesisUtterance(texto);
    voz.lang = 'es-ES'; voz.rate = 0.95;
    window.speechSynthesis.speak(voz);
  } catch (_) {}
}