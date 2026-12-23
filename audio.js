// Mesa de audio: monitor en auriculares, vúmetros y buffer de recepción.
// El micrófono se captura una vez y se duplica: una pista se envía y la otra
// alimenta el monitor y el vúmetro, que siguen activos aunque se corte el envío.
"use strict";
const Mesa = (() => {
  const MIN = -60;
  const vol = { mic: 0, ret: 1 };
  let ctx = null, captura = null, envio = null, canales = {}, receptor = null, buffer = 0, cuadro = 0, previo = 0;

  // Curva cuadrática: el mando resulta más natural al oído. 100 % = nivel original.
  const ganancia = pct => (pct / 100) ** 2;

  function contexto() {
    ctx = ctx || new AudioContext({ latencyHint: "interactive" });
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    return ctx;
  }

  function conectar(nombre, stream, idVu) {
    quitar(nombre);
    const c = contexto();
    const fuente = c.createMediaStreamSource(stream), medidor = c.createAnalyser(), salida = c.createGain();
    medidor.fftSize = 2048;
    salida.gain.value = vol[nombre];
    fuente.connect(medidor);              // se mide antes del volumen: refleja la señal real
    fuente.connect(salida).connect(c.destination);
    canales[nombre] = { fuente, medidor, salida, datos: new Float32Array(2048), nivel: MIN, pico: MIN, hasta: 0, el: document.getElementById(idVu) };
    if (!cuadro) { previo = performance.now(); cuadro = requestAnimationFrame(pintar); }
  }
  function quitar(nombre) {
    const k = canales[nombre];
    if (!k) return;
    k.fuente.disconnect(); k.salida.disconnect();
    dibujar(k, MIN, MIN);
    delete canales[nombre];
  }

  function dibujar(k, nivel, pico) {
    const x = db => Math.max(0, Math.min(100, (db - MIN) / -MIN * 100));
    k.el.firstElementChild.style.clipPath = `inset(0 ${100 - x(nivel)}% 0 0)`;
    k.el.lastElementChild.style.left = x(pico) + "%";
    k.el.setAttribute("aria-valuenow", Math.round(Math.max(MIN, Math.min(0, nivel))));
  }
  // Medidor de pico: subida inmediata, caída de 24 dB/s y retención de 1,5 s.
  function pintar(t) {
    const dt = Math.max(0, t - previo) / 1000; previo = t;
    for (const k of Object.values(canales)) {
      k.medidor.getFloatTimeDomainData(k.datos);
      let max = 0;
      for (const v of k.datos) { const a = Math.abs(v); if (a > max) max = a; }
      const db = max > 0 ? Math.max(MIN, 20 * Math.log10(max)) : MIN;
      k.nivel = Math.max(db, k.nivel - 24 * dt);
      if (db >= k.pico) { k.pico = db; k.hasta = t + 1500; }
      else if (t > k.hasta) k.pico = Math.max(k.nivel, k.pico - 24 * dt);
      dibujar(k, k.nivel, k.pico);
    }
    cuadro = Object.keys(canales).length ? requestAnimationFrame(pintar) : 0;
  }

  function aplicarBuffer() {
    if (!receptor) return;
    try {
      if ("jitterBufferTarget" in receptor) receptor.jitterBufferTarget = buffer || null;
      else if ("playoutDelayHint" in receptor) receptor.playoutDelayHint = buffer ? buffer / 1000 : null;
    } catch {}
  }

  return {
    contexto,
    bufferDisponible: typeof RTCRtpReceiver !== "undefined" &&
      ("jitterBufferTarget" in RTCRtpReceiver.prototype || "playoutDelayHint" in RTCRtpReceiver.prototype),
    async abrirMicro(procesado) {
      this.cerrar();
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: procesado, noiseSuppression: procesado, autoGainControl: procesado, channelCount: 1 }, video: false
      });
      captura = s;
      envio = new MediaStream(s.getAudioTracks().map(p => p.clone()));
      conectar("mic", s, "vuMic");
      return envio;
    },
    retorno(stream, r) { receptor = r; aplicarBuffer(); conectar("ret", stream, "vuRet"); },
    volumen(nombre, pct) {
      vol[nombre] = ganancia(pct);
      if (canales[nombre]) canales[nombre].salida.gain.setTargetAtTime(vol[nombre], ctx.currentTime, 0.015);
    },
    buffer(ms) { buffer = ms; aplicarBuffer(); },
    cerrar() {
      quitar("mic"); quitar("ret");
      [captura, envio].forEach(s => s?.getTracks().forEach(p => p.stop()));
      captura = envio = receptor = null;
    }
  };
})();
