// Last.fm scrobbling, done by the server so it works whichever screen (or
// none) is open. Plays are followed on every Sonos room; a track is
// scrobbled once it has played for half its length or 4 minutes (Last.fm's
// rule). Scrobbles are written to disk first and retried until Last.fm
// accepts them, so nothing is lost if the internet or Last.fm is down.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const api = () => process.env.LASTFM_API_BASE || 'https://ws.audioscrobbler.com/2.0/';
const RETRYABLE = new Set([8, 11, 16, 29]); // temporary errors and rate limit

export class LastFm {
  constructor({ getConfig, saveConfig, dataDir, log = console }) {
    this.getConfig = getConfig;
    this.saveConfig = saveConfig;
    this.log = log;
    this.queueFile = path.join(dataDir, 'scrobble-queue.json');
    this.queue = [];
    try { this.queue = JSON.parse(fs.readFileSync(this.queueFile, 'utf8')); } catch {}
    this.plays = new Map(); // group id -> current play
    this.lastError = '';
    this.lastScrobble = null;
    this.recent = []; // keys scrobbled recently, to avoid doubles from rooms playing the same thing
    this.flushing = false;
    this.pendingToken = '';
    this.timer = setInterval(() => this.flush().catch(() => {}), 60000);
  }

  get apiKey() { return this.getConfig().lastfmApiKey || ''; }
  get secret() { return this.getConfig().lastfmSecret || ''; }
  get session() { return this.getConfig().lastfmSession || ''; }
  get enabled() { return !!(this.apiKey && this.secret && this.session) && this.getConfig().lastfmEnabled !== 'false'; }

  status() {
    return {
      configured: !!(this.apiKey && this.secret),
      connected: !!this.session,
      user: this.getConfig().lastfmUser || '',
      enabled: this.enabled,
      queued: this.queue.length,
      lastScrobble: this.lastScrobble,
      lastError: this.lastError,
      radio: this.getConfig().lastfmRadio === 'true',
    };
  }

  sign(params) {
    const base = Object.keys(params).filter((k) => k !== 'format' && k !== 'callback').sort()
      .map((k) => `${k}${params[k]}`).join('');
    return crypto.createHash('md5').update(base + this.secret, 'utf8').digest('hex');
  }

  async call(method, params = {}, { signed = false, post = false } = {}) {
    const p = { method, api_key: this.apiKey, ...params };
    if (signed) p.api_sig = this.sign(p);
    p.format = 'json';
    const body = new URLSearchParams(p).toString();
    const res = await fetch(post ? api() : `${api()}?${body}`, {
      method: post ? 'POST' : 'GET',
      headers: post ? { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'MusicBox/1.0' } : { 'User-Agent': 'MusicBox/1.0' },
      body: post ? body : undefined,
      signal: AbortSignal.timeout(10000),
    });
    let json = {};
    try { json = await res.json(); } catch {}
    if (json.error) throw Object.assign(new Error(json.message || `Last.fm error ${json.error}`), { lfmCode: json.error });
    if (!res.ok) throw Object.assign(new Error(`Last.fm HTTP ${res.status}`), { lfmCode: res.status >= 500 ? 16 : 0 });
    return json;
  }

  // ---- connecting an account (Last.fm web auth) ----
  async startAuth() {
    if (!this.apiKey || !this.secret) throw Object.assign(new Error('Add your Last.fm API key and shared secret first'), { status: 400 });
    const r = await this.call('auth.getToken', {}, { signed: true });
    this.pendingToken = r.token;
    return { url: `https://www.last.fm/api/auth/?api_key=${encodeURIComponent(this.apiKey)}&token=${encodeURIComponent(r.token)}` };
  }

  async finishAuth() {
    if (!this.pendingToken) throw Object.assign(new Error('Start connecting first'), { status: 400 });
    const r = await this.call('auth.getSession', { token: this.pendingToken }, { signed: true });
    this.pendingToken = '';
    this.saveConfig({ lastfmSession: r.session.key, lastfmUser: r.session.name, lastfmEnabled: 'true' });
    this.lastError = '';
    this.flush().catch(() => {});
    return { ok: true, user: r.session.name };
  }

  disconnect() {
    this.saveConfig({ lastfmSession: '', lastfmUser: '' });
  }

  // ---- following playback ----
  // Called with the Sonos snapshot every poll.
  observe(groups, now = Date.now()) {
    if (!this.enabled) { this.plays.clear(); return; }
    const radioOk = this.getConfig().lastfmRadio === 'true';
    const seen = new Set();
    for (const g of groups) {
      const n = g.now;
      seen.add(g.id);
      if (!n) continue;
      const music = n.source === 'queue' || n.source === 'stream' || (radioOk && n.source === 'radio');
      const artist = (n.artist || '').trim();
      const title = (n.title || '').trim();
      if (!music || !artist || !title || /^unknown artist$/i.test(artist)) { this.end(g.id); continue; }
      const key = `${artist}\u0000${title}\u0000${n.album || ''}`;
      let p = this.plays.get(g.id);
      const restarted = p && p.key === key && n.duration && n.position + 10 < p.lastPos && p.played > 30;
      if (!p || p.key !== key || restarted) {
        this.end(g.id);
        p = {
          key, artist, title, album: n.source === 'radio' ? '' : (n.album || ''), duration: n.duration || 0,
          started: Math.floor(now / 1000) - Math.floor(n.position && n.duration ? n.position : 0),
          played: 0, lastTick: now, lastPos: n.position, scrobbled: false, nowPlayingSent: false, radio: n.source === 'radio',
        };
        this.plays.set(g.id, p);
      }
      const playing = n.state === 'PLAYING';
      if (playing) p.played += Math.min(10, Math.max(0, (now - p.lastTick) / 1000));
      p.lastTick = now;
      p.lastPos = n.position;
      if (n.duration) p.duration = n.duration;
      if (playing && !p.nowPlayingSent) {
        p.nowPlayingSent = true;
        this.nowPlaying(p).catch(() => {});
      }
      const needed = p.duration > 30 ? Math.min(p.duration / 2, 240) : (p.radio ? 90 : Infinity);
      if (!p.scrobbled && p.played >= needed) {
        p.scrobbled = true;
        this.enqueue(p);
      }
    }
    for (const id of [...this.plays.keys()]) if (!seen.has(id)) this.end(id);
  }

