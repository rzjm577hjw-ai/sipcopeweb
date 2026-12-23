"use strict";
const $ = id => document.getElementById(id);
const CFG = Object.assign({ servidor: "", dominio: "", stun: "", opusKbps: 128, opusConstante: true }, window.SIP_CONFIG);
const TECLAS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
const TEXTOS = ["servidor", "dominio", "usuario", "authUser", "nombre", "stun"];
const CASILLAS = ["soloOpus", "procesado"];
const MANDOS = ["volMic", "volRet", "buffer"];
const ALMACEN = "cliente-sip-2";

let ua = null, sesion = null, reloj = null, inicio = 0, anterior = null, registrado = false, abriendo = false;

/* ---------- Preferencias (la contraseña nunca se guarda) ---------- */
function cargar() {
  let g = {};
  try { g = JSON.parse(localStorage.getItem(ALMACEN)) || {}; } catch {}
  TEXTOS.forEach(k => { $(k).value = g[k] ?? CFG[k] ?? ""; });
  CASILLAS.forEach(k => { if (k in g) $(k).checked = g[k]; });
  MANDOS.forEach(k => { if (k in g) $(k).value = g[k]; });
}
function guardar() {
  const g = {};
  TEXTOS.forEach(k => { g[k] = $(k).value.trim(); });
  CASILLAS.forEach(k => { g[k] = $(k).checked; });
  MANDOS.forEach(k => { g[k] = Number($(k).value); });
  try { localStorage.setItem(ALMACEN, JSON.stringify(g)); } catch {}
}

/* ---------- Interfaz ---------- */
function estado(texto, tipo) { $("estado").textContent = texto; $("estado").dataset.tipo = tipo; }
function aviso(texto) { $("aviso").textContent = texto || ""; $("aviso").hidden = !texto; }
function pantalla(id) { ["acceso", "marcador", "llamada"].forEach(x => { $(x).hidden = x !== id; }); }
function teclado(caja, accion) {
  TECLAS.forEach(t => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = t;
    b.addEventListener("click", () => accion(t));
    caja.append(b);
  });
}

/* ---------- Timbre y tono de llamada ---------- */
let ctx = null, repeticion = null;
function prepararSonido() {
  try { ctx = Mesa.contexto(); } catch {}
}
function pitido(frecuencia, duracion) {
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
  o.frequency.value = frecuencia;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.12, t + 0.02);
  g.gain.setValueAtTime(0.12, t + duracion - 0.02);
  g.gain.linearRampToValueAtTime(0, t + duracion);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + duracion);
}
function sonar(entrante) {
  callar();
  const toca = () => {
    if (entrante) { pitido(880, 0.4); navigator.vibrate?.([400, 200]); } else pitido(425, 1.5);
  };
  toca();
  repeticion = setInterval(toca, entrante ? 1500 : 4500);
}
function callar() { clearInterval(repeticion); repeticion = null; navigator.vibrate?.(0); }

