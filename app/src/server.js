// MusicBox standalone server: a small web app that controls Sonos speakers
// directly on the local network. No Home Assistant needed.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SonosSystem } from './sonos.js';
import { AppleMusic } from './apple.js';
import { AppleLibrary } from './applelibrary.js';
import { Spotify } from './spotify.js';
import { CastManager } from './cast.js';
import { AlexaSkill } from './alexa.js';
import { EchoManager } from './echo.js';
import { Readable } from 'node:stream';
import crypto from 'node:crypto';
import { Jellyfin } from './jellyfin.js';
import { escapeXml } from './xml.js';
import { LastFm } from './lastfm.js';
import { Info } from './info.js';
import { History } from './history.js';
import { EndlessMix } from './endless.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(here, '../public');
const DATA_DIR = process.env.DATA_DIR || path.resolve(here, '../data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const PORT = Number(process.env.PORT || 8080);
const LOG_LEVEL = process.env.LOG_LEVEL || 'info';

// In Docker the app starts as root only to make sure the /data volume (often a
// fresh root-owned folder on the host) is writable, then drops to RUN_AS.
if (process.getuid?.() === 0 && process.env.RUN_AS) {
  const [uid, gid] = process.env.RUN_AS.split(':').map(Number);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const fix = (p) => {
      fs.chownSync(p, uid, gid);
      if (fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p)) fix(path.join(p, f));
    };
    fix(DATA_DIR);
  } catch (e) { console.warn(`[warn] could not prepare ${DATA_DIR}: ${e.message}`); }
  process.setgid(gid);
  process.setuid(uid);
}

const log = {
  debug: (...a) => LOG_LEVEL === 'debug' && console.log('[debug]', ...a),
  info: (...a) => console.log('[info]', ...a),
  warn: (...a) => console.warn('[warn]', ...a),
};

// ---------- config: environment defaults, overridden by Settings in the app ----------
const envConfig = {
  sonosHosts: process.env.SONOS_HOSTS || '',
  jellyfinUrl: process.env.JELLYFIN_URL || '',
  jellyfinApiKey: process.env.JELLYFIN_API_KEY || '',
  jellyfinUser: process.env.JELLYFIN_USER || '',
  jellyfinQuality: process.env.JELLYFIN_QUALITY || 'auto',
  appleCountry: process.env.APPLE_MUSIC_COUNTRY || 'GB',
  appleSn: process.env.APPLE_MUSIC_SN || '',
  appleTeamId: process.env.APPLE_TEAM_ID || '',
  alexaSkillId: process.env.ALEXA_SKILL_ID || '',
  publicUrl: process.env.PUBLIC_URL || '',
  appleKeyId: process.env.APPLE_KEY_ID || '',
  spotifyClientId: process.env.SPOTIFY_CLIENT_ID || '',
  appleKey: (() => { try { return process.env.APPLE_KEY_FILE ? fs.readFileSync(process.env.APPLE_KEY_FILE, 'utf8') : ''; } catch { return ''; } })(),
  title: process.env.APP_TITLE || 'MusicBox',
  lastfmApiKey: process.env.LASTFM_API_KEY || '',
  lastfmSecret: process.env.LASTFM_SECRET || '',
  lastfmSession: process.env.LASTFM_SESSION_KEY || '',
  lastfmUser: process.env.LASTFM_USER || '',
  lastfmEnabled: process.env.LASTFM_ENABLED || 'true',
  lastfmRadio: process.env.LASTFM_SCROBBLE_RADIO || 'false',
};
let saved = {};
try { saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch {}
const config = () => {
  const c = { ...envConfig, ...Object.fromEntries(Object.entries(saved).filter(([, v]) => v !== '' && v != null)) };
  if (saved.lastfmSession === '') { c.lastfmSession = ''; c.lastfmUser = ''; } // disconnected in the app
  return c;
};

function saveConfig(patch) {
  const allowed = ['sonosHosts', 'jellyfinUrl', 'jellyfinApiKey', 'jellyfinUser', 'jellyfinQuality', 'appleCountry', 'appleSn', 'title',
    'appleTeamId', 'appleKeyId', 'appleKey', 'appleUserToken', 'alexaSkillId', 'publicUrl',
    'spotifyClientId', 'spotifyRefreshToken', 'spotifyUser', 'spotifyProduct', 'spotifySn',
    'lastfmApiKey', 'lastfmSecret', 'lastfmSession', 'lastfmUser', 'lastfmEnabled', 'lastfmRadio'];
  const secret = ['jellyfinApiKey', 'lastfmSecret', 'lastfmApiKey', 'appleKey'];
  for (const k of allowed) {
    if (!(k in patch)) continue;
    if (secret.includes(k) && (patch[k] === '' || /^•+/.test(patch[k]))) continue; // blank = keep
    saved[k] = String(patch[k] ?? '').trim();
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(saved, null, 2), { mode: 0o600 });
  try { fs.chmodSync(CONFIG_FILE, 0o600); } catch {}
}

const seeds = () => config().sonosHosts.split(/[\s,;]+/).filter(Boolean);
const sonos = new SonosSystem({ seeds: seeds(), pollMs: Number(process.env.POLL_MS || 1500), log });
const apple = new AppleMusic(config);
const appleLib = new AppleLibrary(config);
const jellyfin = new Jellyfin(config);
const spotify = new Spotify({ getConfig: config, saveConfig, log });
const lastfm = new LastFm({ getConfig: config, saveConfig, dataDir: DATA_DIR, log });
const info = new Info({ lastfm, getConfig: config, log });
const cast = new CastManager({ hosts: (process.env.CAST_HOSTS || '').split(/[\s,;]+/).filter(Boolean), log });
if (process.env.CAST_DISCOVERY !== 'false') cast.start();
// A random secret kept in /data, used to sign the Alexa stream links.
const SECRET_FILE = path.join(DATA_DIR, 'secret.key');
let dataSecret;
try { dataSecret = fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch {}
if (!dataSecret) {
  dataSecret = crypto.randomBytes(32).toString('hex');
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(SECRET_FILE, dataSecret, { mode: 0o600 }); } catch {}
}
const alexa = new AlexaSkill({ jellyfin, getConfig: config, dataSecret, log });
// ECHO_LIBRARY swaps in a pretend Amazon for the tests.
const echo = new EchoManager({ skill: alexa, dataDir: DATA_DIR, log, ...(process.env.ECHO_LIBRARY ? { loadLibrary: async () => (await import(process.env.ECHO_LIBRARY)).default } : {}) });
echo.start();
const history = new History({ dataDir: DATA_DIR, log });
const endless = new EndlessMix({ sonos, apple, jellyfin, lastfm, history, dataDir: DATA_DIR, log });
// Only what MusicBox itself plays on an Echo is scrobbled, not what others ask Alexa for.
const echoScrobbles = () => echo.list().filter((g) => g.now.source === 'queue');
sonos.on('change', () => {
  const snap = sonos.snapshot();
  try { lastfm.observe([...snap.groups, ...cast.list(), ...echoScrobbles()]); } catch (e) { log.warn(`scrobble: ${e.message}`); }
  try { history.observe(snap.groups, snap.players, sonos.status); } catch (e) { log.warn(`history: ${e.message}`); }
  endless.check().catch(() => {});
});

// ---------- collections (your own groupings of albums from any source) ----------
const COLL_FILE = path.join(DATA_DIR, 'collections.json');
let collections = [];
try { collections = JSON.parse(fs.readFileSync(COLL_FILE, 'utf8')); } catch {}
function saveCollections() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(`${COLL_FILE}.tmp`, JSON.stringify(collections, null, 2));
  fs.renameSync(`${COLL_FILE}.tmp`, COLL_FILE);
}
const findColl = (id) => {
  const c = collections.find((x) => x.id === id);
  if (!c) throw Object.assign(new Error('Collection not found'), { status: 404 });
  return c;
};
const byReleased = (a, b) => String(b.released || b.year || '').localeCompare(String(a.released || a.year || ''));

