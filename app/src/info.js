// "About" information for artists and albums, plus large album art for the
// Immersive View. Sources, best first: Last.fm (if an API key is set),
// Wikipedia, Jellyfin's own notes, and Apple's catalogue for high-res art.

const WIKI = process.env.WIKI_BASE || 'https://en.wikipedia.org';
const SEARCH_BASE = process.env.APPLE_SEARCH_BASE || 'https://itunes.apple.com';

async function wiki(title) {
  const res = await fetch(`${WIKI}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`, {
    headers: { 'User-Agent': 'MusicBox/1.0 (home Sonos controller)' },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return null;
  const j = await res.json();
  if (j.type === 'disambiguation' || !j.extract) return null;
  return { title: j.title, text: j.extract, url: j.content_urls?.desktop?.page || '', description: j.description || '' };
}

const MUSIC_WORDS = /(album|band|singer|musician|rapper|group|duo|composer|songwriter|DJ|producer|record|music|EP|soundtrack|orchestra)/i;

async function wikiFirst(titles) {
  for (const t of titles) {
    try {
      const w = await wiki(t);
      if (w && (MUSIC_WORDS.test(w.description) || MUSIC_WORDS.test(w.text.slice(0, 300)))) return w;
    } catch {}
  }
  return null;
}

export class Info {
  constructor({ lastfm, getConfig, log = console }) {
    this.lastfm = lastfm;
    this.getConfig = getConfig;
    this.log = log;
    this.cache = new Map();
  }

  async cached(key, fn) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.t < 6 * 3600e3) return hit.v;
    const v = await fn();
    this.cache.set(key, { v, t: Date.now() });
    if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value);
    return v;
  }

  artist(name) {
    return this.cached(`artist:${name.toLowerCase()}`, async () => {
      const out = { name, bio: '', tags: [], similar: [], listeners: 0, source: '', url: '' };
      try {
        const lf = await this.lastfm.artistInfo(name);
        if (lf && lf.bio) Object.assign(out, lf, { source: 'Last.fm' });
        else if (lf) Object.assign(out, { tags: lf.tags, similar: lf.similar, listeners: lf.listeners, plays: lf.plays, url: lf.url });
      } catch (e) { this.log.debug?.(`last.fm artist: ${e.message}`); }
      if (!out.bio) {
        const w = await wikiFirst([name, `${name} (band)`, `${name} (musician)`, `${name} (singer)`, `${name} (rapper)`]);
        if (w) Object.assign(out, { bio: w.text, url: w.url, source: 'Wikipedia' });
      }
      return out;
    });
  }

  album(artist, album) {
    return this.cached(`album:${artist.toLowerCase()}|${album.toLowerCase()}`, async () => {
      const out = { artist, album, bio: '', tags: [], source: '', url: '', art: '', released: '' };
      const clean = album.replace(/\s*[([](deluxe|remaster|expanded|anniversary|special|bonus)[^)\]]*[)\]]/gi, '').trim();
      try {
        const lf = await this.lastfm.albumInfo(artist, clean);
        if (lf) Object.assign(out, { tags: lf.tags, listeners: lf.listeners, plays: lf.plays, url: lf.url, bio: lf.bio, source: lf.bio ? 'Last.fm' : '', art: lf.art });
      } catch (e) { this.log.debug?.(`last.fm album: ${e.message}`); }
      if (!out.bio) {
        const w = await wikiFirst([`${clean} (${artist} album)`, `${clean} (album)`, clean]);
        if (w && w.text.toLowerCase().includes(artist.toLowerCase().split(' ')[0])) Object.assign(out, { bio: w.text, url: w.url, source: 'Wikipedia' });
      }
      try {
        const hr = await this.hiresArt(artist, clean);
        if (hr.art) out.art = hr.art;
        if (hr.released) out.released = hr.released;
      } catch {}
      return out;
    });
  }

  // Large cover from Apple's catalogue (1500px), used by the Immersive View.
  hiresArt(artist, album) {
    return this.cached(`art:${artist.toLowerCase()}|${album.toLowerCase()}`, async () => {
      const country = (this.getConfig().appleCountry || 'GB').toLowerCase();
      const qs = new URLSearchParams({ term: `${artist} ${album}`, entity: 'album', media: 'music', limit: '5', country });
      const res = await fetch(`${SEARCH_BASE}/search?${qs}`, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) return {};
      const rows = (await res.json()).results || [];
      const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const hit = rows.find((r) => norm(r.collectionName).startsWith(norm(album)) && norm(r.artistName).includes(norm(artist).slice(0, 6)))
        || rows.find((r) => norm(r.artistName).includes(norm(artist).slice(0, 6)));
      if (!hit) return {};
      return { art: hit.artworkUrl100.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, '/1500x1500bb.jpg'), released: (hit.releaseDate || '').slice(0, 10) };
    });
  }
}