/* ---------- Conexión y registro ---------- */
$("acceso").addEventListener("submit", e => {
  e.preventDefault();
  aviso("");
  const servidor = $("servidor").value.trim(), dominio = $("dominio").value.trim(), usuario = $("usuario").value.trim();
  if (!/^wss:\/\//i.test(servidor) && !/^ws:\/\/localhost[:/]/i.test(servidor)) {
    return aviso("La dirección del servidor debe empezar por wss://");
  }
  guardar();
  prepararSonido();
  try {
    ua = new JsSIP.UA({
      sockets: [new JsSIP.WebSocketInterface(servidor)],
      uri: `sip:${usuario}@${dominio}`,
      password: $("clave").value,
      authorization_user: $("authUser").value.trim() || usuario,
      display_name: $("nombre").value.trim() || undefined,
      register_expires: 300,
      session_timers: false,
      connection_recovery_min_interval: 2,
      connection_recovery_max_interval: 30
    });
  } catch (err) {
    return aviso("Revisa el servidor, el dominio y el usuario: " + err.message);
  }
  const propio = ua;
  const mio = f => (...a) => { if (ua === propio) f(...a); };
  ua.on("connecting", mio(() => estado("Conectando…", "espera")));
  ua.on("connected", mio(() => estado("Registrando…", "espera")));
  ua.on("disconnected", mio(d => {
    registrado = false;
    estado("Reconectando…", "error");
    if (d?.error) aviso("No hay conexión con el servidor. Se reintenta automáticamente. Comprueba la dirección, el puerto y el certificado.");
  }));
  ua.on("registered", mio(() => {
    registrado = true;
    aviso("");
    estado(`Conectado: ${usuario}`, "ok");
    if (!sesion) pantalla("marcador");
  }));
  ua.on("unregistered", mio(() => { registrado = false; estado("Sin registrar", "error"); }));
  ua.on("registrationFailed", mio(d => {
    registrado = false;
    const codigo = d.response?.status_code;
    if ([401, 403, 404, 407].includes(codigo)) {
      desconectar();
      aviso(`El servidor ha rechazado el acceso (${codigo}). Revisa el usuario y la contraseña.`);
    } else {
      estado("Error de registro", "error");
      aviso(`No se ha podido registrar: ${codigo || d.cause}.`);
    }
  }));
  ua.on("newRTCSession", mio(({ session, originator, request }) => nuevaSesion(session, originator, request)));
  ua.start();
});

function desconectar() {
  const u = ua;
  ua = null; registrado = false;
  u?.stop();
  finalizar();
  pantalla("acceso");
  estado("Sin conectar", "off");
}
$("salir").addEventListener("click", () => { aviso(""); desconectar(); $("clave").value = ""; });

/* ---------- Llamadas ---------- */
const SIN_MICRO = "No se puede usar el micrófono. Revisa el permiso del navegador y que haya uno conectado.";
function opciones(mediaStream) {
  const stun = $("stun").value.trim();
  return {
    mediaStream,
    mediaConstraints: { audio: true, video: false },
    pcConfig: { iceServers: stun ? [{ urls: stun }] : [] }
  };
}

async function llamar() {
  if (abriendo || sesion) return;
  const destino = $("destino").value.trim();
  if (!destino) return $("destino").focus();
  if (!registrado) return aviso("Todavía no hay conexión con el servidor.");
  aviso("");
  prepararSonido();
  const uri = /^sips?:|@/i.test(destino) ? destino : destino.replace(/[\s().-]/g, "").replaceAll("#", "%23");
  abriendo = true;
  let micro;
  try { micro = await Mesa.abrirMicro($("procesado").checked); }
  catch { return aviso(SIN_MICRO); }
  finally { abriendo = false; }
  // Mientras se pedía permiso pudo entrar una llamada o perderse la conexión.
  if (sesion || !ua || !registrado) { if (!sesion) Mesa.cerrar(); return; }
  try { ua.call(uri, opciones(micro)); } catch { Mesa.cerrar(); aviso("El número o la dirección no es válido."); }
}
$("llamar").addEventListener("click", llamar);
$("destino").addEventListener("keydown", e => { if (e.key === "Enter") llamar(); });

