// Echo and other Alexa speakers, listed next to the Sonos rooms.
//
// Amazon has no official way for an app to start music on an Echo, so this
// signs in to Amazon the way the Alexa app does (the alexa-remote2 package).
// It is unofficial: Amazon can change it, and may ask for a new sign-in.
//
// Jellyfin music: MusicBox leaves the chosen songs waiting, tells the Echo to
// "open music box", and the MusicBox skill (alexa.js) then plays exactly those.
// Apple Music and Spotify: the Echo is asked to play it by name from the
// account linked in the Alexa app.

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EXPIRED = 'Sign-in expired';
const PREFIX = 'echo:';
const SERVICES = { apple: 'apple music', spotify: 'spotify' };
const err = (message, status = 400) => Object.assign(new Error(message), { status });
// Only plain words reach the Echo, so a title can't smuggle in anything else.
const words = (s) => String(s || '').replace(/[^\p{L}\p{N}\s'&-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

function lanAddress() {
  const all = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  return all.find((a) => a.startsWith('192.168.')) || all.find((a) => a.startsWith('10.')) || all[0] || '127.0.0.1';
}

export class EchoManager extends EventEmitter {
  constructor({ skill, dataDir, log, loadLibrary } = {}) {
    super();
    this.skill = skill;
    this.log = log || console;
    this.file = path.join(dataDir, 'amazon.json');
    this.load = loadLibrary || (async () => (await import('alexa-remote2')).default);
    this.page = process.env.AMAZON_PAGE || 'amazon.co.uk';
    this.loginPort = Number(process.env.AMAZON_LOGIN_PORT || 3467);
    this.loginMs = Number(process.env.AMAZON_LOGIN_MS || 10 * 60000);
    this.openMs = Number(process.env.ECHO_OPEN_MS || 15000);
    this.devices = new Map(); // serial -> { name, model, online, volume, mute, info, infoAt }
    this.state = 'out'; // out | connecting | signing-in | ready | error
    this.error = '';
    this.waiting = null; // the songs the next "open music box" should play
    this.lock = Promise.resolve();
    this.saved = {};
    try { this.saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch {}
    this.saved.skillIds ||= {}; // the skill's own id for each Echo -> serial
    skill.onLaunch = (deviceId) => this.claim(deviceId);
    skill.onChange = () => this.emit('change');
  }

  static isEcho(id) { return String(id || '').startsWith(PREFIX); }

  status() {
    return {
      state: this.state, error: this.error, signedIn: this.state === 'ready',
      loginUrl: this.state === 'signing-in' ? this.loginUrl : '',
      speakers: [...this.devices.values()].map((d) => ({ name: d.name, model: d.model, online: d.online })),
    };
  }

  persist() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.saved), { mode: 0o600 });
    fs.renameSync(`${this.file}.tmp`, this.file);
  }

  set(state, error = '') {
    this.state = state; this.error = error;
    this.emit('change');
  }

  // ---------- sign-in ----------
  start() {
    if (this.saved.login) this.connect(false).catch((e) => this.set('error', e.message));
  }

  async signIn() {
    if (this.state === 'signing-in') return this.status();
    await this.connect(true);
    return this.status();
  }

  // Resolves when signed in, or (interactive) once Amazon's login page is ready to open.
  async connect(interactive) {
    this.close();
    const Remote = await this.load();
    const remote = new Remote();
    this.remote = remote;
    const host = process.env.AMAZON_LOGIN_HOST || lanAddress();
    this.loginUrl = `http://${host}:${this.loginPort}/`;
    this.set(interactive ? 'signing-in' : 'connecting');
    const current = () => this.remote === remote;

    remote.on('cookie', () => {
      if (!current() || !remote.cookieData?.refreshToken) return;
      this.saved.login = { ...remote.cookieData, macDms: remote.macDms || remote.cookieData.macDms };
      try { this.persist(); } catch (e) { this.log.warn(`amazon: could not save the sign-in: ${e.message}`); }
    });
    remote.on('ws-volume-change', (e) => this.patch(e.deviceSerialNumber, { volume: e.volume, mute: !!e.isMuted }));
    remote.on('ws-device-connection-change', (e) => this.patch(e.deviceSerialNumber, { online: e.connectionState === 'ONLINE' }));
    for (const ev of ['ws-audio-player-state-change', 'ws-media-change', 'ws-media-queue-change']) remote.on(ev, (e) => this.refreshSoon(e.deviceSerialNumber));
    // This one doesn't say which Echo it is about.
    remote.on('ws-now-playing-updated', () => { for (const [serial, d] of this.devices) if (d.info) this.refreshSoon(serial); });
    remote.on('ws-error', (e) => this.log.debug?.('amazon push:', e?.message || e));

    const login = this.saved.login;
    const options = {
      amazonPage: this.page, acceptLanguage: 'en-GB', amazonPageProxyLanguage: 'en_GB', deviceAppName: 'MusicBox',
      formerDataStorePath: `${this.file}.device`, usePushConnection: true, bluetooth: false, notifications: false,
      setupProxy: interactive, proxyOnly: true, proxyOwnIp: host, proxyPort: this.loginPort,
      proxyCloseWindowHTML: '<h2>Signed in. You can close this page and go back to MusicBox.</h2>',
      ...(login && !interactive ? { cookie: login, formerRegistrationData: login, macDms: login.macDms } : {}),
    };
    // The package would otherwise open its login page on the network whenever a
    // sign-in expires, with nobody there to use it.
    const noLogin = () => { remote.generateCookie = (_e, _p, cb) => cb(new Error(EXPIRED)); };
    if (!interactive) noLogin();
    if (interactive) {
      this.loginTimer = setTimeout(() => { if (current() && this.state === 'signing-in') { this.close(); this.set('out', 'The Amazon sign-in timed out. Please try again.'); } }, this.loginMs);
    }
    return new Promise((resolve, reject) => {
      const done = (e) => {
        if (!current()) return resolve();
        if (e) {
          // The library reports "please open http://…" as an error while it waits for the login.
          if (interactive && this.state === 'signing-in' && /please open http/i.test(e.message || '')) return resolve();
          if (!interactive) { this.lost(e); return resolve(); }
          this.close();
          this.log.warn(`amazon: ${e.message}`);
          this.set('error', `Amazon sign-in didn't work: ${e.message}`);
          return reject(err(this.error));
        }
        clearTimeout(this.loginTimer);
        noLogin();
        remote.stopProxyServer();
        this.set('ready');
        this.refresh().catch((x) => this.log.warn(`amazon: ${x.message}`));
        clearInterval(this.timer);
        this.timer = setInterval(() => this.refresh().catch(() => {}), 5 * 60000);
        this.timer.unref?.();
        resolve();
      };
      // The second callback hears about the routine renewal every few days.
      try { remote.init(options, done, (e) => { if (e && current()) this.lost(e); }); } catch (e) { done(e); }
    });
  }

  // The saved sign-in stopped working: for good, or just while the internet is down?
  lost(e) {
    this.close();
    this.log.warn(`amazon: ${e.message}`);
    if (e.message === EXPIRED) return this.set('error', 'Amazon needs you to sign in again.');
    this.set('error', 'Can\'t reach Amazon right now. Trying again in a few minutes.');
    this.retry = setTimeout(() => this.start(), 5 * 60000);
    this.retry.unref?.();
    return undefined;
  }

  close() {
    clearTimeout(this.loginTimer); clearTimeout(this.retry); clearInterval(this.timer);
    const r = this.remote;
    this.remote = null;
    this.devices.forEach((d) => clearTimeout(d.soon));
    this.devices.clear();
    try { r?.stopProxyServer(); } catch {}
    try { r?.stop(); } catch {}
  }

  signOut() {
    this.close();
    this.saved = { skillIds: {} };
    for (const f of [this.file, `${this.file}.device`]) try { fs.rmSync(f, { force: true }); } catch {}
    this.set('out');
    return this.status();
  }

  // ---------- talking to Amazon ----------
  call(method, ...args) {
    const r = this.remote;
    if (!r || this.state !== 'ready') return Promise.reject(err('Sign in to Amazon in Settings to use your Echo speakers'));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(err('Amazon took too long to answer')), 12000);
      try { r[method](...args, (e, res) => { clearTimeout(t); if (e) reject(err(`Amazon said: ${e.message || e}`)); else resolve(res); }); } catch (e) { clearTimeout(t); reject(e); }
    });
  }

  say(serial, text) { return this.call('sendSequenceCommand', serial, 'textCommand', text); }

  async refresh() {
    const list = (await this.call('getDevices'))?.devices || [];
    const volumes = (await this.call('getAllDeviceVolumes').catch(() => null))?.volumes || [];
    const seen = new Set();
    for (const x of list) {
      const caps = x.capabilities || [];
      // Speakers only: no phones with the Alexa app, no multi-room groups, no remotes.
      if (!caps.includes('AUDIO_PLAYER') || (x.clusterMembers || []).length || ['WHA', 'VOX', 'MOBILE_APP'].includes(x.deviceFamily)) continue;
      seen.add(x.serialNumber);
      const d = this.devices.get(x.serialNumber) || { volume: 0, mute: false, info: null };
      const v = volumes.find((y) => y.dsn === x.serialNumber);
      Object.assign(d, { name: x.accountName || 'Echo', model: x.deviceTypeFriendlyName || 'Alexa speaker', online: x.online !== false });
      if (v && v.speakerVolume != null) { d.volume = v.speakerVolume; d.mute = !!v.speakerMuted; }
      this.devices.set(x.serialNumber, d);
    }
    for (const serial of this.devices.keys()) if (!seen.has(serial)) this.devices.delete(serial);
    this.emit('change');
    for (const [serial, d] of [...this.devices]) if (d.online) await this.refreshPlayer(serial);
  }

  async refreshPlayer(serial) {
    const d = this.devices.get(serial);
    if (!d) return;
    const p = (await this.call('getPlayerInfo', serial).catch(() => null))?.playerInfo;
    d.info = p && ['PLAYING', 'PAUSED'].includes(p.state) && p.infoText?.title ? p : null;
    d.infoAt = Date.now();
    this.emit('change');
  }

  // Several pushes arrive for one song change; ask Amazon once, after they settle.
  refreshSoon(serial) {
    const d = this.devices.get(serial);
    if (!d) return;
    clearTimeout(d.soon);
    d.soon = setTimeout(() => this.refreshPlayer(serial), 1200);
    d.soon.unref?.();
  }

  patch(serial, change) {
    const d = this.devices.get(serial);
    if (d) { Object.assign(d, change); this.emit('change'); }
  }

  // ---------- what the app shows ----------
  skillQueue(serial) {
    for (const [deviceId, s] of Object.entries(this.saved.skillIds)) {
      const q = s === serial && this.skill.queues.get(deviceId);
      if (q && (q.state === 'PLAYING' || q.state === 'PAUSED')) return q;
    }
    return null;
  }

  // MusicBox's own queue, unless the Echo has moved on to something else since.
  activeQueue(serial, d) {
    const q = this.skillQueue(serial);
    if (!q || q.state === 'PLAYING') return q;
    const other = d.info?.state === 'PLAYING' && d.info.infoText.title !== q.tracks[q.index]?.title;
    return other ? null : q;
  }

  snapshot(serial, d) {
    const id = PREFIX + serial;
    const q = this.activeQueue(serial, d);
    let now = { state: 'STOPPED', title: '', artist: '', album: '', art: '', position: 0, duration: 0, queueLength: 0, source: 'none', service: '' };
    const since = (playing, at) => (playing ? (Date.now() - at) / 1000 : 0);
    if (q) {
      const t = q.tracks[q.index];
      const playing = q.state === 'PLAYING';
      now = {
        state: playing ? 'PLAYING' : 'PAUSED_PLAYBACK', title: t.title, artist: t.artist, album: t.album, art: t.art,
        position: Math.round((q.offset || 0) / 1000 + since(playing, q.at)), duration: t.duration || 0,
        trackNumber: q.index + 1, queueLength: q.tracks.length, source: 'queue', service: 'jellyfin',
      };
    } else if (d.info) {
      const p = d.info;
      const playing = p.state === 'PLAYING';
      now = {
        state: playing ? 'PLAYING' : 'PAUSED_PLAYBACK', title: p.infoText.title || '', artist: p.infoText.subText1 || '', album: p.infoText.subText2 || '',
        art: p.mainArt?.url || '', position: Math.round((p.progress?.mediaProgress || 0) + since(playing, d.infoAt)), duration: Math.round(p.progress?.mediaLength || 0),
        queueLength: 0, source: 'alexa', service: p.provider?.providerName || 'Alexa',
      };
    }
    if (now.duration) now.position = Math.min(now.position, now.duration);
    return {
      id, coordinator: id, name: d.name, members: [id], echo: true, model: d.model, online: d.online, volume: d.volume, mute: d.mute,
      now: { station: '', trackNumber: 0, shuffle: false, repeat: 'off', canSeek: false, ...now },
    };
  }

  list() { return [...this.devices].map(([s, d]) => this.snapshot(s, d)).sort((a, b) => a.name.localeCompare(b.name)); }

  find(id) {
    const serial = String(id).slice(PREFIX.length);
    const d = this.devices.get(serial);
    if (!d) throw err(this.state === 'ready' ? 'That Echo is no longer on your Amazon account' : 'Sign in to Amazon in Settings to use your Echo speakers', 404);
    return { serial, d };
  }

  queue(id) {
    const { serial, d } = this.find(id);
    const items = (this.activeQueue(serial, d)?.tracks || []).map((t, i) => ({ index: i + 1, title: t.title, artist: t.artist, album: t.album, art: t.art, duration: t.duration }));
    return { items, total: items.length, echo: true };
  }

  // ---------- control ----------
  async control(id, action, value) {
    const { serial, d } = this.find(id);
    if (action === 'volume') {
      const volume = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
      await this.call('sendSequenceCommand', serial, 'volume', volume);
      return this.patch(serial, { volume, mute: false });
    }
    if (action === 'mute') {
      // Alexa has no mute command, so turn it down and remember where it was.
      if (value) {
        const before = d.volume;
        await this.call('sendSequenceCommand', serial, 'volume', 0);
        return this.patch(serial, { before, volume: 0, mute: true });
      }
      const volume = d.volume || d.before || 30;
      await this.call('sendSequenceCommand', serial, 'volume', volume);
      return this.patch(serial, { volume, mute: false });
    }
    const q = this.activeQueue(serial, d);
    if (action === 'track' && q) { // a tap in the queue: start the same songs from there
      const index = Math.max(0, Math.min(q.tracks.length - 1, Number(value) - 1));
      return this.give(serial, d, { ...q, index, state: 'PLAYING', offset: 0, at: Date.now() });
    }
    const playing = q ? q.state === 'PLAYING' : d.info?.state === 'PLAYING';
    if (action === 'toggle') action = playing ? 'pause' : 'play';
    if (action === 'stop') action = 'pause';
    if (!['play', 'pause', 'next', 'previous'].includes(action)) throw err(`MusicBox can't do that on an Echo`);
    if (!q && !d.info) {
      if (action === 'play') throw err(`Nothing is playing on ${d.name}. Pick some music first.`);
      return undefined;
    }
    // While the skill is playing, Alexa passes these plain words on to it.
    if (q) await this.say(serial, { play: 'resume', pause: 'pause', next: 'next', previous: 'previous' }[action]);
    else { await this.call('sendCommand', serial, action, null); this.refreshSoon(serial); }
    return undefined;
  }

  // ---------- playing ----------
  ready(id) {
    const { serial, d } = this.find(id);
    if (!d.online) throw err(`${d.name} is offline`);
    return { serial, d };
  }

  playTracks(id, tracks, start = 0) {
    const { serial, d } = this.ready(id);
    if (!this.skill.status().configured) throw err('To play Jellyfin music on an Echo, first set up the MusicBox skill (public address and skill ID) in Settings › Alexa.');
    if (!tracks.length) throw err('There is nothing to play there');
    return this.give(serial, d, this.skill.makeQueue(tracks, start));
  }

  // One at a time: the next Echo to open the skill gets the waiting songs.
  give(serial, d, q) {
    const run = this.lock.then(() => this.hand(serial, d, q));
    this.lock = run.catch(() => {});
    return run;
  }

  async hand(serial, d, q) {
    let timer;
    const claimed = new Promise((resolve, reject) => {
      this.waiting = { serial, q, resolve };
      timer = setTimeout(() => reject(err(`${d.name} didn't open MusicBox. Say "Alexa, open music box" to it. If it can't, check the skill in Settings › Alexa.`)), this.openMs);
    });
    claimed.catch(() => {});
    try {
      await this.say(serial, 'open music box');
      await claimed;
    } finally { clearTimeout(timer); this.waiting = null; }
  }

  // The skill was opened on a device: hand over the waiting songs if they're for it.
  claim(deviceId) {
    const w = this.waiting;
    if (!w) return null;
    const known = this.saved.skillIds[deviceId];
    if (known && known !== w.serial) return null; // someone opened it on another Echo
    if (!known) {
      this.saved.skillIds[deviceId] = w.serial;
      try { this.persist(); } catch {}
    }
    this.waiting = null;
    w.resolve();
    return w.q;
  }

  // Apple Music and Spotify, by name, from the account linked in the Alexa app.
  async playNamed(id, source, { type, title, artist, shuffle }) {
    const { serial } = this.ready(id);
    const name = words(title);
    if (!name) throw err('There is nothing to play there');
    const by = artist ? ` by ${words(artist)}` : '';
    const what = { album: `the album ${name}${by}`, song: `the song ${name}${by}`, playlist: `the playlist ${name}`, artist: `music by ${name}` }[type];
    if (!what) throw err('That can\'t be played on an Echo');
    await this.say(serial, `${shuffle ? 'shuffle' : 'play'} ${what} on ${SERVICES[source]}`);
    this.refreshSoon(serial);
    return { ok: true };
  }
}
