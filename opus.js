// Ajusta un SDP para usar Opus primero y al bitrate indicado.
// - En el SDP propio indica al otro extremo a cuánto debe enviarnos.
// - En el SDP remoto fija a cuánto codifica nuestro navegador.
(function (raiz) {
  function ajustarOpus(sdp, { kbps = 128, constante = true, soloOpus = false } = {}) {
    const lineas = sdp.split(/\r?\n/);
    const ini = lineas.findIndex(l => l.startsWith("m=audio"));
    if (ini < 0) return sdp;
    let fin = lineas.findIndex((l, i) => i > ini && l.startsWith("m="));
    if (fin < 0) fin = lineas.length;
    let audio = lineas.slice(ini, fin);

    const rtpmap = audio.map(l => /^a=rtpmap:(\d+) ([^/]+)\//i.exec(l)).filter(Boolean);
    const opus = rtpmap.filter(m => m[2].toLowerCase() === "opus").map(m => m[1]);
    if (!opus.length) return sdp;
    const dtmf = rtpmap.filter(m => m[2].toLowerCase() === "telephone-event").map(m => m[1]);

    const m = audio[0].split(" ");
    const todos = m.slice(3);
    let orden = [...opus, ...todos.filter(p => !opus.includes(p))];
    if (soloOpus) orden = orden.filter(p => opus.includes(p) || dtmf.includes(p));
    audio[0] = [...m.slice(0, 3), ...orden].join(" ");
    audio = audio.filter(l => {
      const x = /^a=(?:rtpmap|fmtp|rtcp-fb):(\d+) /.exec(l);
      return !x || orden.includes(x[1]);
    });

    for (const pt of opus) {
      const i = audio.findIndex(l => l.startsWith(`a=fmtp:${pt} `));
      const p = new Map();
      if (i >= 0) {
        audio[i].slice(audio[i].indexOf(" ") + 1).split(";").forEach(t => {
          const [k, v = ""] = t.trim().split("=");
          if (k) p.set(k, v);
        });
      }
      // Si el otro extremo ya declara un límite menor, se respeta.
      const previo = Number(p.get("maxaveragebitrate")) || Infinity;
      p.set("maxaveragebitrate", String(Math.min(previo, kbps * 1000)));
      p.set("useinbandfec", "1");
      p.set("usedtx", "0");
      p.set("stereo", "0");         // mono en recepción
      p.set("sprop-stereo", "0");   // mono en envío
      p.set("cbr", constante ? "1" : "0");
      const fmtp = `a=fmtp:${pt} ` + [...p].map(([k, v]) => (v ? `${k}=${v}` : k)).join(";");
      if (i >= 0) audio[i] = fmtp;
      else audio.splice(audio.findIndex(l => l.startsWith(`a=rtpmap:${pt} `)) + 1, 0, fmtp);
    }
    return [...lineas.slice(0, ini), ...audio, ...lineas.slice(fin)].join("\r\n");
  }
  raiz.ajustarOpus = ajustarOpus;
})(window);
