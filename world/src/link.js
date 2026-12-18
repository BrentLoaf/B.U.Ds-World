// The room's connection to B.U.D's core (his brain and body run there, not in this page).
// If the core isn't reachable the room still works, but B.U.D just sleeps.
export function createLink() {
  const L = {
    connected: false, ws: null, info: null, phase: { phase: 'offline', text: 'Looking for B.U.D…', frac: 0 },
    state: null, motor: null, paused: false, handlers: {}, everConnected: false,
  };
  const on = (t, f) => { (L.handlers[t] ||= []).push(f); };
  const emit = (t, m) => { for (const f of L.handlers[t] || []) f(m); };
  L.on = on;

  let retry = 500;
  function connect() {
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    let ws;
    try { ws = new WebSocket(url); } catch { return setTimeout(connect, retry); }
    ws.binaryType = 'arraybuffer';
    L.ws = ws;
    ws.onopen = () => { L.connected = true; L.everConnected = true; retry = 500; emit('open'); };
    ws.onclose = () => {
      const was = L.connected;
      L.connected = false; L.ws = null;
      L.phase = { phase: 'offline', text: L.everConnected ? 'Lost touch with B.U.D. Reconnecting…' : 'B.U.D\'s brain isn\'t running', frac: 0 };
      if (was) emit('close');
      emit('phase', L.phase);
      retry = Math.min(5000, retry * 1.6);
      setTimeout(connect, retry);
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') { emit('bin', new Uint8Array(e.data)); return; }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      switch (m.t) {
        case 'info': L.info = m; break;
        case 'phase': L.phase = m; break;
        case 'state': L.state = m; L.paused = m.paused; break;
        case 'motor': L.motor = m; break;
        case 'pause': L.paused = m.paused; break;
        case 'reload': location.reload(); return;
      }
      emit(m.t, m);
    };
  }
  connect();

  L.send = (m) => { if (L.connected && L.ws.bufferedAmount < 4e6) L.ws.send(JSON.stringify(m)); };
  L.sendBin = (buf) => { if (L.connected && L.ws.bufferedAmount < 4e6) L.ws.send(buf); };
  L.live = () => L.connected && L.phase.phase === 'live' && !L.paused;
  return L;
}
