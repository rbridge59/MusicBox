// Alexa skill: "Alexa, ask MusicBox to play Rumours" on any Echo or Alexa
// device (like the bathroom mirror), playing your Jellyfin music.
//
// Amazon calls POST /alexa over the public https address. Every request is
// checked: Amazon's signing certificate, the body signature, the timestamp and
// the skill id. The Echo then fetches each song from /alexa/stream/<id>, which
// MusicBox proxies from Jellyfin, protected by a signed, expiring link.
//
// Cloudflare Access must let /alexa through without a login (Amazon can't log
// in); everything else stays behind the login.

import crypto from 'node:crypto';
import tls from 'node:tls';

const CERT_TTL = 24 * 3600 * 1000;
const STREAM_TTL = 12 * 3600; // seconds a stream link stays valid

export class AlexaSkill {
  constructor({ jellyfin, getConfig, dataSecret, log }) {
    this.jellyfin = jellyfin;
    this.getConfig = getConfig;
    this.secret = dataSecret;
    this.log = log || console;
    this.certs = new Map();
    this.queues = new Map(); // deviceId -> { tracks: [{id,title,artist,album,art,duration}], index, state, offset, at }
    this.onLaunch = () => null; // songs picked in the app for this device, if any (see echo.js)
    this.onChange = () => {};
  }

  get skillId() { return (this.getConfig().alexaSkillId || '').trim(); }
  get publicUrl() { return (this.getConfig().publicUrl || '').replace(/\/+$/, ''); }
  status() { return { configured: !!(this.skillId && this.publicUrl), skillId: this.skillId, publicUrl: this.publicUrl, endpoint: this.publicUrl ? `${this.publicUrl}/alexa` : '' }; }

  // ---------- request verification (Amazon's rules for skills hosted outside Lambda) ----------
  async verify(headers, raw, body) {
    if (process.env.ALEXA_SKIP_VERIFY === 'true') return; // tests only
    const chainUrl = headers['signaturecertchainurl'];
    const sig = headers['signature-256'];
    if (!chainUrl || !sig) throw new Error('Missing Alexa signature');
    let norm;
    try { norm = new URL(chainUrl); } catch { throw new Error('Bad certificate URL'); }
    if (norm.protocol !== 'https:' || norm.hostname.toLowerCase() !== 's3.amazonaws.com' || !norm.pathname.startsWith('/echo.api/') || (norm.port && norm.port !== '443')) {
      throw new Error('Certificate URL is not Amazon\'s');
    }
    const chain = await this.certChain(norm.href);
    const leaf = chain[0];
    const now = Date.now();
    if (now < Date.parse(leaf.validFrom) || now > Date.parse(leaf.validTo)) throw new Error('Alexa certificate expired');
    if (!/DNS:echo-api\.amazon\.com(,|$)/.test(leaf.subjectAltName || '')) throw new Error('Certificate is not for echo-api.amazon.com');
    for (let i = 0; i < chain.length - 1; i++) {
      if (!chain[i].verify(chain[i + 1].publicKey)) throw new Error('Alexa certificate chain is broken');
    }
    const root = chain[chain.length - 1];
    if (!tls_trusts(root)) throw new Error('Alexa certificate chain is not trusted');
    const ok = crypto.verify('sha256', raw, leaf.publicKey, Buffer.from(sig, 'base64'));
    if (!ok) throw new Error('Alexa signature does not match');
    const ts = Date.parse(body?.request?.timestamp || '');
    if (!ts || Math.abs(now - ts) > 150 * 1000) throw new Error('Alexa request is too old');
  }

  async certChain(url) {
    const hit = this.certs.get(url);
    if (hit && Date.now() - hit.at < CERT_TTL) return hit.chain;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error('Could not fetch Alexa certificate');
    const pem = await res.text();
    const chain = (pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || []).map((c) => new crypto.X509Certificate(c));
    if (!chain.length) throw new Error('Empty Alexa certificate');
    this.certs.set(url, { chain, at: Date.now() });
    return chain;
  }

  // ---------- signed stream links for the Echo ----------
  streamUrl(itemId) {
    const exp = Math.floor(Date.now() / 1000) + STREAM_TTL;
    const sig = crypto.createHmac('sha256', this.secret).update(`${itemId}.${exp}`).digest('base64url');
    return `${this.publicUrl}/alexa/stream/${encodeURIComponent(itemId)}?e=${exp}&s=${sig}`;
  }