// ---------- live updates (Server-Sent Events) ----------
const clients = new Set();
let lastPayload = '';
let pending = null;
function stateJson() {
  const snap = sonos.snapshot();
  snap.groups.forEach((g) => { g.endless = endless.enabled(g.id); });
  snap.cast = cast.list();
  snap.echo = echo.list();
  return JSON.stringify({ ...snap, jellyfin: jellyfin.configured, title: config().title });
}
function broadcast() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    const payload = stateJson();
    if (payload === lastPayload) return;
    lastPayload = payload;
    for (const res of clients) res.write(`event: state\ndata: ${payload}\n\n`);
  }, 150);
}
sonos.on('change', broadcast);
for (const m of [cast, echo]) m.on('change', () => {
  try { lastfm.observe([...sonos.snapshot().groups, ...cast.list(), ...echoScrobbles()]); } catch {}
  broadcast();
});
sonos.on('queue', (id) => { for (const res of clients) res.write(`event: queue\ndata: ${JSON.stringify({ group: id })}\n\n`); });
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20000);

// ---------- helpers ----------
function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const data = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': isBuf || typeof body === 'string' ? (headers['Content-Type'] || 'text/plain; charset=utf-8') : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(data);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 1e6) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

function shuffled(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function playlistMetadata(id, title) {
  return '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
    + 'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
    + `<item id="${escapeXml(id)}" parentID="SQ:" restricted="true"><dc:title>${escapeXml(title)}</dc:title>`
    + '<upnp:class>object.container.playlistContainer</upnp:class>'
    + '<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">RINCON_AssociatedZPUDN</desc></item></DIDL-Lite>';
}

function allowedArt(u) {
  let url;
  try { url = new URL(u); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  const sonosHosts = new Set([...sonos.players.values()].map((p) => p.host));
  if (url.hostname.endsWith('.last.fm') || url.hostname.endsWith('.lastfm.freetls.fastly.net')) return url;
  let jfHost = '';
  try { jfHost = new URL(config().jellyfinUrl).host; } catch {}
  if (url.protocol === 'https:' || sonosHosts.has(url.hostname) || (jfHost && url.host === jfHost)) return url;
  return null;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon',
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.resolve(PUBLIC, `.${rel}`);
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'Forbidden');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    const ext = path.extname(file);
    send(res, 200, buf, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.png' || ext === '.svg' ? 'public, max-age=86400' : 'no-cache',
    });
  });
}

// ---------- API ----------
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), handler });

route('GET', '/api/state', async () => JSON.parse(stateJson()));

