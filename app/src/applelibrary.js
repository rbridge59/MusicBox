// Your own Apple Music library (playlists and albums) through Apple's
// MusicKit API. Needs a MusicKit key from an Apple Developer account
// (Team ID, Key ID and the .p8 private key) and a one-off "Sign in with
// Apple Music" in the app, which gives a Music User Token.
//
// Sonos plays the songs through the Apple Music account it already has, so
// library tracks are turned into catalogue song ids. Songs you uploaded
// yourself that aren't in Apple's catalogue have no catalogue id and are
// skipped.

import crypto from 'node:crypto';

const api = () => process.env.APPLE_MUSIC_API_BASE || 'https://api.music.apple.com';
const RETRIES = 5;
const RETRY_MS = Number(process.env.APPLE_RETRY_MS || 300);
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

function artwork(a, size = 600) {
  const url = a?.url || '';
  return url ? url.replace('{w}', size).replace('{h}', size).replace('{f}', 'jpg') : '';
}

export class AppleLibrary {
  constructor(getConfig) {
    this.getConfig = getConfig;
    this.dev = null;
  }

  get configured() {
    const c = this.getConfig();
    return !!(c.appleTeamId && c.appleKeyId && c.appleKey);
  }

  get signedIn() { return this.configured && !!this.getConfig().appleUserToken; }

  status() {
    return { configured: this.configured, signedIn: this.signedIn };
  }

  // Developer token: an ES256 JWT signed with the MusicKit key, valid 12 hours.
  developerToken() {
    const c = this.getConfig();
    if (!this.configured) throw Object.assign(new Error('Add your MusicKit key in Settings first'), { status: 400 });
    const fingerprint = `${c.appleTeamId}:${c.appleKeyId}:${c.appleKey.length}`;
    const now = Math.floor(Date.now() / 1000);
    if (this.dev && this.dev.fingerprint === fingerprint && this.dev.exp - now > 3600) return this.dev.token;
    const exp = now + 12 * 3600;
    const header = b64url(JSON.stringify({ alg: 'ES256', kid: c.appleKeyId.trim() }));
    const payload = b64url(JSON.stringify({ iss: c.appleTeamId.trim(), iat: now, exp }));
    let key;
    try { key = crypto.createPrivateKey(normalisePem(c.appleKey)); } catch {
      throw Object.assign(new Error("That MusicKit key doesn't look right. Paste the whole .p8 file, including the BEGIN and END lines."), { status: 400 });
    }
    const sig = crypto.sign('sha256', Buffer.from(`${header}.${payload}`), { key, dsaEncoding: 'ieee-p1363' });
    const token = `${header}.${payload}.${b64url(sig)}`;
    this.dev = { token, exp, fingerprint };
    return token;
  }

  async call(path) {
    const c = this.getConfig();
    if (!this.signedIn) throw Object.assign(new Error('Sign in with Apple Music in Settings first'), { status: 400 });
    // Apple sometimes refuses a valid request (401/403, especially while a new
    // key is still spreading across its servers) and then accepts the same one
    // a moment later, so try a few times before telling the user.
    let res;
    for (let attempt = 0; ; attempt++) {
      res = await fetch(api() + path, {
        headers: { Authorization: `Bearer ${this.developerToken()}`, 'Music-User-Token': c.appleUserToken },
        signal: AbortSignal.timeout(10000),
      });
      const retryable = [401, 403, 429, 500, 502, 503, 504].includes(res.status);
      if (!retryable || attempt >= RETRIES) break;
      await res.arrayBuffer().catch(() => {});
      await new Promise((r) => setTimeout(r, RETRY_MS * (attempt + 1)));
    }
    if (res.status === 401 || res.status === 403) {
      // A real refusal comes with Apple's JSON errors; an empty body is Apple's
      // gateway turning the request away, which passes on its own.
      const text = await res.text().catch(() => '');
      if (!text.trim() || text.trim() === '{}') {
        throw Object.assign(new Error('Apple Music is busy right now. Try again in a moment.'), { status: 503 });
      }
      throw Object.assign(new Error('Apple Music sign-in has expired or the key was refused. Sign in again in Settings.'), { status: 401 });
    }
    if (!res.ok) throw new Error(`Apple Music library request failed (${res.status})`);
    return res.json();
  }

