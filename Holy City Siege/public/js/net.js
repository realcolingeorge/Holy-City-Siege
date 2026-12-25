// WebSocket client for online play, with automatic reconnect.
export class Net {
  // url: the game server's /ws (this computer, or the Cloudflare Worker for the website version)
  constructor(onMsg, onStatus, url) { this.onMsg = onMsg; this.onStatus = onStatus; this.url = url || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`; this.retry = 0; this.closed = false; }
  connect(hello) { this.hello = hello; this.closed = false; this.open(); }
  open() {
    const h = this.hello(); // the room code goes in the address too, so Cloudflare can route to the right room
    const ws = (this.ws = new WebSocket(`${this.url}?${h.code ? 'room=' + encodeURIComponent(h.code) : 'create=1'}`));
    ws.onopen = () => { this.retry = 0; ws.send(JSON.stringify(h)); this.onStatus?.('online'); clearInterval(this.hb); this.hb = setInterval(() => this.send({ t: 'ping' }), 30000); };
    ws.onmessage = (e) => { try { const m = JSON.parse(e.data); if (m.t !== 'pong') this.onMsg(m); } catch (err) { console.error(err); } };
    ws.onclose = () => { if (this.ws === ws) clearInterval(this.hb); if (this.closed || this.ws !== ws) return; this.onStatus?.('reconnecting'); setTimeout(() => !this.closed && this.open(), Math.min(8000, 400 * 2 ** this.retry++)); };
  }
  send(m) { if (this.ws?.readyState === 1) { this.ws.send(JSON.stringify(m)); return true; } return false; }
  close() { this.closed = true; try { this.send({ t: 'leave' }); this.ws?.close(); } catch { /* closed */ } }
}
// remembered per browser so a closed tab or a refresh can retake the same seat
export const session = {
  get: () => { try { return JSON.parse(localStorage.getItem('hcs-online') || 'null'); } catch { return null; } },
  set: (v) => localStorage.setItem('hcs-online', JSON.stringify(v)),
  clear: () => localStorage.removeItem('hcs-online'),
};
