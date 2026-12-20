// Google Cast speakers and displays (Nest Audio, Nest Hub, Chromecast Audio,
// TVs with Chromecast built-in). Found with mDNS, controlled over the Cast v2
// protocol (TLS on port 8009, length-prefixed protobuf messages) using Google's
// Default Media Receiver. No npm packages.
//
// Cast devices fetch the music themselves from a URL, so only music with a
// plain http(s) stream works: your Jellyfin library. Apple Music reaches Sonos
// through Sonos's own Apple Music link and can't be sent to a Cast device.

import dgram from 'node:dgram';
import net from 'node:net';
import tls from 'node:tls';
import { EventEmitter } from 'node:events';

const MEDIA_RECEIVER = 'CC1AD845';
const NS = {
  conn: 'urn:x-cast:com.google.cast.tp.connection',
  beat: 'urn:x-cast:com.google.cast.tp.heartbeat',
  recv: 'urn:x-cast:com.google.cast.receiver',
  media: 'urn:x-cast:com.google.cast.media',
};

// ---------- protobuf CastMessage ----------
function varint(n) {
  const out = [];
  while (n > 127) { out.push((n & 127) | 128); n >>>= 7; }
  out.push(n);
  return Buffer.from(out);
}
function field(no, wire, value) {
  const key = varint((no << 3) | wire);
  if (wire === 0) return Buffer.concat([key, varint(value)]);
  const b = Buffer.from(value, 'utf8');
  return Buffer.concat([key, varint(b.length), b]);
}
export function encodeMessage({ source = 'sender-0', destination = 'receiver-0', namespace, data }) {
  const body = Buffer.concat([
    field(1, 0, 0), field(2, 2, source), field(3, 2, destination), field(4, 2, namespace),
    field(5, 0, 0), field(6, 2, JSON.stringify(data)),
  ]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  return Buffer.concat([len, body]);
}
export function decodeMessage(buf) {
  const out = {};
  let i = 0;
  const readVarint = () => {
    let n = 0; let shift = 0; let b;
    do { b = buf[i++]; n |= (b & 127) << shift; shift += 7; } while (b & 128);
    return n >>> 0;
  };
  while (i < buf.length) {
    const key = readVarint();
    const no = key >> 3; const wire = key & 7;
    if (wire === 0) { readVarint(); continue; }
    if (wire !== 2) break;
    const len = readVarint();
    const val = buf.subarray(i, i + len); i += len;
    if (no === 2) out.source = val.toString('utf8');
    else if (no === 3) out.destination = val.toString('utf8');
    else if (no === 4) out.namespace = val.toString('utf8');
    else if (no === 6) { try { out.data = JSON.parse(val.toString('utf8')) || {}; } catch { out.data = {}; } }
  }
  return out;
}

// ---------- mDNS discovery ----------
function dnsQuery(name) {
  const header = Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
  const labels = Buffer.concat([...name.split('.').map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])), Buffer.from([0])]);
  return Buffer.concat([header, labels, Buffer.from([0, 12, 0, 1])]); // PTR, IN
}
function readName(buf, off) {
  const labels = [];
  let jumped = false; let end = off; let guard = 0;
  while (guard++ < 64) {
    const len = buf[off];
    if (len === undefined) break;
    if ((len & 0xc0) === 0xc0) {
      if (!jumped) end = off + 2;
      off = ((len & 0x3f) << 8) | buf[off + 1];
      jumped = true;
      continue;
    }
    if (len === 0) { if (!jumped) end = off + 1; break; }
    labels.push(buf.subarray(off + 1, off + 1 + len).toString('utf8'));
    off += len + 1;
  }
  return { name: labels.join('.'), end };
}
export function parseDns(buf) {
  const counts = [4, 6, 8, 10].map((o) => buf.readUInt16BE(o));
  let off = 12;
  for (let q = 0; q < counts[0]; q++) off = readName(buf, off).end + 4;
  const records = [];
  const total = counts[1] + counts[2] + counts[3];
  for (let r = 0; r < total && off < buf.length; r++) {
    const { name, end } = readName(buf, off);
    const type = buf.readUInt16BE(end);
    const len = buf.readUInt16BE(end + 8);
    const data = end + 10;
    const rec = { name, type };
    if (type === 12) rec.target = readName(buf, data).name;
    else if (type === 33) { rec.port = buf.readUInt16BE(data + 4); rec.target = readName(buf, data + 6).name; }
    else if (type === 1) rec.ip = [...buf.subarray(data, data + 4)].join('.');
    else if (type === 16) {
      rec.txt = {};
      let p = data;
      while (p < data + len) {
        const l = buf[p];
        const s = buf.subarray(p + 1, p + 1 + l).toString('utf8');
        const eq = s.indexOf('=');
        if (eq > 0) rec.txt[s.slice(0, eq)] = s.slice(eq + 1);
        p += l + 1;
      }
    }
    records.push(rec);
    off = data + len;
  }
  return records;
}
export function discoverCast(timeoutMs = 3000) {
  return new Promise((resolve) => {
    const found = new Map();
    const records = [];
    let sock;
    try { sock = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch { return resolve([]); }
    sock.on('error', () => {});
    sock.on('message', (msg, rinfo) => {
      try { for (const r of parseDns(msg)) records.push({ ...r, from: rinfo.address }); } catch {}
    });
    sock.bind(0, () => {
      const q = dnsQuery('_googlecast._tcp.local');
      sock.send(q, 5353, '224.0.0.251');
      setTimeout(() => sock.send(q, 5353, '224.0.0.251'), 800);
    });
    setTimeout(() => {
      try { sock.close(); } catch {}
      for (const ptr of records.filter((r) => r.type === 12 && r.name === '_googlecast._tcp.local')) {
        const inst = ptr.target;
        const srv = records.find((r) => r.type === 33 && r.name === inst);
        const txt = records.find((r) => r.type === 16 && r.name === inst)?.txt || {};
        const a = srv && records.find((r) => r.type === 1 && r.name === srv.target);
        const host = a?.ip || ptr.from;
        const id = txt.id || inst;
        if (txt.md === 'Google Cast Group') continue; // speaker groups made in Google Home: skip, they're virtual
        found.set(id, { id, name: txt.fn || inst.split('._googlecast')[0], model: txt.md || 'Google Cast', host, port: srv?.port || 8009 });
      }
      resolve([...found.values()]);
    }, timeoutMs);
  });
}

// ---------- one Cast device ----------
class CastDevice extends EventEmitter {
  constructor(info, { secure = true, log } = {}) {
    super();
    Object.assign(this, info);
    this.secure = secure;
    this.log = log || console;
    this.reqId = 1;
    this.waiting = new Map();
    this.volume = 0; this.mute = false;
    this.media = null; this.session = null; this.transport = null; this.app = null;
    this.online = true;
    this.queue = [];
  }

  connect() {
    if (this.connecting) return this.connecting;
    this.connecting = new Promise((resolve, reject) => {
      const opts = { host: this.host, port: this.port };
      const sock = this.secure ? tls.connect({ ...opts, rejectUnauthorized: false }) : net.connect(opts);
      const ready = this.secure ? 'secureConnect' : 'connect';
      const t = setTimeout(() => { sock.destroy(); reject(new Error(`${this.name} didn't answer`)); }, 5000);
      let buf = Buffer.alloc(0);
      sock.on(ready, () => {
        clearTimeout(t);
        this.sock = sock;
        this.send(NS.conn, { type: 'CONNECT' });
        this.beat = setInterval(() => this.send(NS.beat, { type: 'PING' }), 5000);
        this.online = true;
        resolve(this);
      });
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        while (buf.length >= 4) {
          const len = buf.readUInt32BE(0);
          if (buf.length < 4 + len) break;
          const msg = decodeMessage(buf.subarray(4, 4 + len));
          buf = buf.subarray(4 + len);
          try { this.onMessage({ ...msg, data: msg.data && typeof msg.data === 'object' ? msg.data : {} }); } catch (e) { this.log.warn?.(`cast ${this.name}: ${e.message}`); }
        }
      });
      const drop = () => {
        clearTimeout(t); clearInterval(this.beat);
        this.sock = null; this.connecting = null; this.transport = null;
        for (const w of this.waiting.values()) w.reject(new Error(`Lost connection to ${this.name}`));
        this.waiting.clear();
      };
      sock.on('error', (e) => { drop(); reject(e); });
      sock.on('close', drop);
    });
    return this.connecting;
  }

  send(namespace, data, destination = 'receiver-0') {
    this.sock?.write(encodeMessage({ namespace, data, destination }));
  }

  async request(namespace, data, destination = 'receiver-0') {
    await this.connect();
    const requestId = this.reqId++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiting.delete(requestId); reject(new Error(`${this.name} took too long to answer`)); }, 8000);
      this.waiting.set(requestId, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this.send(namespace, { ...data, requestId }, destination);
    });
  }

  onMessage({ namespace, data = {}, source }) {
    if (namespace === NS.beat && data.type === 'PING') return this.send(NS.beat, { type: 'PONG' }, source);
    if (namespace === NS.recv && data.type === 'RECEIVER_STATUS') {
      const st = data.status || {};
      if (st.volume) { this.volume = Math.round((st.volume.level ?? 0) * 100); this.mute = !!st.volume.muted; }
      this.app = (st.applications || [])[0] || null;
      if (!this.app || this.app.appId !== MEDIA_RECEIVER) { this.transport = null; this.media = null; this.session = null; }
      this.emit('change');
    }
    if (namespace === NS.media && data.type === 'MEDIA_STATUS') {
      const m = (data.status || [])[0];
      if (m) { this.media = { ...(this.media || {}), ...m, media: m.media || this.media?.media }; this.session = m.mediaSessionId; this.mediaAt = Date.now(); }
      else { this.media = null; this.session = null; }
      this.emit('change');
    }
    if (data.type === 'LOAD_FAILED' || data.type === 'INVALID_REQUEST' || data.type === 'LAUNCH_ERROR') {
      const w = this.waiting.get(data.requestId);
      if (w) { this.waiting.delete(data.requestId); return w.reject(new Error(`${this.name} couldn't play this (${data.reason || data.type})`)); }
    }
    const w = data.requestId && this.waiting.get(data.requestId);
    if (w) { this.waiting.delete(data.requestId); w.resolve(data); }
  }

  async refresh() {
    try {
      await this.request(NS.recv, { type: 'GET_STATUS' });
      if (this.app?.appId === MEDIA_RECEIVER) {
        await this.join();
        await this.request(NS.media, { type: 'GET_STATUS' }, this.transport);
      }
      this.online = true;
    } catch {
      this.online = false;
    }
  }

  async join() {
    if (this.transport && this.app?.transportId === this.transport) return;
    this.transport = this.app.transportId;
    this.send(NS.conn, { type: 'CONNECT' }, this.transport);
  }

  async launch() {
    await this.request(NS.recv, { type: 'GET_STATUS' });
    if (this.app?.appId !== MEDIA_RECEIVER) {
      await this.request(NS.recv, { type: 'LAUNCH', appId: MEDIA_RECEIVER });
      for (let i = 0; i < 20 && this.app?.appId !== MEDIA_RECEIVER; i++) {
        await new Promise((r) => setTimeout(r, 250));
        await this.request(NS.recv, { type: 'GET_STATUS' });
      }
      if (this.app?.appId !== MEDIA_RECEIVER) throw new Error(`${this.name} didn't start its music player`);
    }
    await this.join();
  }

  async load(items, start = 0) {
    await this.launch();
    this.queue = items;
    const toItem = (t) => ({
      autoplay: true, preloadTime: 10,
      media: {
        contentId: t.url, contentType: t.mime || 'audio/mpeg', streamType: 'BUFFERED', duration: t.duration || undefined,
        metadata: { metadataType: 3, title: t.title, artist: t.artist, albumName: t.album, images: t.art ? [{ url: t.art }] : [] },
      },
    });
    await this.request(NS.media, {
      type: 'QUEUE_LOAD', items: items.slice(0, 200).map(toItem), startIndex: Math.min(start, items.length - 1), repeatMode: 'REPEAT_OFF',
    }, this.transport);
  }

  async control(action, value) {
    if (action === 'volume') return this.request(NS.recv, { type: 'SET_VOLUME', volume: { level: Math.max(0, Math.min(1, value / 100)) } });
    if (action === 'mute') return this.request(NS.recv, { type: 'SET_VOLUME', volume: { muted: !!value } });
    if (!this.session) {
      if (action === 'play' || action === 'toggle') throw new Error(`Nothing is loaded on ${this.name}. Pick some music first.`);
      return;
    }
    const m = (type, extra = {}) => this.request(NS.media, { type, mediaSessionId: this.session, ...extra }, this.transport);
    const playing = this.media?.playerState === 'PLAYING' || this.media?.playerState === 'BUFFERING';
    if (action === 'toggle') return m(playing ? 'PAUSE' : 'PLAY');
    if (action === 'play') return m('PLAY');
    if (action === 'pause') return m('PAUSE');
    if (action === 'stop') return m('STOP');
    if (action === 'next') return m('QUEUE_UPDATE', { jump: 1 });
    if (action === 'previous') return (this.position() > 4 ? m('SEEK', { currentTime: 0 }) : m('QUEUE_UPDATE', { jump: -1 }));
    if (action === 'seek') return m('SEEK', { currentTime: Number(value) || 0 });
    throw new Error(`${this.name} can't ${action}`);
  }

  position() {
    const m = this.media;
    if (!m) return 0;
    const base = m.currentTime || 0;
    return m.playerState === 'PLAYING' ? base + (Date.now() - (this.mediaAt || Date.now())) / 1000 : base;
  }

  snapshot() {
    const m = this.media;
    const md = m?.media?.metadata || {};
    const state = !m ? 'STOPPED' : m.playerState === 'PLAYING' ? 'PLAYING' : m.playerState === 'BUFFERING' ? 'TRANSITIONING' : m.playerState === 'PAUSED' ? 'PAUSED_PLAYBACK' : 'STOPPED';
    const id = `cast:${this.id}`;
    return {
      id, coordinator: id, name: this.name, members: [id], cast: true, model: this.model, online: this.online,
      volume: this.volume, mute: this.mute,
      now: {
        state, title: md.title || '', artist: md.artist || '', album: md.albumName || '', station: '',
        art: md.images?.[0]?.url || '', position: Math.round(this.position()), duration: Math.round(m?.media?.duration || 0),
        trackNumber: 0, queueLength: this.queue.length, source: m ? 'queue' : 'none', service: m ? 'jellyfin' : '',
        shuffle: false, repeat: 'off', canSeek: !!m?.media?.duration, updated: Date.now(),
      },
    };
  }
}