  // Follow "next" links up to a limit.
  async all(path, max = 500) {
    const out = [];
    let next = path;
    while (next && out.length < max) {
      const page = await this.call(next);
      out.push(...(page.data || []));
      next = page.next ? page.next + (page.next.includes('limit=') ? '' : `${page.next.includes('?') ? '&' : '?'}limit=100`) : null;
    }
    return out;
  }

  async playlists() {
    const rows = await this.all('/v1/me/library/playlists?limit=100');
    return rows.map((p) => ({
      type: 'playlist', source: 'applelib', id: p.id, title: p.attributes?.name || 'Playlist',
      subtitle: 'Your playlist', art: artwork(p.attributes?.artwork),
    }));
  }

  async albums() {
    const rows = await this.all('/v1/me/library/albums?limit=100', 1000);
    const albums = rows.map((a) => ({
      type: 'album', source: 'applelib', id: a.id, title: a.attributes?.name || 'Album', artist: a.attributes?.artistName || '',
      art: artwork(a.attributes?.artwork), released: a.attributes?.releaseDate || '', year: (a.attributes?.releaseDate || '').slice(0, 4),
    }));
    // Newest release first, like the rest of the app.
    albums.sort((x, y) => (y.released || '').localeCompare(x.released || ''));
    return albums;
  }

  track(t, i) {
    const a = t.attributes || {};
    const catalogId = a.playParams?.catalogId || (a.playParams?.id && !String(a.playParams.id).startsWith('i.') ? a.playParams.id : '');
    return {
      type: 'song', source: 'apple', id: catalogId || '', libraryId: t.id, playable: !!catalogId,
      title: a.name || 'Track', artist: a.artistName || '', album: a.albumName || '', number: a.trackNumber || i + 1,
      art: artwork(a.artwork, 300), duration: Math.round((a.durationInMillis || 0) / 1000),
    };
  }

  async playlist(id) {
    const head = (await this.call(`/v1/me/library/playlists/${encodeURIComponent(id)}`)).data?.[0];
    const tracks = (await this.all(`/v1/me/library/playlists/${encodeURIComponent(id)}/tracks?limit=100`, 1000)).map((t, i) => this.track(t, i));
    return {
      type: 'playlist', source: 'applelib', id, title: head?.attributes?.name || 'Playlist', subtitle: 'Your playlist',
      art: artwork(head?.attributes?.artwork) || tracks.find((t) => t.art)?.art || '',
      items: tracks.filter((t) => t.playable), skipped: tracks.filter((t) => !t.playable).length,
    };
  }

  async album(id) {
    const head = (await this.call(`/v1/me/library/albums/${encodeURIComponent(id)}`)).data?.[0];
    const tracks = (await this.all(`/v1/me/library/albums/${encodeURIComponent(id)}/tracks?limit=100`)).map((t, i) => this.track(t, i));
    const a = head?.attributes || {};
    return {
      type: 'album', source: 'applelib', id, title: a.name || 'Album', artist: a.artistName || '',
      art: artwork(a.artwork), released: a.releaseDate || '', year: (a.releaseDate || '').slice(0, 4),
      items: tracks.filter((t) => t.playable), skipped: tracks.filter((t) => !t.playable).length,
    };
  }

  async tracksFor(type, id) {
    const r = type === 'album' ? await this.album(id) : await this.playlist(id);
    return r.items;
  }
}

// Accept the key with or without its BEGIN/END lines, and with lost line breaks.
export function normalisePem(text) {
  const body = String(text).replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  return `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
}