route('POST', '/api/transport', async ({ body }) => {
  if (CastManager.isCast(body.group)) { await cast.device(body.group).control(body.action, body.value); return { ok: true }; }
  if (EchoManager.isEcho(body.group)) { await echo.control(body.group, body.action, body.value); return { ok: true }; }
  return sonos.transport(body.group, body.action, body.value);
});
route('POST', '/api/volume', async ({ body }) => {
  const castId = [body.uuid, body.group].find((x) => CastManager.isCast(x));
  if (castId) { await cast.device(castId).control('volume', Number(body.volume)); return { ok: true }; }
  const echoId = [body.uuid, body.group].find((x) => EchoManager.isEcho(x));
  if (echoId) { await echo.control(echoId, 'volume', Number(body.volume)); return { ok: true }; }
  if (body.uuid) await sonos.setVolume(body.uuid, Number(body.volume));
  else await sonos.setGroupVolume(body.group, Number(body.volume));
  return { ok: true };
});
route('POST', '/api/mute', async ({ body }) => {
  if (CastManager.isCast(body.uuid)) { await cast.device(body.uuid).control('mute', !!body.mute); return { ok: true }; }
  if (EchoManager.isEcho(body.uuid)) { await echo.control(body.uuid, 'mute', !!body.mute); return { ok: true }; }
  await sonos.setMute(body.uuid, !!body.mute); return { ok: true };
});
route('GET', '/api/cast', async () => ({ devices: cast.list() }));
route('GET', '/api/echo', async () => echo.status());
route('POST', '/api/echo/signin', async () => echo.signIn());
route('POST', '/api/echo/signout', async () => echo.signOut());
route('POST', '/api/cast/discover', async () => ({ devices: await cast.discover() }));
route('POST', '/api/group', async ({ body }) => sonos.setGroup(body.coordinator, body.members || []));
route('POST', '/api/ungroup', async ({ body }) => sonos.ungroup(body.uuid));
route('POST', '/api/linein', async ({ body }) => sonos.playLineIn(body.group, body.source));
route('GET', '/api/tone', async ({ query }) => sonos.getTone(query.get('uuid')));
route('POST', '/api/tone', async ({ body }) => {
  const { uuid, all, ...t } = body;
  if (all) {
    const players = [...sonos.players.values()].filter((p) => p.online !== false);
    await Promise.all(players.map((p) => sonos.setTone(p.uuid, { bass: t.bass, treble: t.treble, loudness: t.loudness }).catch(() => {})));
    return { ok: true, rooms: players.length };
  }
  return sonos.setTone(uuid, t);
});

route('GET', '/api/queue', async ({ query }) => sonos.getQueue(query.get('group')));
route('POST', '/api/queue/clear', async ({ body }) => { await sonos.clearQueue(body.group); return { ok: true }; });
route('POST', '/api/queue/remove', async ({ body }) => { await sonos.removeFromQueue(body.group, Number(body.index)); return { ok: true }; });

// Sonos favourites: anything starred in the Sonos app, including Apple Music
// playlists, albums and radio stations from your own Apple Music library.
let favCache = [];
route('GET', '/api/favourites', async () => {
  favCache = await sonos.favourites();
  return { items: favCache.map(({ metadata, ...f }) => ({ ...f, type: 'favourite', source: 'sonos' })) };
});
route('POST', '/api/favourites/play', async ({ body }) => {
  if (!favCache.find((f) => f.id === body.id)) favCache = await sonos.favourites();
  const fav = favCache.find((f) => f.id === body.id);
  if (!fav) throw Object.assign(new Error('Favourite not found'), { status: 404 });
  return sonos.playFavourite(body.group, fav, body.mode || 'now');
});
route('GET', '/api/sonos-playlists', async () => ({ items: (await sonos.playlists()).map((p) => ({ ...p, type: 'sonosplaylist', source: 'sonos' })) }));
route('POST', '/api/sonos-playlists/play', async ({ body }) => {
  const list = await sonos.playlists();
  const pl = list.find((p) => p.id === body.id);
  if (!pl) throw Object.assign(new Error('Playlist not found'), { status: 404 });
  return sonos.playItems(body.group, [{ uri: pl.uri, metadata: playlistMetadata(pl.id, pl.title) }], body.mode || 'now');
});

// Apple Music
route('GET', '/api/apple/search', async ({ query }) => apple.search(query.get('q') || ''));
route('GET', '/api/apple/top', async () => ({ items: await apple.top() }));
route('GET', '/api/apple/album/:id', async ({ params }) => apple.album(params.id));
route('GET', '/api/apple/artist/:id', async ({ params }) => apple.artist(params.id));
// On an Echo, Apple Music and Spotify are played by name: the picked song, or the whole album or playlist.
async function playNamedOnEcho(source, body) {
  const song = body.track || (Array.isArray(body.ids) && body.ids[Number(body.start) || 0]);
  return echo.playNamed(body.group, source, song ? { ...song, type: 'song' } : body);
}
async function playApple(body) {
  if (EchoManager.isEcho(body.group)) return playNamedOnEcho('apple', body);
  const account = await sonos.detectAppleAccount();
  let items;
  let start = Number(body.start) || 0;
  if (body.type === 'album' && !body.shuffle && !start) {
    items = [apple.sonosItem('album', body.id, body.title, account)];
  } else if (body.type === 'album') {
    let tracks = (await apple.album(body.id)).items;
    if (body.shuffle) { tracks = shuffled(tracks); start = 0; }
    items = tracks.map((t) => apple.sonosItem('song', t.id, t.title, account));
  } else if (Array.isArray(body.ids) && body.ids.length) {
    items = body.ids.map((t) => apple.sonosItem('song', t.id, t.title, account));
  } else {
    items = [apple.sonosItem('song', body.id, body.title, account)];
  }
  return sonos.playItems(body.group, items, body.mode || 'now', start);
}
route('POST', '/api/apple/play', async ({ body }) => playApple(body));