  checkStream(itemId, exp, sig) {
    if (!exp || Number(exp) < Date.now() / 1000) return false;
    const want = crypto.createHmac('sha256', this.secret).update(`${itemId}.${exp}`).digest('base64url');
    const a = Buffer.from(String(sig || '')); const b = Buffer.from(want);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  jellyfinHeaders() { return { Authorization: this.jellyfin.authHeader() }; }

  // Jellyfin URL the proxy fetches: always MP3 320k, which every Alexa device plays.
  jellyfinUrl(itemId) {
    const j = this.jellyfin;
    return `${j.base}/Audio/${encodeURIComponent(itemId)}/stream.mp3?audioCodec=mp3&audioBitRate=320000&maxAudioSampleRate=48000`;
  }

  // ---------- skill logic ----------
  async handle(body) {
    const appId = body?.context?.System?.application?.applicationId || body?.session?.application?.applicationId;
    if (!this.skillId || appId !== this.skillId) throw Object.assign(new Error('Unknown skill'), { status: 403 });
    const req = body.request || {};
    const device = body.context?.System?.device?.deviceId || 'default';
    const type = req.type || '';

    if (type === 'LaunchRequest') {
      const picked = this.onLaunch(device);
      if (picked) {
        this.queues.set(device, picked);
        this.onChange();
        return { version: '1.0', response: { shouldEndSession: true, directives: [this.playDirective(picked, 'REPLACE_ALL')] } };
      }
    }
    if (type === 'LaunchRequest') return speak('MusicBox is ready. Say an album, artist or playlist, like: play Rumours.', true);
    if (type === 'SessionEndedRequest') return { version: '1.0', response: {} };
    if (type.startsWith('AudioPlayer.')) return this.audioEvent(device, req);
    if (type.startsWith('PlaybackController.')) {
      const cmd = type.split('.')[1].replace('CommandIssued', '');
      return this.control(device, cmd === 'Play' ? 'resume' : cmd === 'Pause' ? 'pause' : cmd === 'Next' ? 'next' : 'previous', body, true);
    }
    if (type === 'System.ExceptionEncountered') return { version: '1.0', response: {} };
    if (type !== 'IntentRequest') return speak("Sorry, I didn't get that.");

    const intent = req.intent?.name || '';
    const slot = (n) => req.intent?.slots?.[n]?.value || '';
    switch (intent) {
      case 'PlayAlbumIntent': return this.play(device, 'album', slot('album'));
      case 'PlayArtistIntent': return this.play(device, 'artist', slot('artist'));
      case 'PlayPlaylistIntent': return this.play(device, 'playlist', slot('playlist'));
      case 'PlaySongIntent': return this.play(device, 'song', slot('song'));
      case 'ShuffleIntent': return this.play(device, 'shuffle', '');
      case 'AMAZON.PauseIntent': case 'AMAZON.StopIntent': case 'AMAZON.CancelIntent': return this.control(device, 'pause', body);
      case 'AMAZON.ResumeIntent': return this.control(device, 'resume', body);
      case 'AMAZON.NextIntent': return this.control(device, 'next', body);
      case 'AMAZON.PreviousIntent': return this.control(device, 'previous', body);
      case 'AMAZON.StartOverIntent': return this.control(device, 'startover', body);
      case 'WhatIsPlayingIntent': {
        const q = this.queues.get(device);
        const t = q?.tracks[q.index];
        return speak(t ? `This is ${t.title} by ${t.artist}.` : 'Nothing from MusicBox is playing.');
      }
      case 'AMAZON.HelpIntent': return speak('You can say: play the album Rumours, play music by Fleetwood Mac, play my playlist Sunday Morning, or shuffle my music.', true);
      case 'AMAZON.FallbackIntent': return speak("Sorry, I can play an album, an artist or a playlist from your Jellyfin library. What would you like?", true);
      default: return speak("Sorry, MusicBox can't do that yet.");
    }
  }

  async play(device, kind, name) {
    if (!this.jellyfin.configured) return speak("MusicBox isn't connected to Jellyfin yet.");
    let tracks = [];
    let label = '';
    if (kind === 'shuffle') {
      const uid = await this.jellyfin.user();
      const r = await this.jellyfin.api(`/Users/${uid}/Items`, { Recursive: true, IncludeItemTypes: 'Audio', SortBy: 'Random', Limit: 100, Fields: 'MediaSources' });
      tracks = r.Items || [];
      label = 'your music on shuffle';
    } else {
      if (!name) return speak(`Which ${kind} would you like?`, true);
      const r = await this.jellyfin.search(name);
      const pick = best(kind === 'song' ? r.songs : kind === 'album' ? r.albums : kind === 'artist' ? r.artists : r.playlists, name)
        || (kind === 'album' ? best(r.playlists, name) : kind === 'playlist' ? best(r.albums, name) : null);
      if (!pick) return speak(`I couldn't find ${name} in your Jellyfin library.`);
      tracks = await this.jellyfin.tracksFor(kind, pick.id);
      if (kind === 'artist') tracks = shuffle(tracks);
      label = kind === 'artist' ? `music by ${pick.title}` : `${pick.title}${pick.artist ? ` by ${pick.artist}` : ''}`;
    }
    if (!tracks.length) return speak(`There's nothing to play in ${name || 'your library'}.`);
    const q = this.makeQueue(tracks);
    this.queues.set(device, q);
    return { version: '1.0', response: { outputSpeech: plain(`Playing ${label}.`), shouldEndSession: true, directives: [this.playDirective(q, 'REPLACE_ALL')] } };
  }

  makeQueue(items, start = 0) {
    const from = start < 300 ? 0 : start; // long lists are cut to 300 songs, keeping the chosen one
    return {
      tracks: items.slice(from, from + 300).map((it) => ({
        id: it.Id, title: it.Name, artist: (it.Artists || []).join(', ') || it.AlbumArtist || '', album: it.Album || '',
        art: this.jellyfin.image(it.ImageTags?.Primary ? it.Id : it.AlbumId, it.ImageTags?.Primary || it.AlbumPrimaryImageTag) || '',
        duration: Math.round((it.RunTimeTicks || 0) / 1e7),
      })),
      index: Math.max(0, Math.min(start - from, items.length - 1)), state: 'PLAYING', offset: 0, at: Date.now(),
    };
  }

  playDirective(q, behavior, offset = 0, expectedPrevious) {
    const t = q.tracks[q.index];
    const token = `${q.index}:${t.id}`;
    return {
      type: 'AudioPlayer.Play', playBehavior: behavior,
      audioItem: {
        stream: { url: this.streamUrl(t.id), token, offsetInMilliseconds: offset, ...(expectedPrevious ? { expectedPreviousToken: expectedPrevious } : {}) },
        metadata: { title: t.title, subtitle: [t.artist, t.album].filter(Boolean).join(' · '), ...(t.art && /^https:/.test(t.art) ? { art: { sources: [{ url: t.art }] } } : {}) },
      },
    };
  }

  control(device, action, req, silent = false) {
    const q = this.queues.get(device);
    const reply = (directives, text) => ({ version: '1.0', response: { ...(text && !silent ? { outputSpeech: plain(text) } : {}), shouldEndSession: true, directives } });
    if (action === 'pause') return reply([{ type: 'AudioPlayer.Stop' }]);
    if (!q) return reply([], 'Nothing from MusicBox is playing. Ask me to play an album, artist or playlist.');
    const offset = Number(req?.context?.AudioPlayer?.offsetInMilliseconds) || 0; // req is the whole Alexa request body
    if (action === 'resume') return reply([this.playDirective(q, 'REPLACE_ALL', offset)]);
    if (action === 'startover') return reply([this.playDirective(q, 'REPLACE_ALL', 0)]);
    if (action === 'next') {
      if (q.index >= q.tracks.length - 1) return reply([], "That's the last song.");
      q.index++;
      return reply([this.playDirective(q, 'REPLACE_ALL')]);
    }
    if (action === 'previous') {
      if (q.index > 0) q.index--;
      return reply([this.playDirective(q, 'REPLACE_ALL')]);
    }
    return reply([]);
  }

  audioEvent(device, req) {
    const q = this.queues.get(device);
    const ok = { version: '1.0', response: {} };
    if (!q) return ok;
    const [idx, id] = String(req.token || '').split(':');
    if (q.tracks[Number(idx)]?.id !== id) return ok; // about an older queue
    const mark = (state) => { Object.assign(q, { state, index: Number(idx), offset: Number(req.offsetInMilliseconds) || 0, at: Date.now() }); this.onChange(); };
    if (req.type === 'AudioPlayer.PlaybackStarted') mark('PLAYING');
    if (req.type === 'AudioPlayer.PlaybackStopped' && Number(idx) === q.index) mark('PAUSED');
    if ((req.type === 'AudioPlayer.PlaybackFinished' && Number(idx) >= q.tracks.length - 1) || req.type === 'AudioPlayer.PlaybackFailed') mark('STOPPED');
    if (req.type === 'AudioPlayer.PlaybackNearlyFinished') {
      const cur = Number(idx);
      if (cur + 1 < q.tracks.length) {
        const nextQ = { ...q, index: cur + 1 };
        return { version: '1.0', response: { directives: [this.playDirective(nextQ, 'ENQUEUE', 0, req.token)] } };
      }
    }
    return ok;
  }
}

function tls_trusts(root) {
  // The chain must end in a certificate that one of Node's bundled root CAs vouches for
  // (or is one of them).
  for (const pem of ROOTS()) {
    const ca = new crypto.X509Certificate(pem);
    if (ca.fingerprint256 === root.fingerprint256) return true;
    if (root.checkIssued(ca) && root.verify(ca.publicKey)) return true;
  }
  return false;
}
let rootCache;
function ROOTS() {
  if (!rootCache) rootCache = [...tls.rootCertificates];
  return rootCache;
}

function plain(text) { return { type: 'PlainText', text }; }
function speak(text, listen = false) {
  return { version: '1.0', response: { outputSpeech: plain(text), shouldEndSession: !listen, ...(listen ? { reprompt: { outputSpeech: plain('What would you like to hear?') } } : {}) } };
}
const norm = (s) => String(s || '').toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
function best(items, name) {
  if (!items?.length) return null;
  const n = norm(name);
  return items.find((x) => norm(x.title) === n) || items.find((x) => norm(x.title).startsWith(n)) || items.find((x) => norm(x.title).includes(n)) || items[0];
}
function shuffle(a) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