function nuevaSesion(s, origen, request) {
  const entrante = origen === "remote";
  if (sesion || (entrante && abriendo)) { if (entrante) s.terminate({ status_code: 486, reason_phrase: "Busy Here" }); return; }
  if (entrante && $("soloOpus").checked && request.body && !/a=rtpmap:\d+ opus\//i.test(request.body)) {
    s.terminate({ status_code: 488, reason_phrase: "Not Acceptable Here" });
    return aviso("Se ha rechazado una llamada entrante que no admitía Opus.");
  }
  sesion = s;
  aviso("");
  $("con").textContent = s.remote_identity.display_name || decodeURIComponent(s.remote_identity.uri.user || "") || s.remote_identity.uri.host;
  $("fase").textContent = entrante ? "Llamada entrante" : "Llamando…";
  $("tiempo").hidden = true;
  $("responder").hidden = !entrante;
  $("colgar").textContent = entrante ? "Rechazar" : "Colgar";
  pantalla("llamada");
  if (entrante) sonar(true);

  const audio = pc => pc.addEventListener("track", e => {
    // El elemento, silenciado, solo mantiene activa la pista; el sonido sale por la mesa.
    const retorno = new MediaStream([e.track]);
    $("remoto").srcObject = retorno;
    $("remoto").play().catch(() => {});
    Mesa.retorno(retorno, e.receiver);
  });
  if (s.connection) audio(s.connection); else s.on("peerconnection", e => audio(e.peerconnection));

  s.on("sdp", e => {
    e.sdp = ajustarOpus(e.sdp, { kbps: CFG.opusKbps, constante: CFG.opusConstante, soloOpus: $("soloOpus").checked });
  });
  // No esperar indefinidamente a que termine la búsqueda de rutas de red.
  let limite = null;
  s.on("icecandidate", e => { if (!limite) limite = setTimeout(() => e.ready(), 1500); });
  s.on("progress", () => {
    if (!entrante && sesion === s) { $("fase").textContent = "Sonando…"; if (!repeticion) sonar(false); }
  });
  s.on("accepted", callar);
  s.on("confirmed", () => { if (sesion === s) establecida(); });
  s.on("ended", () => { if (sesion === s) finalizar(); });
  s.on("failed", d => { if (sesion === s) { finalizar(); aviso(motivo(d, entrante)); } });
}

function establecida() {
  callar();
  $("fase").textContent = "En llamada";
  $("colgar").textContent = "Colgar";
  $("responder").hidden = true;
  ["tiempo", "mesa", "medidas", "silencio", "verTonos"].forEach(x => { $(x).hidden = false; });
  inicio = Date.now(); anterior = null;
  clearInterval(reloj);
  reloj = setInterval(tic, 1000);
}

function finalizar() {
  callar();
  clearInterval(reloj);
  Mesa.cerrar();
  sesion = null; anterior = null;
  $("remoto").srcObject = null;
  ["mesa", "medidas", "tonos", "silencio", "verTonos", "responder"].forEach(x => { $(x).hidden = true; });
  ["codec", "envio", "recepcion", "perdida", "bufferReal"].forEach(x => { $(x).textContent = "–"; });
  $("tiempo").textContent = "00:00";
  $("silencio").textContent = "Dejar de enviar audio";
  $("silencio").setAttribute("aria-pressed", "false");
  $("verTonos").setAttribute("aria-expanded", "false");
  if (ua) pantalla("marcador");
}

function motivo(d, entrante) {
  const codigo = d.message?.status_code, C = JsSIP.C.causes;
  if (d.cause === C.USER_DENIED_MEDIA_ACCESS) return SIN_MICRO;
  if (d.cause === C.CANCELED) return entrante ? "Llamada perdida." : "";
  if (d.originator === "local" && d.cause === C.REJECTED) return "";
  return ({
    403: "El servidor no permite esta llamada.", 404: "El número no existe.", 408: "Sin respuesta.",
    480: "No disponible.", 486: "Está ocupado.", 488: "El otro extremo no admite el audio ofrecido.",
    603: "Llamada rechazada."
  })[codigo] || `La llamada no se ha podido completar (${codigo || d.cause}).`;
}

$("responder").addEventListener("click", async () => {
  const s = sesion;
  if (!s) return;
  prepararSonido(); callar();
  $("responder").hidden = true;
  $("fase").textContent = "Conectando…";
  let micro;
  try { micro = await Mesa.abrirMicro($("procesado").checked); }
  catch {
    if (sesion === s) { s.terminate({ status_code: 480 }); aviso(SIN_MICRO); }
    return;
  }
  if (sesion !== s) { if (!sesion) Mesa.cerrar(); return; }
  s.answer(opciones(micro));
});
$("colgar").addEventListener("click", () => {
  if (!sesion) return;
  try { sesion.terminate(); } catch { finalizar(); }
});
$("silencio").addEventListener("click", () => {
  if (!sesion) return;
  const activo = !sesion.isMuted().audio;
  activo ? sesion.mute({ audio: true }) : sesion.unmute({ audio: true });
  $("silencio").setAttribute("aria-pressed", String(activo));
  $("silencio").textContent = activo ? "Reanudar envío de audio" : "Dejar de enviar audio";
  $("fase").textContent = activo ? "En llamada, sin enviar audio" : "En llamada";
});
$("verTonos").addEventListener("click", () => {
  $("tonos").hidden = !$("tonos").hidden;
  $("verTonos").setAttribute("aria-expanded", String(!$("tonos").hidden));
});
document.addEventListener("click", () => { if (sesion) prepararSonido(); });