// Your own Apple Music library (needs a MusicKit key and Apple sign-in)
route('GET', '/api/applelib/status', async () => appleLib.status());
route('GET', '/api/applelib/devtoken', async () => ({ token: appleLib.developerToken() }));
route('POST', '/api/applelib/token', async ({ body }) => {
  const token = String(body.token || '').trim();
  if (!token) throw Object.assign(new Error('No Apple Music token received'), { status: 400 });
  saveConfig({ appleUserToken: token });
  return appleLib.status();
});
route('POST', '/api/applelib/signout', async () => { saveConfig({ appleUserToken: '' }); appleHomeCache = { playlists: null, albums: null }; return appleLib.status(); });
// One refused page shouldn't blank the whole library: show what loaded and
// fall back to the last good copy of anything that didn't.
let appleHomeCache = { playlists: null, albums: null };
route('GET', '/api/applelib/home', async () => {
  const [pl, al] = await Promise.allSettled([appleLib.playlists(), appleLib.albums()]);
  if (pl.status === 'fulfilled') appleHomeCache.playlists = pl.value;
  if (al.status === 'fulfilled') appleHomeCache.albums = al.value;
  const failed = [pl, al].find((r) => r.status === 'rejected');
  if (failed && !appleHomeCache.playlists && !appleHomeCache.albums) throw failed.reason;
  return { playlists: appleHomeCache.playlists || [], albums: appleHomeCache.albums || [], ...(failed ? { warning: failed.reason.message } : {}) };
});
route('GET', '/api/applelib/playlist/:id', async ({ params }) => appleLib.playlist(params.id));
route('GET', '/api/applelib/album/:id', async ({ params }) => appleLib.album(params.id));
async function playAppleLibrary(body) {
  if (EchoManager.isEcho(body.group)) return playNamedOnEcho('apple', body);
  let tracks = await appleLib.tracksFor(body.type, body.id);
  if (!tracks.length) throw Object.assign(new Error('None of these songs are in the Apple Music catalogue, so Sonos can\'t play them'), { status: 400 });
  let start = Number(body.start) || 0;
  if (body.shuffle) { tracks = shuffled(tracks); start = 0; }
  return playApple({ group: body.group, mode: body.mode, ids: tracks.map((t) => ({ id: t.id, title: t.title })), start });
}
route('POST', '/api/applelib/play', async ({ body }) => playAppleLibrary(body));

// Spotify (search + your library through Spotify's Web API; Sonos plays it
// through the Spotify account linked in the Sonos app)
route('GET', '/api/spotify/status', async () => ({ ...spotify.status(), account: sonos.spotifyAccount }));
route('POST', '/api/spotify/login', async ({ body }) => spotify.login(String(body.origin || '')));
route('GET', '/api/spotify/callback', async ({ query }) => {
  try {
    if (query.get('error')) throw new Error(query.get('error') === 'access_denied' ? 'Spotify sign-in was cancelled' : `Spotify said: ${query.get('error')}`);
    await spotify.callback(query.get('code') || '', query.get('state') || '');
    return { __redirect: '/?spotify=connected' };
  } catch (e) {
    log.warn(`spotify sign-in: ${e.message}`);
    return { __redirect: `/?spotify_error=${encodeURIComponent(e.message)}` };
  }
});
route('POST', '/api/spotify/signout', async () => spotify.signOut());
route('GET', '/api/spotify/home', async () => spotify.home());
route('GET', '/api/spotify/search', async ({ query }) => spotify.search(query.get('q') || ''));
route('GET', '/api/spotify/album/:id', async ({ params }) => spotify.album(params.id));
route('GET', '/api/spotify/artist/:id', async ({ params }) => spotify.artist(params.id));
route('GET', '/api/spotify/playlist/:id', async ({ params }) => spotify.playlist(params.id));
async function playSpotify(body) {
  if (EchoManager.isEcho(body.group)) return playNamedOnEcho('spotify', body);
  const account = await sonos.detectSpotifyAccount();
  if (!account?.sn && !config().spotifySn) {
    throw Object.assign(new Error('Spotify isn\'t linked in your Sonos app yet. Add it there (Settings › Services), then try again.'), { status: 400 });
  }
  let start = Number(body.start) || 0;
  let items;
  if ((body.type === 'album' || body.type === 'playlist') && !body.shuffle && !start) {
    items = [spotify.sonosItem(body.type, body.id, body.title, account)];
  } else if (body.type === 'album' || body.type === 'playlist') {
    let tracks = (await spotify[body.type](body.id)).items.filter((t) => t.playable !== false);
    if (body.shuffle) { tracks = shuffled(tracks); start = 0; }
    items = tracks.map((t) => spotify.sonosItem('song', t.id, t.title, account));
  } else if (body.type === 'artist') {
    const a = await spotify.artist(body.id);
    if (!a.items[0]) throw Object.assign(new Error('No albums found'), { status: 404 });
    return playSpotify({ ...body, type: 'album', id: a.items[0].id, title: a.items[0].title, shuffle: true });
  } else if (Array.isArray(body.ids) && body.ids.length) {
    items = body.ids.map((t) => spotify.sonosItem('song', t.id, t.title, account));
  } else {
    items = [spotify.sonosItem('song', body.id, body.title, account)];
  }
  return sonos.playItems(body.group, items, body.mode || 'now', start);
}
route('POST', '/api/spotify/play', async ({ body }) => playSpotify(body));