  end(id) { this.plays.delete(id); }

  async nowPlaying(p) {
    const params = { artist: p.artist, track: p.title, sk: this.session };
    if (p.album) params.album = p.album;
    if (p.duration) params.duration = String(Math.round(p.duration));
    await this.call('track.updateNowPlaying', params, { signed: true, post: true });
  }

  enqueue(p) {
    const id = `${p.artist}|${p.title}`;
    const t = Math.floor(Date.now() / 1000);
    this.recent = this.recent.filter((r) => t - r.t < 600);
    // Two separate rooms playing the same song at the same time: one scrobble.
    if (this.recent.some((r) => r.id === id && Math.abs(r.started - p.started) < 60)) return;
    this.recent.push({ id, t, started: p.started });
    this.queue.push({ artist: p.artist, track: p.title, album: p.album, duration: Math.round(p.duration || 0), timestamp: p.started });
    this.persist();
    this.flush().catch(() => {});
  }

  persist() {
    try {
      fs.mkdirSync(path.dirname(this.queueFile), { recursive: true });
      fs.writeFileSync(`${this.queueFile}.tmp`, JSON.stringify(this.queue));
      fs.renameSync(`${this.queueFile}.tmp`, this.queueFile);
    } catch (e) { this.log.warn?.(`could not save scrobble queue: ${e.message}`); }
  }

  async flush() {
    if (this.flushing || !this.queue.length || !this.session || !this.apiKey) return;
    this.flushing = true;
    try {
      // Last.fm ignores scrobbles older than 14 days.
      const cutoff = Math.floor(Date.now() / 1000) - 13 * 86400;
      this.queue = this.queue.filter((s) => s.timestamp > cutoff);
      while (this.queue.length) {
        const batch = this.queue.slice(0, 50);
        const params = { sk: this.session };
        batch.forEach((s, i) => {
          params[`artist[${i}]`] = s.artist;
          params[`track[${i}]`] = s.track;
          params[`timestamp[${i}]`] = String(s.timestamp);
          if (s.album) params[`album[${i}]`] = s.album;
          if (s.duration) params[`duration[${i}]`] = String(s.duration);
        });
        let ok = true;
        try {
          await this.call('track.scrobble', params, { signed: true, post: true });
        } catch (e) {
          ok = false;
          this.lastError = e.message;
          if (e.lfmCode === 9) this.lastError = 'Last.fm session expired: reconnect in Settings';
          if (RETRYABLE.has(e.lfmCode) || e.lfmCode === 9 || !e.lfmCode) return; // keep, retry later
          this.log.warn?.(`dropping ${batch.length} scrobbles Last.fm rejected: ${e.message}`);
        }
        this.queue.splice(0, batch.length);
        this.persist();
        if (!ok) continue;
        this.lastError = '';
        const last = batch[batch.length - 1];
        this.lastScrobble = { artist: last.artist, track: last.track, at: Date.now() };
      }
    } finally {
      this.flushing = false;
    }
  }

  // ---- info for the artist/album pages (needs only the API key) ----
  async artistInfo(artist) {
    if (!this.apiKey) return null;
    const r = await this.call('artist.getInfo', { artist, autocorrect: '1', lang: 'en' });
    const a = r.artist || {};
    return {
      name: a.name, url: a.url, bio: cleanBio(a.bio?.content || a.bio?.summary || ''),
      tags: (a.tags?.tag || []).map((t) => t.name), listeners: Number(a.stats?.listeners) || 0,
      plays: Number(a.stats?.playcount) || 0, similar: (a.similar?.artist || []).map((s) => s.name),
    };
  }

  async albumInfo(artist, album) {
    if (!this.apiKey) return null;
    const r = await this.call('album.getInfo', { artist, album, autocorrect: '1', lang: 'en' });
    const a = r.album || {};
    const img = (a.image || []).map((i) => i['#text']).filter(Boolean).pop() || '';
    return {
      name: a.name, url: a.url, bio: cleanBio(a.wiki?.content || a.wiki?.summary || ''),
      tags: [].concat(a.tags?.tag || []).map((t) => t.name), listeners: Number(a.listeners) || 0,
      plays: Number(a.playcount) || 0, published: a.wiki?.published || '', art: img.replace(/\/\d+x\d+\//, '/'),
    };
  }
}

function cleanBio(s) {
  return String(s)
    .replace(/<a [^>]*>Read more on Last\.fm<\/a>\.?/gi, '')
    .replace(/User-contributed text is available under[\s\S]*$/i, '')
    .replace(/<[^>]+>/g, '')
    .trim();
}
