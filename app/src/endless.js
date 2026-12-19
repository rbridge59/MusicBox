// Endless Mix: when a room is about to run out of queue, add more music
// like what's playing. Similar tracks come from Last.fm when it's set up,
// otherwise from your own listening history; each one is then found in
// Jellyfin or Apple Music (preferring the source of the current track).

import fs from 'node:fs';
import path from 'node:path';
import { keyOf } from './history.js';

const norm = (s) => String(s || '').toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[^a-z0-9]/g, '');

export class EndlessMix {
  constructor({ sonos, apple, jellyfin, lastfm, history, dataDir, log = console }) {
    Object.assign(this, { sonos, apple, jellyfin, lastfm, history, log });
    this.file = path.join(dataDir, 'endless.json');
    this.on = new Set();
    try { this.on = new Set(JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch {}
    this.busy = new Set();
    this.cooldown = new Map();
    this.added = new Map(); // group -> Set of track keys added recently
  }

  enabled(id) { return this.on.has(id); }

  set(id, value) {
    if (value) this.on.add(id); else this.on.delete(id);
    try { fs.writeFileSync(this.file, JSON.stringify([...this.on])); } catch {}
    if (value) this.check().catch(() => {});
  }

  list() { return [...this.on]; }

  async check() {
    for (const g of this.sonos.groups) {
      if (!this.on.has(g.id) || this.busy.has(g.id)) continue;
      const n = this.sonos.status.get(g.id);
      if (!n || n.source !== 'queue' || !n.artist || !n.title) continue;
      if (n.queueLength && n.trackNumber < n.queueLength - 1) continue;
      if (Date.now() - (this.cooldown.get(g.id) || 0) < 60000) continue;
      this.busy.add(g.id);
      this.cooldown.set(g.id, Date.now());
      this.extend(g.id, n).catch((e) => this.log.warn?.(`endless mix: ${e.message}`)).finally(() => this.busy.delete(g.id));
    }
  }

  async candidates(n) {
    const out = [];
    if (this.lastfm.apiKey) {
      try {
        const r = await this.lastfm.call('track.getSimilar', { artist: n.artist, track: n.title, autocorrect: '1', limit: '40' });
        out.push(...(r.similartracks?.track || []).map((t) => ({ artist: t.artist?.name || '', title: t.name })));
      } catch {}
      if (out.length < 10) {
        try {
          const r = await this.lastfm.call('artist.getSimilar', { artist: n.artist, autocorrect: '1', limit: '8' });
          for (const a of (r.similarartists?.artist || []).slice(0, 6)) {
            try {
              const t = await this.lastfm.call('artist.getTopTracks', { artist: a.name, limit: '4' });
              out.push(...(t.toptracks?.track || []).map((x) => ({ artist: a.name, title: x.name })));
            } catch {}
          }
        } catch {}
      }
    }
    // From your own history: the same artist and artists you play alongside them.
    const plays = this.history.all();
    const near = new Set([n.artist.toLowerCase()]);
    for (const p of plays) {
      if (p.artist.toLowerCase() !== n.artist.toLowerCase()) continue;
      for (const q of plays) if (Math.abs(q.t - p.t) < 3600e3) near.add(q.artist.toLowerCase());
    }
    const fromHistory = this.history.ranked(plays.filter((p) => near.has(p.artist.toLowerCase())))
      .map((v) => ({ artist: v.entry.artist, title: v.entry.title, entry: v.entry }));
    out.push(...shuffle(fromHistory));
    return out;
  }

  async resolve(c, preferJellyfin) {
    if (c.entry?.uri) return { key: keyOf(c.entry), item: this.replayItem(c.entry) };
    const tryJf = async () => {
      if (!this.jellyfin.configured) return null;
      const r = await this.jellyfin.search(c.title);
      const hit = r.songs.find((s) => norm(s.title) === norm(c.title) && norm(s.artist).includes(norm(c.artist).slice(0, 5)));
      if (!hit) return null;
      const [t] = await this.jellyfin.tracksFor('song', hit.id);
      return t ? this.jellyfin.sonosItem(t) : null;
    };
    const tryApple = async () => {
      const r = await this.apple.searchSongs(`${c.artist} ${c.title}`, 5);
      const hit = r.find((s) => norm(s.title).startsWith(norm(c.title).slice(0, 12)) && norm(s.artist).includes(norm(c.artist).slice(0, 5)));
      if (!hit) return null;
      const account = await this.sonos.detectAppleAccount();
      return this.apple.sonosItem('song', hit.id, hit.title, account);
    };
    const order = preferJellyfin ? [tryJf, tryApple] : [tryApple, tryJf];
    for (const f of order) {
      try { const item = await f(); if (item) return { key: keyOf(c), item }; } catch {}
    }
    return null;
  }

  // Rebuild something Sonos can play from a history entry.
  replayItem(e) {
    const song = /^x-sonos-http:song%3a(\d+)\.mp4\?sid=204/.exec(e.uri);
    if (song) return this.apple.sonosItem('song', song[1], e.title, this.sonos.appleAccount);
    return { uri: e.uri, metadata: genericDidl(e) };
  }

  async extend(id, n, count = 5) {
    const recent = this.history.recentKeys(3 * 3600e3);
    const added = this.added.get(id) || new Set();
    this.added.set(id, added);
    const playingKey = keyOf(n);
    const seen = new Set();
    const items = [];
    for (const c of await this.candidates(n)) {
      if (items.length >= count) break;
      if (!c.artist || !c.title) continue;
      const k = keyOf(c);
      if (seen.has(k) || recent.has(k) || added.has(k) || k === playingKey) continue;
      seen.add(k);
      if (c.entry && !c.entry.uri) continue;
      if (c.entry && !/^(x-sonos-http:song%3a|https?:)/.test(c.entry.uri)) continue;
      const r = await this.resolve(c, n.service === 'Jellyfin');
      if (r) { items.push(r.item); added.add(r.key); }
    }
    if (added.size > 300) this.added.set(id, new Set([...added].slice(-150)));
    if (!items.length) { this.log.info?.(`endless mix: nothing new found for ${n.artist} – ${n.title}`); return 0; }
    await this.sonos.playItems(id, items, 'add');
    this.log.info?.(`endless mix: added ${items.length} tracks after ${n.artist} – ${n.title}`);
    return items.length;
  }
}

function shuffle(a) {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
}

const xe = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function genericDidl(e) {
  const mime = /\.flac/.test(e.uri) ? 'audio/flac' : /\.m4a|\.mp4/.test(e.uri) ? 'audio/mp4' : 'audio/mpeg';
  return '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
    + 'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
    + `<item id="musicbox-${Date.now()}" parentID="musicbox" restricted="true"><dc:title>${xe(e.title)}</dc:title><dc:creator>${xe(e.artist)}</dc:creator>`
    + `<upnp:album>${xe(e.album)}</upnp:album>${e.art && /^https?:/.test(e.art) ? `<upnp:albumArtURI>${xe(e.art)}</upnp:albumArtURI>` : ''}`
    + `<upnp:class>object.item.audioItem.musicTrack</upnp:class><res protocolInfo="http-get:*:${mime}:*">${xe(e.uri)}</res></item></DIDL-Lite>`;
}