// Jellyfin
route('GET', '/api/jellyfin/albums', async ({ query }) => jellyfin.albums({ start: Number(query.get('start')) || 0, sort: query.get('sort') || 'recent' }));
route('GET', '/api/jellyfin/artists', async ({ query }) => jellyfin.artists({ start: Number(query.get('start')) || 0 }));
route('GET', '/api/jellyfin/playlists', async () => jellyfin.playlists());
route('GET', '/api/jellyfin/album/:id', async ({ params }) => jellyfin.album(params.id));
route('GET', '/api/jellyfin/artist/:id', async ({ params }) => jellyfin.artist(params.id));
route('GET', '/api/jellyfin/playlist/:id', async ({ params }) => jellyfin.playlist(params.id));
route('GET', '/api/jellyfin/search', async ({ query }) => jellyfin.search(query.get('q') || ''));
async function playJellyfin(body) {
  let tracks = await jellyfin.tracksFor(body.type, body.id);
  let start = Number(body.start) || 0;
  if (body.shuffle) { tracks = shuffled(tracks); start = 0; }
  if (CastManager.isCast(body.group)) {
    if ((body.mode || 'now') !== 'now') throw Object.assign(new Error('Google devices can only play now, not queue'), { status: 400 });
    await cast.device(body.group).load(tracks.map((t) => jellyfin.castItem(t)), start);
    return { ok: true };
  }
  if (EchoManager.isEcho(body.group)) { await echo.playTracks(body.group, tracks, start); return { ok: true }; }
  return sonos.playItems(body.group, tracks.map((t) => jellyfin.sonosItem(t)), body.mode || 'now', start);
}
route('POST', '/api/jellyfin/play', async ({ body }) => playJellyfin(body));
route('POST', '/api/jellyfin/test', async () => jellyfin.test());

// Settings
route('GET', '/api/settings', async () => {
  const c = config();
  return {
    ...c,
    jellyfinApiKey: c.jellyfinApiKey ? '••••••••' + c.jellyfinApiKey.slice(-4) : '',
    lastfmApiKey: c.lastfmApiKey ? '••••••••' + c.lastfmApiKey.slice(-4) : '',
    lastfmSecret: c.lastfmSecret ? '••••••••' : '',
    appleKey: c.appleKey ? '•••••••• key saved' : '',
    appleUserToken: undefined,
    spotifyRefreshToken: undefined,
    spotify: spotify.status(),
    spotifyAccount: sonos.spotifyAccount,
    appleLibrary: appleLib.status(),
    alexa: alexa.status(),
    echo: echo.status(),
    lastfmSession: undefined,
    lastfm: lastfm.status(),
    appleAccount: sonos.appleAccount,
    speakers: [...sonos.players.values()].map((p) => ({ name: p.name, host: p.host, model: p.model, online: p.online !== false })),
  };
});
route('POST', '/api/settings', async ({ body }) => {
  saveConfig(body);
  sonos.seeds = seeds();
  seeds().forEach((h) => sonos.knownHosts.add(h));
  if ('spotifySn' in body && body.spotifySn) sonos.spotifyAccount = { ...(sonos.spotifyAccount || {}), sn: String(body.spotifySn) };
  if ('appleSn' in body && body.appleSn) sonos.appleAccount = { ...(sonos.appleAccount || {}), sn: String(body.appleSn) };
  sonos.refreshTopology().catch(() => {});
  broadcast();
  return { ok: true };
});
// Last.fm
route('GET', '/api/lastfm', async () => lastfm.status());
route('POST', '/api/lastfm/connect', async () => lastfm.startAuth());
route('POST', '/api/lastfm/finish', async () => lastfm.finishAuth());
route('POST', '/api/lastfm/disconnect', async () => { lastfm.disconnect(); return { ok: true }; });
route('POST', '/api/lastfm/flush', async () => { await lastfm.flush(); return lastfm.status(); });

// Artist / album information and large art
route('GET', '/api/info/artist', async ({ query }) => info.artist(query.get('artist') || ''));
route('GET', '/api/info/album', async ({ query }) => info.album(query.get('artist') || '', query.get('album') || ''));

