'use strict';

var MODELO_GEMINI = 'gemini-flash-latest';
var ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/' + MODELO_GEMINI + ':generateContent';

var mediaRecorder = null;
var audioChunks = [];
var grabando = false;
var tipoAudioReal = 'audio/webm';

function setTexto(id, t) {
  var el = document.getElementById(id);
  if (el) el.innerText = t;
}

function setVisible(id, v) {
  var el = document.getElementById(id);
  if (!el) return;
  el.style.display = v ? (id === 'filaValidacion' ? 'flex' : 'block') : 'none';
}

async function alternarGrabacion() {
  var key = (localStorage.getItem('gemini_key') || '').trim();
  if (!key) {
    alert('Ingresa tu clave API en Ajustes.');
    if (typeof abrirConfig === 'function') abrirConfig();
    return;
  }
  var btn = document.getElementById('btnHablar');
  if (!btn) return;

  try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}

  if (!grabando) {
    try {
      var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder = new MediaRecorder(stream);
      tipoAudioReal = (mediaRecorder.mimeType || 'audio/webm').split(';')[0];
      audioChunks = [];
      mediaRecorder.ondataavailable = function (e) {
        if (e.data && e.data.size > 0) audioChunks.push(e.data);
      };
      mediaRecorder.onstop = procesarAudio;
      mediaRecorder.start();
      grabando = true;
      btn.classList.add('grabando');
      btn.innerText = 'DETENER Y ENVIAR';
      setTexto('estado', 'Escuchando...');
      setVisible('filaValidacion', false);
    } catch (err) {
      alert('Error microfono: ' + err.message);
    }
  } else {
    try {
      mediaRecorder.stop();
      mediaRecorder.stream.getTracks().forEach(function (t) { t.stop(); });
    } catch (e) {}
    grabando = false;
    btn.classList.remove('grabando');
    btn.innerText = 'TOCAR PARA HABLAR';
    setTexto('estado', 'Analizando audio...');
  }
}

async function procesarAudio() {
  if (!audioChunks.length) {
    setTexto('estado', 'No se capturo audio.');
    return;
  }
  var blob = new Blob(audioChunks, { type: tipoAudioReal });
  var reader = new FileReader();
  reader.readAsDataURL(blob);
  reader.onloadend = async function () {
    var b64 = (reader.result || '').toString().split(',')[1] || '';
    if (!b64) {
      setTexto('estado', 'Error leyendo audio.');
      return;
    }
    var key = (localStorage.getItem('gemini_key') || '').trim();
    var prompt = 'Eres tutor en espanol para usuario con disartria. Devuelve SOLO JSON valido sin markdown, con estas claves exactas: {"entendido":"","respuesta":"","palabra_silabas":"","observacion_tecnica":""}';

    try {
      var res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key
        },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: prompt },
              { inline_data: { mime_type: tipoAudioReal, data: b64 } }
            ]
          }]
        })
      });
      if (!res.ok) {
        var t = await res.text();
        throw new Error('HTTP ' + res.status + ': ' + t.slice(0, 250));
      }
      var data = await res.json();
      if (data.error) throw new Error(data.error.message || 'Error API');
      var cand = data.candidates && data.candidates[0];
      if (!cand) throw new Error('Sin candidates');
      var parts = cand.content && cand.content.parts;
      if (!parts || !parts.length) throw new Error('Sin parts');
      var texto = '';
      for (var i = 0; i < parts.length; i++) texto += parts[i].text || '';
      texto = texto.trim();
      if (!texto) throw new Error('Respuesta vacia');
      var json = texto.replace(/^```json/i, '').replace(/^```/, '').replace(/```$/, '').trim();
      var r;
      try {
        r = JSON.parse(json);
      } catch (e) {
        var m = json.match(/\{[\s\S]*\}/);
        if (!m) throw new Error('JSON invalido: ' + texto.slice(0, 120));
        r = JSON.parse(m[0]);
      }
      mostrarResultado(r);
    } catch (e) {
      setTexto('estado', 'Error: ' + e.message);
    }
  };
}

function mostrarResultado(res) {
  setTexto('estado', 'Entendi: "' + (res.entendido || '') + '"');
  var rEl = document.getElementById('respuestaIA');
  if (rEl) rEl.innerText = res.respuesta || '';

  var caja = document.getElementById('cajaSilabas');
  if (res.palabra_silabas && res.palabra_silabas.trim() && numeroIntento === 1) {
    palabraEnPractica = res.palabra_silabas.toUpperCase();
    setTexto('textoSilabas', palabraEnPractica);
    setTexto('tagIntento', 'Intento 1 de 2');
    if (caja) caja.style.display = 'block';
  } else {
    if (caja) caja.style.display = 'none';
    palabraEnPractica = '';
    numeroIntento = 1;
  }

  setVisible('filaValidacion', true);
  if (res.respuesta) hablarTexto(res.respuesta);

  window.ultimaInteraccion = {
    fecha: new Date().toLocaleDateString(),
    nivel: nivel,
    entendido: res.entendido || '',
    palabra: res.palabra_silabas || '',
    nota: res.observacion_tecnica || '',
    acierto: null
  };
}

function registrarValidacion(acierto) {
  if (window.ultimaInteraccion) {
    window.ultimaInteraccion.acierto = !!acierto;
    historial.push(window.ultimaInteraccion);
    try { localStorage.setItem('tutor_historial', JSON.stringify(historial)); } catch (e) {}
    window.ultimaInteraccion = null;
  }

  setVisible('filaValidacion', false);

  if (!acierto && palabraEnPractica && numeroIntento === 1) {
    numeroIntento = 2;
    setTexto('tagIntento', 'Intento 2 de 2');
    setTexto('estado', 'Intenta de nuevo: ' + palabraEnPractica);
  } else {
    numeroIntento = 1;
    palabraEnPractica = '';
    setVisible('cajaSilabas', false);
    setTexto('estado', 'Listo para continuar.');
  }
}

function hablarTexto(t) {
  try {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(t);
    u.lang = 'es-ES';
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  } catch (e) {}
}------------------------------------------------------------------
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