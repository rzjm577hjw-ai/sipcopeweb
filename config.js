// Valores por defecto de la pantalla de conexión.
// Este archivo es PÚBLICO en GitHub Pages: nunca pongas aquí contraseñas.
window.SIP_CONFIG = {
  servidor: "wss://sip.cope.es",  // añade el puerto si no es el 443, p. ej. "wss://sip.cope.es:8443"
  dominio: "sip.cope.es",
  stun: "",              // opcional, p. ej. "stun:stun.tuempresa.com:3478"
  opusKbps: 128,         // bitrate de Opus mono en kbit/s
  opusConstante: true    // true = siempre 128; false = variable, baja en los silencios
};
