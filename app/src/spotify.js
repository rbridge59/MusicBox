// Spotify: search, your playlists and saved albums through Spotify's Web API,
// played on Sonos through the Spotify account already linked in the Sonos app
// (service id 12, or 9 on older households). Sign-in uses Spotify's PKCE flow, so only a Client ID is
// needed (no client secret). The refresh token stays on the server.

import crypto from 'node:crypto';
import { escapeXml } from './xml.js';

const API = () => process.env.SPOTIFY_API_BASE || 'https://api.spotify.com';
const ACCOUNTS = () => process.env.SPOTIFY_ACCOUNTS_BASE || 'https://accounts.spotify.com';
const SCOPES = 'playlist-read-private playlist-read-collaborative user-library-read user-read-private';
// Sonos's Spotify service id is 9 on older (S1) households and 12 on newer
// ones; its account type is sid*256+7 (2311 or 3079). Both are learned from
// the household's own Spotify items when there are any.
const tokenFor = (sid) => { const t = Number(sid) * 256 + 7; return `SA_RINCON${t}_X_#Svc${t}-0-Token`; };
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });

const bestImage = (images) => (images || []).slice().sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url || '';
const artists = (list) => (list || []).map((a) => a.name).join(', ');

const mapAlbum = (a) => ({
  type: 'album', source: 'spotify', id: a.id, title: a.name, artist: artists(a.artists), art: bestImage(a.images),
  released: a.release_date || '', year: (a.release_date || '').slice(0, 4), tracks: a.total_tracks,
});
const mapTrack = (t, album) => ({
  type: 'song', source: 'spotify', id: t.id, title: t.name, artist: artists(t.artists),
  album: (album || t.album)?.name || '', albumId: (album || t.album)?.id || '', art: bestImage((album || t.album)?.images),
  duration: Math.round((t.duration_ms || 0) / 1000), number: t.track_number, explicit: !!t.explicit,
  playable: t.is_playable !== false && !t.is_local,
});
const mapPlaylist = (p) => ({
  type: 'playlist', source: 'spotify', id: p.id, title: p.name, art: bestImage(p.images),
  subtitle: p.owner?.display_name ? `By ${p.owner.display_name}` : 'Playlist',
});
const mapArtist = (a) => ({ type: 'artist', source: 'spotify', id: a.id, title: a.name, art: bestImage(a.images), subtitle: (a.genres || [])[0] || '' });

export class Spotify {
  constructor({ getConfig, saveConfig, log = console }) {
    this.getConfig = getConfig;
    this.saveConfig = saveConfig;
    this.log = log;
    this.access = null; // {token, exp}
    this.pending = new Map(); // state -> {verifier, redirect, at}
  }

  get clientId() { return (this.getConfig().spotifyClientId || '').trim(); }
  get configured() { return !!this.clientId; }
  get signedIn() { return this.configured && !!this.getConfig().spotifyRefreshToken; }
  status() { const c = this.getConfig(); return { configured: this.configured, signedIn: this.signedIn, user: c.spotifyUser || '', product: c.spotifyProduct || '' }; }

  redirectUri(origin) {
    const base = (this.getConfig().publicUrl || origin || '').replace(/\/+$/, '');
    return `${base}/api/spotify/callback`;
  }