// Collections
route('GET', '/api/collections', async () => ({
  items: collections.map((c) => ({ id: c.id, title: c.name, count: c.albums.length, art: [...c.albums].sort(byReleased).slice(0, 4).map((a) => a.art) })),
}));
route('GET', '/api/collections/:id', async ({ params, query }) => {
  const c = findColl(params.id);
  const sort = query.get('sort') || 'released';
  const albums = [...c.albums];
  if (sort === 'released') albums.sort(byReleased);
  else if (sort === 'oldest') albums.sort((a, b) => byReleased(b, a));
  else if (sort === 'artist') albums.sort((a, b) => `${a.artist} ${a.released}`.localeCompare(`${b.artist} ${b.released}`));
  else if (sort === 'title') albums.sort((a, b) => a.title.localeCompare(b.title));
  return { id: c.id, title: c.name, items: albums };
});
route('POST', '/api/collections', async ({ body }) => {
  const name = String(body.name || '').trim().slice(0, 80);
  if (!name) throw Object.assign(new Error('Give the collection a name'), { status: 400 });
  const c = { id: crypto.randomUUID().slice(0, 8), name, albums: [] };
  collections.push(c);
  collections.sort((a, b) => a.name.localeCompare(b.name));
  saveCollections();
  return { id: c.id, title: c.name };
});
route('POST', '/api/collections/:id/rename', async ({ params, body }) => {
  const c = findColl(params.id);
  c.name = String(body.name || c.name).trim().slice(0, 80) || c.name;
  saveCollections();
  return { ok: true };
});
route('POST', '/api/collections/:id/delete', async ({ params }) => {
  collections = collections.filter((x) => x.id !== params.id);
  saveCollections();
  return { ok: true };
});
route('POST', '/api/collections/:id/add', async ({ params, body }) => {
  const c = findColl(params.id);
  const a = body.album || {};
  if (!a.id || !a.source) throw Object.assign(new Error('Missing album'), { status: 400 });
  if (!c.albums.find((x) => x.id === a.id && x.source === a.source)) {
    let released = a.released || a.year || '';
    if (released.length <= 4 && a.artist && a.title) {
      try { released = (await info.hiresArt(a.artist, a.title)).released || released; } catch {}
    }
    c.albums.push({ source: a.source, type: 'album', id: String(a.id), title: String(a.title || ''), artist: String(a.artist || ''), art: String(a.art || ''), year: String(a.year || released.slice(0, 4)), released });
    saveCollections();
  }
  return { ok: true, count: c.albums.length };
});
route('POST', '/api/collections/:id/remove', async ({ params, body }) => {
  const c = findColl(params.id);
  c.albums = c.albums.filter((x) => !(x.id === String(body.id) && x.source === body.source));
  saveCollections();
  return { ok: true };
});
route('GET', '/api/collections-for', async ({ query }) => ({
  ids: collections.filter((c) => c.albums.some((a) => a.id === query.get('id') && a.source === query.get('source'))).map((c) => c.id),
}));

// My Flow, statistics, Endless Mix
const strip = ({ uri, ...e }) => e;
function flowItems(id) {
  const f = history.flows().find((x) => x.id === id);
  if (!f) throw Object.assign(new Error('That mix is empty right now'), { status: 404 });
  return f;
}
async function playFlow(body) {
  const f = flowItems(body.id);
  let items = f.items;
  let start = Number(body.start) || 0;
  if (body.shuffle) { items = shuffled(items); start = 0; }
  await sonos.detectAppleAccount();
  return sonos.playItems(body.group, items.map((e) => endless.replayItem(e)), body.mode || 'now', start);
}
route('GET', '/api/flow', async () => ({
  insights: history.insights(),
  flows: history.flows().map((f) => ({ type: 'flow', source: 'flow', id: f.id, title: f.title, subtitle: f.subtitle, art: f.art, count: f.items.length })),
  quick: quick,
}));
route('GET', '/api/flow/:id', async ({ params }) => {
  const f = flowItems(decodeURIComponent(params.id));
  return { id: f.id, title: f.title, subtitle: f.subtitle, art: f.art[0] || '', items: f.items.map((e) => ({ ...strip(e), type: 'song', source: 'flow' })) };
});
route('POST', '/api/flow/play', async ({ body }) => playFlow(body));
route('GET', '/api/stats', async ({ query }) => history.stats({ range: query.get('range') || '30d', room: query.get('room') || '' }));
route('POST', '/api/endless', async ({ body }) => {
  endless.set(sonos.coordinatorFor(body.group), !!body.on);
  broadcast();
  return { ok: true, on: !!body.on };
});

// Quick Play: pinned tiles that start playing with one tap.
const QUICK_FILE = path.join(DATA_DIR, 'quickplay.json');
let quick = [];
try { quick = JSON.parse(fs.readFileSync(QUICK_FILE, 'utf8')); } catch {}
function saveQuick() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(`${QUICK_FILE}.tmp`, JSON.stringify(quick, null, 2));
  fs.renameSync(`${QUICK_FILE}.tmp`, QUICK_FILE);
}
route('GET', '/api/quickplay', async () => ({ items: quick }));
route('POST', '/api/quickplay/add', async ({ body }) => {
  const t = body.tile || {};
  const kinds = ['favourite', 'sonosplaylist', 'album', 'playlist', 'artist', 'flow', 'collection'];
  if (!kinds.includes(t.type) || !t.id) throw Object.assign(new Error('Can\'t pin that'), { status: 400 });
  const id = `${t.source}:${t.type}:${t.id}`;
  if (!quick.find((q) => q.id === id)) {
    quick.push({ id, type: t.type, source: t.source, ref: String(t.id), title: String(t.title || ''), subtitle: String(t.artist || t.subtitle || ''), art: Array.isArray(t.art) ? t.art[0] || '' : String(t.art || '') });
    saveQuick();
  }
  return { ok: true, items: quick };
});
route('POST', '/api/quickplay/remove', async ({ body }) => { quick = quick.filter((q) => q.id !== body.id); saveQuick(); return { ok: true, items: quick }; });
route('POST', '/api/quickplay/move', async ({ body }) => {
  const i = quick.findIndex((q) => q.id === body.id);
  const j = i + (body.dir < 0 ? -1 : 1);
  if (i >= 0 && j >= 0 && j < quick.length) { [quick[i], quick[j]] = [quick[j], quick[i]]; saveQuick(); }
  return { ok: true, items: quick };
});
route('POST', '/api/quickplay/play', async ({ body }) => {
  const q = quick.find((x) => x.id === body.id);
  if (!q) throw Object.assign(new Error('Tile not found'), { status: 404 });
  const base = { group: body.group, mode: 'now', shuffle: !!body.shuffle, id: q.ref, type: q.type, title: q.title, artist: q.type === 'album' ? q.subtitle : '' };
  if (EchoManager.isEcho(body.group)) {
    if (['favourite', 'sonosplaylist', 'flow', 'collection'].includes(q.type)) throw Object.assign(new Error('That tile only plays on Sonos rooms'), { status: 400 });
    if (q.source === 'apple') return playApple(base);
  }
  if (q.type === 'favourite') {
    if (!favCache.find((f) => f.id === q.ref)) favCache = await sonos.favourites();
    const fav = favCache.find((f) => f.id === q.ref) || favCache.find((f) => f.title === q.title);
    if (!fav) throw Object.assign(new Error('That favourite is no longer in Sonos'), { status: 404 });
    return sonos.playFavourite(body.group, fav, 'now');
  }
  if (q.type === 'sonosplaylist') {
    const pl = (await sonos.playlists()).find((p) => p.id === q.ref);
    if (!pl) throw Object.assign(new Error('Playlist not found'), { status: 404 });
    return sonos.playItems(body.group, [{ uri: pl.uri, metadata: playlistMetadata(pl.id, pl.title) }], 'now');
  }
  if (q.type === 'flow') return playFlow(base);
  if (q.type === 'collection') return playCollection(body.group, q.ref, !!body.shuffle);
  if (q.source === 'applelib') return playAppleLibrary(base);
  if (q.source === 'spotify') return playSpotify(base);
  if (q.source === 'apple') {
    if (q.type === 'artist') {
      const a = await apple.artist(q.ref);
      if (!a.items[0]) throw Object.assign(new Error('No albums found'), { status: 404 });
      return playApple({ ...base, type: 'album', id: a.items[0].id, shuffle: true });
    }
    return playApple(base);
  }
  return playJellyfin(base);
});