// ---------- all Cast devices ----------
export class CastManager extends EventEmitter {
  constructor({ hosts = [], log, secure = process.env.CAST_TLS !== 'false', discoverMs = 3000 } = {}) {
    super();
    this.log = log || console;
    this.devices = new Map();
    this.hosts = hosts;
    this.secure = secure;
    this.discoverMs = discoverMs;
  }

  add(info) {
    if (this.devices.has(info.id)) { Object.assign(this.devices.get(info.id), { host: info.host, port: info.port, name: info.name }); return; }
    const d = new CastDevice(info, { secure: this.secure, log: this.log });
    d.on('change', () => this.emit('change'));
    this.devices.set(info.id, d);
  }

  async discover() {
    const found = await discoverCast(this.discoverMs).catch(() => []);
    found.forEach((f) => this.add(f));
    // Manually listed devices ("host" or "host:port"), named after a status check.
    for (const h of this.hosts) {
      const [host, port] = h.split(':');
      const id = `manual-${host}-${port || 8009}`;
      if (![...this.devices.values()].some((d) => d.host === host && String(d.port) === String(port || 8009))) {
        let name = `Google device ${host}`;
        try {
          const r = await fetch(`http://${host}:8008/setup/eureka_info?params=name`, { signal: AbortSignal.timeout(2000) });
          if (r.ok) name = (await r.json()).name || name;
        } catch {}
        this.add({ id, name, model: 'Google Cast', host, port: Number(port) || 8009 });
      }
    }
    await Promise.all([...this.devices.values()].map((d) => d.refresh()));
    this.emit('change');
    return this.list();
  }

  start(intervalMs = 60000) {
    this.discover().catch(() => {});
    this.timer = setInterval(() => this.discover().catch(() => {}), intervalMs);
    this.timer.unref?.();
  }

  list() { return [...this.devices.values()].map((d) => d.snapshot()).sort((a, b) => a.name.localeCompare(b.name)); }

  device(groupId) {
    const d = this.devices.get(String(groupId).replace(/^cast:/, ''));
    if (!d) throw Object.assign(new Error('That Google device is no longer on the network'), { status: 404 });
    return d;
  }

  static isCast(groupId) { return String(groupId || '').startsWith('cast:'); }
}