  // Step 1: the browser goes to Spotify's sign-in page.
  login(origin) {
    if (!this.configured) throw fail('Add your Spotify Client ID in Settings first');
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(16));
    const redirect = this.redirectUri(origin);
    const now = Date.now();
    for (const [k, v] of this.pending) if (now - v.at > 600000) this.pending.delete(k);
    this.pending.set(state, { verifier, redirect, at: now });
    const qs = new URLSearchParams({
      client_id: this.clientId, response_type: 'code', redirect_uri: redirect, scope: SCOPES,
      code_challenge_method: 'S256', code_challenge: challenge, state,
    });
    return { url: `${ACCOUNTS()}/authorize?${qs}`, redirect };
  }

  // Step 2: Spotify sends the browser back with a code.
  async callback(code, state) {
    const p = this.pending.get(state || '');
    if (!p) throw fail('That Spotify sign-in link has expired. Try again from Settings.');
    this.pending.delete(state);
    const tok = await this.token({ grant_type: 'authorization_code', code, redirect_uri: p.redirect, code_verifier: p.verifier });
    if (!tok.refresh_token) throw fail('Spotify did not return a sign-in token', 424);
    this.saveConfig({ spotifyRefreshToken: tok.refresh_token });
    this.access = { token: tok.access_token, exp: Date.now() + (tok.expires_in || 3600) * 1000 };
    try {
      const me = await this.call('/v1/me');
      this.saveConfig({ spotifyUser: me.display_name || me.id || '', spotifyProduct: me.product || '' });
    } catch (e) { this.log.warn?.(`spotify: signed in, but reading the account failed: ${e.message}`); }
    return this.status();
  }

  signOut() {
    this.access = null;
    this.saveConfig({ spotifyRefreshToken: '', spotifyUser: '', spotifyProduct: '' });
    return this.status();
  }

  async token(params) {
    const res = await fetch(`${ACCOUNTS()}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.clientId, ...params }).toString(),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data.error === 'invalid_grant') {
        this.saveConfig({ spotifyRefreshToken: '' });
        throw fail('Spotify sign-in has expired. Sign in again in Settings.', 401);
      }
      throw fail(`Spotify sign-in failed: ${data.error_description || data.error || res.status}`, 424);
    }
    return data;
  }

  async accessToken() {
    if (!this.signedIn) throw fail('Sign in with Spotify in Settings first');
    if (this.access && this.access.exp - Date.now() > 60000) return this.access.token;
    const tok = await this.token({ grant_type: 'refresh_token', refresh_token: this.getConfig().spotifyRefreshToken });
    if (tok.refresh_token) this.saveConfig({ spotifyRefreshToken: tok.refresh_token }); // Spotify rotates it
    this.access = { token: tok.access_token, exp: Date.now() + (tok.expires_in || 3600) * 1000 };
    return this.access.token;
  }

  async call(path, retried = 0) {
    const res = await fetch(path.startsWith('http') ? path : API() + path, {
      headers: { Authorization: `Bearer ${await this.accessToken()}` },
      signal: AbortSignal.timeout(10000),
    });
    if (res.status === 401 && retried < 1) { this.access = null; return this.call(path, retried + 1); }
    if (res.status === 429 && retried < 2) {
      const wait = Math.min(5, Number(res.headers.get('retry-after')) || 1);
      await new Promise((r) => setTimeout(r, wait * 1000));
      return this.call(path, retried + 1);
    }
    if (res.status >= 500 && retried < 2) return this.call(path, retried + 1);
    if (!res.ok) {
      // Pass on Spotify's own reason (never the token) so it can be fixed.
      const why = await res.json().then((j) => j?.error?.message || j?.error_description || '').catch(() => '');
      this.log.warn?.(`spotify ${res.status} on ${path.split('?')[0].replace(/^https?:\/\/[^/]+/, '')}: ${why || 'no reason given'}`);
      if (res.status === 403) {
        throw fail(`Spotify refused this${why ? ` ("${why}")` : ''}. Spotify only lets personal apps work when the app's owner has Premium and the signed-in account is listed under the app's User Management.`, 424);
      }
      throw fail(`Spotify request failed (${res.status}${why ? `: ${why}` : ''})`, 424);
    }
    return res.json();
  }

  async all(path, max = 500) {
    const out = [];
    let next = path;
    while (next && out.length < max) {
      const page = await this.call(next);
      out.push(...(page.items || []));
      next = page.next || null;
    }
    return out;
  }

  get market() { return (this.getConfig().appleCountry || 'GB').toUpperCase(); }

  async home() {
    const [pl, al] = await Promise.allSettled([
      this.all('/v1/me/playlists?limit=50', 300),
      this.all('/v1/me/albums?limit=50', 1000),
    ]);
    if (pl.status === 'rejected' && al.status === 'rejected') throw pl.reason;
    const albums = (al.value || []).map((x) => mapAlbum(x.album || x)).filter((a) => a.id);
    albums.sort((x, y) => (y.released || '').localeCompare(x.released || ''));
    return {
      playlists: (pl.value || []).filter(Boolean).map(mapPlaylist),
      albums,
      ...(pl.status === 'rejected' || al.status === 'rejected' ? { warning: (pl.reason || al.reason).message } : {}),
    };
  }

  async search(q) {
    if (!q.trim()) return { songs: [], albums: [], artists: [], playlists: [] };
    // Personal-tier apps get at most 10 results per type.
    const r = await this.call(`/v1/search?${new URLSearchParams({ q, type: 'track,album,artist,playlist', limit: '10', market: this.market })}`);
    return {
      artists: (r.artists?.items || []).filter(Boolean).map(mapArtist),
      albums: (r.albums?.items || []).filter(Boolean).map(mapAlbum),
      playlists: (r.playlists?.items || []).filter(Boolean).map(mapPlaylist),
      songs: (r.tracks?.items || []).filter(Boolean).map((t) => mapTrack(t)),
    };
  }

  async album(id) {
    const a = await this.call(`/v1/albums/${encodeURIComponent(id)}?market=${this.market}`);
    let tracks = a.tracks?.items || [];
    if (a.tracks?.next) tracks = tracks.concat(await this.all(a.tracks.next, 500));
    return { ...mapAlbum(a), items: tracks.map((t) => mapTrack(t, a)) };
  }

  async artist(id) {
    const [a, albums] = await Promise.all([
      this.call(`/v1/artists/${encodeURIComponent(id)}`),
      this.all(`/v1/artists/${encodeURIComponent(id)}/albums?include_groups=album,single&limit=50&market=${this.market}`, 150),
    ]);
    const items = albums.map(mapAlbum);
    items.sort((x, y) => (y.released || '').localeCompare(x.released || ''));
    return { ...mapArtist(a), items };
  }

  async playlist(id) {
    const p = await this.call(`/v1/playlists/${encodeURIComponent(id)}?market=${this.market}&fields=id,name,images,owner(display_name)`);
    const rows = await this.all(`/v1/playlists/${encodeURIComponent(id)}/items?limit=100&market=${this.market}`, 1000);
    const items = rows.map((r) => r.item || r.track).filter((t) => t && t.id && t.type !== 'episode').map((t) => mapTrack(t));
    return { ...mapPlaylist(p), items };
  }

  // ---- Sonos URIs ----
  sonosItem(type, id, title, account) {
    const sn = account?.sn || this.getConfig().spotifySn || '1';
    const sid = account?.sid || '9';
    const token = account?.token || tokenFor(sid);
    const kind = { album: ['1004206c', 'object.container.album.musicAlbum'], playlist: ['1006206c', 'object.container.playlistContainer'] }[type];
    const spotifyUri = encodeURIComponent(`spotify:${type === 'song' ? 'track' : type}:${id}`).replace(/%3A/g, '%3a');
    const metaId = kind ? `${kind[0]}${spotifyUri}` : `00032020${spotifyUri}`;
    const uri = kind ? `x-rincon-cpcontainer:${metaId}` : `x-sonos-spotify:${spotifyUri}?sid=${sid}&flags=8224&sn=${sn}`;
    const metadata = '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
      + 'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
      + `<item id="${escapeXml(metaId)}" parentID="" restricted="true"><dc:title>${escapeXml(title || '')}</dc:title>`
      + `<upnp:class>${kind ? kind[1] : 'object.item.audioItem.musicTrack'}</upnp:class>`
      + `<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">${escapeXml(token)}</desc></item></DIDL-Lite>`;
    return { uri, metadata };
  }
}