async function playCollection(group, id, shuffle) {
  const c = findColl(id);
  let items = [];
  for (const a of [...c.albums].sort(byReleased)) {
    if (a.source === 'apple') items.push(apple.sonosItem('album', a.id, a.title, await sonos.detectAppleAccount()));
    else if (a.source === 'spotify') items.push(spotify.sonosItem('album', a.id, a.title, await sonos.detectSpotifyAccount()));
    else { try { items.push(...(await jellyfin.tracksFor('album', a.id)).map((t) => jellyfin.sonosItem(t))); } catch {} }
  }
  if (shuffle) items = shuffled(items);
  return sonos.playItems(group, items, 'now');
}
route('POST', '/api/collections/:id/play', async ({ params, body }) => playCollection(body.group, params.id, !!body.shuffle));

route('POST', '/api/rediscover', async () => { await sonos.refreshTopology(true); return { ok: true }; });

async function artProxy(req, res, query) {
  const url = allowedArt(query.get('u') || '');
  if (!url) return send(res, 400, 'Bad art URL');
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const type = r.headers.get('content-type') || 'image/jpeg';
    if (!r.ok || !type.startsWith('image/')) return send(res, 404, 'No art');
    const buf = Buffer.from(await r.arrayBuffer());
    send(res, 200, buf, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' });
  } catch {
    send(res, 404, 'No art');
  }
}

// ---------- Alexa skill endpoint (public, verified per request) ----------
async function alexaRequest(req, res) {
  try {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > 256 * 1024) throw Object.assign(new Error('Too large'), { status: 413 }); chunks.push(c); }
    const raw = Buffer.concat(chunks);
    const body = JSON.parse(raw.toString('utf8'));
    await alexa.verify(req.headers, raw, body).catch((e) => { throw Object.assign(e, { status: 400 }); });
    send(res, 200, await alexa.handle(body));
  } catch (e) {
    log.warn(`alexa: ${e.message}`);
    send(res, e.status || 500, { error: 'Request refused' });
  }
}
async function alexaStream(req, res, url) {
  const id = url.pathname.split('/').pop();
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) return send(res, 400, { error: 'Bad link' });
  if (!alexa.checkStream(id, url.searchParams.get('e'), url.searchParams.get('s'))) return send(res, 403, { error: 'Link expired' });
  // Time out only while waiting for Jellyfin to answer; a song can take as long as it takes to stream.
  const ctrl = new AbortController();
  const connectTimer = setTimeout(() => ctrl.abort(), 30000);
  res.on('close', () => ctrl.abort());
  try {
    const headers = { ...alexa.jellyfinHeaders(), ...(req.headers.range ? { Range: req.headers.range } : {}) };
    const up = await fetch(alexa.jellyfinUrl(id), { method: req.method, headers, signal: ctrl.signal });
    clearTimeout(connectTimer);
    const out = { 'Content-Type': up.headers.get('content-type') || 'audio/mpeg', 'Cache-Control': 'no-store' };
    for (const h of ['content-length', 'content-range', 'accept-ranges']) if (up.headers.get(h)) out[h] = up.headers.get(h);
    res.writeHead(up.status, out);
    if (req.method === 'HEAD' || !up.body) return res.end();
    Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
  } catch (e) {
    clearTimeout(connectTimer);
    if (res.destroyed) return;
    log.warn(`alexa stream: ${e.message}`);
    if (!res.headersSent) send(res, 502, { error: 'Jellyfin unreachable' });
    else res.destroy();
  }
}
route('GET', '/api/alexa', async () => alexa.status());

