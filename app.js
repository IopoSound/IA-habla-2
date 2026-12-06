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
}