/* ---------- Monitor y buffer ---------- */
function mandos() {
  const b = Number($("buffer").value);
  $("volMicTxt").textContent = $("volMic").value + " %";
  $("volRetTxt").textContent = $("volRet").value + " %";
  $("bufferTxt").textContent = !Mesa.bufferDisponible ? "No disponible en este navegador" : b ? b + " ms" : "Automático";
  Mesa.volumen("mic", Number($("volMic").value));
  Mesa.volumen("ret", Number($("volRet").value));
  Mesa.buffer(b);
}
MANDOS.forEach(k => {
  $(k).addEventListener("input", mandos);
  $(k).addEventListener("change", guardar);
});
$("buffer").disabled = !Mesa.bufferDisponible;

/* ---------- Medidas reales de la llamada ---------- */
async function tic() {
  const s = Math.floor((Date.now() - inicio) / 1000), dos = n => String(n).padStart(2, "0");
  $("tiempo").textContent = (s >= 3600 ? Math.floor(s / 3600) + ":" : "") + dos(Math.floor(s / 60) % 60) + ":" + dos(s % 60);
  const pc = sesion?.connection;
  if (!pc) return;
  const datos = await pc.getStats();
  if (sesion?.connection !== pc) return;
  let sal, ent;
  datos.forEach(r => {
    if (r.type === "outbound-rtp" && r.kind === "audio") sal = r;
    if (r.type === "inbound-rtp" && r.kind === "audio") ent = r;
  });
  const codec = datos.get(sal?.codecId);
  if (codec) $("codec").textContent = codec.mimeType.replace("audio/", "").replace(/^opus$/i, "Opus");
  const kbps = (a, b, k) => a && b && b.timestamp > a.timestamp ? Math.round((b[k] - a[k]) * 8 / (b.timestamp - a.timestamp)) + " kbit/s" : "–";
  if (anterior) {
    $("envio").textContent = kbps(anterior.sal, sal, "bytesSent");
    $("recepcion").textContent = kbps(anterior.ent, ent, "bytesReceived");
  }
  if (ent) {
    const total = ent.packetsReceived + ent.packetsLost;
    $("perdida").textContent = (total > 0 ? Math.max(0, ent.packetsLost) * 100 / total : 0).toFixed(1).replace(".", ",") + " %";
  }
  const n = ent && anterior?.ent ? ent.jitterBufferEmittedCount - anterior.ent.jitterBufferEmittedCount : 0;
  if (n > 0) $("bufferReal").textContent = Math.round((ent.jitterBufferDelay - anterior.ent.jitterBufferDelay) / n * 1000) + " ms";
  anterior = { sal, ent };
}

/* ---------- Arranque ---------- */
teclado($("teclas"), t => { $("destino").value += t; });
teclado($("tonos"), t => {
  sesion?.sendDTMF(t, { transportType: JsSIP.C.DTMF_TRANSPORT.RFC2833 });
  pitido(700, 0.12);
});
window.addEventListener("beforeunload", e => { if (sesion) e.preventDefault(); });
window.addEventListener("pagehide", () => ua?.stop());
window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
cargar();
mandos();
if (!window.RTCPeerConnection || !navigator.mediaDevices) aviso("Este navegador no puede hacer llamadas aquí. Abre la página por https:// en un navegador actual.");
