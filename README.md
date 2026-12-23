# Cliente SIP web

Cliente de llamadas de voz por navegador para Kamailio (SIP sobre WebSocket y WebRTC), con Opus mono a 128 kbit/s. Es una web estática: no hay que compilar nada.

## Publicar en GitHub Pages

1. Sube el contenido de esta carpeta a la raíz de un repositorio, con `index.html` en el primer nivel.
2. En **Settings > Pages**, elige **Deploy from a branch**, la rama `main` y la carpeta `/ (root)`.
3. Abre `https://TU-USUARIO.github.io/TU-REPOSITORIO/`.

La página y sus archivos son públicos. `config.js` ya trae `sip.cope.es`; revisa el puerto WSS. No pongas nunca contraseñas ahí. La contraseña no se guarda: se pide al conectar.

## Requisitos del servidor

- **WSS con certificado válido.** GitHub Pages usa HTTPS y el navegador bloquea `ws://` y los certificados autofirmados.
- **Módulos `tls`, `xhttp`, `websocket` y `nathelper`** en Kamailio, y `tcp_accept_no_cl=yes`.
- **RTPengine** si se llama a teléfonos SIP o troncales, o si los usuarios están detrás de NAT. Convierte entre WebRTC (DTLS-SRTP, ICE) y RTP.
- **Puertos abiertos:** el de WSS (TCP) y el rango UDP de RTPengine.

Fragmento orientativo, que hay que adaptar a vuestra configuración:

```
tcp_accept_no_cl=yes
listen=tls:IP_DEL_SERVIDOR:443

loadmodule "xhttp.so"
loadmodule "websocket.so"
loadmodule "nathelper.so"

event_route[xhttp:request] {
    if ($hdr(Upgrade) =~ "websocket" && $hdr(Connection) =~ "Upgrade" && $rm =~ "GET") {
        # Solo se admite la web publicada
        if ($hdr(Origin) != "https://TU-USUARIO.github.io") {
            xhttp_reply("403", "Forbidden", "", "");
            exit;
        }
        if (ws_handle_handshake()) exit;
    }
    xhttp_reply("404", "Not Found", "", "");
}
```

Los contactos de los navegadores terminan en `.invalid`, así que el enrutado debe usar `fix_nated_register()` al registrar, y `add_contact_alias()` y `handle_ruri_alias()` en los diálogos.

## Mesa de audio

- **Mi micrófono:** vúmetro y volumen de la propia voz en auriculares. Empieza a 0 % para evitar acoples con altavoces.
- **Retorno:** vúmetro y volumen de lo que llega del otro extremo. El vúmetro mide antes del volumen.
- **Buffer de recepción:** automático o de 20 a 2000 ms. Más buffer aguanta mejor una red inestable, pero añade retardo. "Buffer real" muestra el valor medido.
- **Dejar de enviar audio:** transmite silencio y mantiene la llamada. El vúmetro y el monitor propios siguen activos.
- **100 %** es el nivel original y 150 % sube unos 7 dB. Los ajustes se recuerdan en ese navegador.
- La cancelación de eco y ruido viene desactivada para no degradar el audio. Actívala si usas altavoces.
- Los vúmetros son de pico, en dB respecto al máximo digital (dBFS).

## Opus mono a 128 kbit/s

- Se configura en `config.js` con `opusKbps` y `opusConstante`.
- Son 128 kbit/s de audio en cada sentido. Con las cabeceras de red, calcula unos 150 kbit/s por sentido.
- Los dos extremos deben hablar Opus. Si desactivas "Permitir solo Opus", una llamada con G.711 va a 64 kbit/s.
- Si el otro extremo declara un límite menor, se respeta.
- **Permitir solo Opus** viene activado y rechaza las llamadas que no puedan usarlo.
- Durante la llamada se muestran el códec y el bitrate medidos.

## Limitaciones

- Solo recibe llamadas con la página abierta. En el móvil, el sistema puede suspenderla en segundo plano.
- Una llamada a la vez; no incluye espera, transferencia ni grabación.

## Archivos

| Archivo | Contenido |
|---|---|
| `config.js` | Valores por defecto |
| `opus.js` | Ajuste de Opus en el SDP |
| `audio.js` | Monitor, vúmetros, buffer y captura del micrófono |
| `app.js` | Registro, llamadas e interfaz |
| `vendor/jssip.min.js` | JsSIP 3.15.1, licencia MIT |