// Paths with dot segments, backslashes or encoded slashes are refused outright, so
// "/alexa/../api/…" can never slip past a proxy rule that only lets /alexa through.
function suspiciousPath(rawUrl) {
  const raw = String(rawUrl || '').split('?')[0];
  if (!raw.startsWith('/') || raw.includes('\\')) return true;
  let decoded = raw;
  for (let i = 0; i < 3; i++) {
    let next;
    try { next = decodeURIComponent(decoded); } catch { return true; }
    if (next === decoded) break;
    decoded = next;
  }
  if (decoded.includes('\\') || /%2f/i.test(raw)) return true;
  return decoded.split('/').some((seg) => seg === '.' || seg === '..');
}

// Only the two Alexa routes, for the separate public port.
async function handleAlexaOnly(req, res) {
  if (suspiciousPath(req.url)) return send(res, 400, { error: 'Bad path' });
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/alexa' && req.method === 'POST') return alexaRequest(req, res);
  if (url.pathname.startsWith('/alexa/stream/') && (req.method === 'GET' || req.method === 'HEAD')) return alexaStream(req, res, url);
  return send(res, 404, { error: 'Not found' });
}

const ALEXA_PORT = Number(process.env.ALEXA_PORT || 0);

async function handle(req, res) {
  if (suspiciousPath(req.url)) return send(res, 400, { error: 'Bad path' });
  const url = new URL(req.url, 'http://localhost');
  const { pathname } = url;
  if (pathname === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(`retry: 2000\nevent: state\ndata: ${stateJson()}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (pathname === '/api/art') return artProxy(req, res, url.searchParams);
  if (pathname === '/healthz') return send(res, 200, { ok: true, speakers: sonos.players.size });
  if (pathname.startsWith('/alexa')) {
    // With ALEXA_PORT set, Alexa is only served on its own port.
    if (ALEXA_PORT) return send(res, 404, { error: 'Not found' });
    return handleAlexaOnly(req, res);
  }
  if (!pathname.startsWith('/api/')) return serveStatic(req, res, pathname);
  const r = routes.find((x) => x.method === req.method && x.re.test(pathname));
  if (!r) return send(res, 404, { error: 'Not found' });
  try {
    const body = req.method === 'POST' ? await readBody(req) : {};
    const params = r.re.exec(pathname).groups || {};
    const castOk = ['/api/transport', '/api/volume', '/api/mute', '/api/jellyfin/play'];
    if (CastManager.isCast(body.group || url.searchParams.get('group')) && !castOk.includes(pathname)) {
      if (pathname === '/api/queue' && req.method === 'GET') return send(res, 200, { items: cast.device(url.searchParams.get('group')).queue.map((t, i) => ({ index: i + 1, title: t.title, artist: t.artist, album: t.album, art: t.art, duration: t.duration })), total: cast.device(url.searchParams.get('group')).queue.length, cast: true });
      if (pathname === '/api/endless' && req.method === 'GET') return send(res, 200, { enabled: false });
      throw Object.assign(new Error('Google devices can play your Jellyfin music only. Apple Music, favourites and Sonos playlists play on Sonos rooms.'), { status: 400 });
    }
    const echoId = [body.group, url.searchParams.get('group')].find((x) => EchoManager.isEcho(x));
    if (echoId) {
      if (pathname === '/api/queue' && req.method === 'GET') return send(res, 200, echo.queue(echoId));
      const plays = ['/api/jellyfin/play', '/api/apple/play', '/api/applelib/play', '/api/spotify/play', '/api/quickplay/play'];
      if (!['/api/transport', '/api/volume', '/api/mute', ...plays].includes(pathname)) {
        throw Object.assign(new Error('That only works on Sonos rooms. On an Echo you can play albums, artists, playlists and songs.'), { status: 400 });
      }
      if (plays.includes(pathname) && (body.mode || 'now') !== 'now') throw Object.assign(new Error('An Echo can only play now, not queue'), { status: 400 });
    }
    const out = await r.handler({ req, body, query: url.searchParams, params });
    if (out && out.__redirect) { res.writeHead(302, { Location: out.__redirect, 'Cache-Control': 'no-store' }); return res.end(); }
    send(res, 200, out ?? { ok: true });
  } catch (e) {
    log.warn(`${req.method} ${pathname}: ${e.message}`);
    let status = e.status && e.status < 600 && e.status >= 400 ? e.status : 500;
    // Cloudflare swaps the body of a 502/503/504 for its own page, which hides the
    // real reason (a speaker or Jellyfin problem) from the app. 424 passes through.
    if (status === 502 || status === 503 || status === 504) status = 424;
    send(res, status, { error: e.message });
  }
}

// Nothing a request does can take the server down.
const safely = (fn) => (req, res) => {
  Promise.resolve().then(() => fn(req, res)).catch((e) => {
    log.warn(`${req.method} ${String(req.url).slice(0, 200)}: ${e.message}`);
    if (!res.headersSent) send(res, 400, { error: 'Bad request' });
    else res.destroy();
  });
};
const server = http.createServer(safely(handle));
process.on('unhandledRejection', (e) => log.warn(`unhandled: ${e?.message || e}`));
if (ALEXA_PORT) {
  http.createServer(safely(handleAlexaOnly)).listen(ALEXA_PORT, () => log.info?.(`Alexa endpoint on port ${ALEXA_PORT}`));
}

server.listen(PORT, () => {
  log.info(`MusicBox listening on http://0.0.0.0:${PORT}`);
  log.info(seeds().length ? `Sonos speakers to try first: ${seeds().join(', ')}` : 'Looking for Sonos speakers with SSDP discovery');
  sonos.start().then(() => log.info(`Found ${sonos.players.size} Sonos speakers`)).catch((e) => log.warn(e.message));
});

process.on('SIGTERM', () => { sonos.stop(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000); });
