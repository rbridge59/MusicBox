// Direct control of Sonos S1 speakers over the local network (UPnP/SOAP on
// port 1400). No Sonos cloud, Home Assistant or Music Assistant involved.

import dgram from 'node:dgram';
import { EventEmitter } from 'node:events';
import {
  escapeXml, tag, attr, elements, parseDidl, unescapeXml, hmsToSeconds, secondsToHms,
} from './xml.js';

const SERVICES = {
  AVTransport: ['/MediaRenderer/AVTransport/Control', 'urn:schemas-upnp-org:service:AVTransport:1'],
  RenderingControl: ['/MediaRenderer/RenderingControl/Control', 'urn:schemas-upnp-org:service:RenderingControl:1'],
  GroupRenderingControl: ['/MediaRenderer/GroupRenderingControl/Control', 'urn:schemas-upnp-org:service:GroupRenderingControl:1'],
  ZoneGroupTopology: ['/ZoneGroupTopology/Control', 'urn:schemas-upnp-org:service:ZoneGroupTopology:1'],
  ContentDirectory: ['/MediaServer/ContentDirectory/Control', 'urn:schemas-upnp-org:service:ContentDirectory:1'],
};

const STREAM_PREFIXES = [
  'x-sonosapi-stream:', 'x-sonosapi-radio:', 'x-sonosapi-hls:', 'x-sonosapi-hls-static:',
  'x-rincon-mp3radio:', 'aac:', 'hls-radio:', 'x-rincon-stream:', 'x-sonos-htastream:',
];

const ENQUEUE_RETRIES = 3;
const ENQUEUE_RETRY_MS = Number(process.env.ENQUEUE_RETRY_MS || 1500);

export class SoapError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// Queue changes on S1 speakers can take a long time for big playlists or
// whole library folders, so those calls get much longer to answer.
const SLOW_ACTIONS = {
  AddURIToQueue: 60000,
  AddMultipleURIsToQueue: 60000,
  RemoveAllTracksFromQueue: 30000,
  SetAVTransportURI: 30000,
  Browse: 20000,
};

export async function soap(host, service, action, args = {}, timeoutMs) {
  const [path, urn] = SERVICES[service];
  const body = Object.entries(args).map(([k, v]) => `<${k}>${escapeXml(v)}</${k}>`).join('');
  const envelope = '<?xml version="1.0" encoding="utf-8"?>'
    + '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">'
    + `<s:Body><u:${action} xmlns:u="${urn}">${body}</u:${action}></s:Body></s:Envelope>`;
  const res = await fetch(`http://${host}:1400${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPACTION: `"${urn}#${action}"` },
    body: envelope,
    signal: AbortSignal.timeout(timeoutMs ?? SLOW_ACTIONS[action] ?? 15000),
  }).catch((err) => {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new SoapError(`The speaker at ${host} took too long to answer (${action})`, '', 504);
    }
    throw new SoapError(`Couldn't reach the speaker at ${host} (${action})`, '', 502);
  });
  const text = await res.text();
  if (!res.ok) {
    const code = tag(text, 'errorCode');
    throw new SoapError(`${service}.${action} failed on ${host} (UPnP error ${code || res.status})`, code, res.status);
  }
  const inner = new RegExp(`<u:${action}Response[^>]*>([\\s\\S]*?)</u:${action}Response>`).exec(text);
  const out = {};
  const xml = inner ? inner[1] : '';
  const re = /<(\w+)>([\s\S]*?)<\/\1>|<(\w+)\s*\/>/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[1]) out[m[1]] = unescapeXml(m[2]);
    else out[m[3]] = '';
  }
  return out;
}

function hostOf(location) {
  try { return new URL(location).hostname; } catch { return ''; }
}

export function ssdpDiscover(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const found = new Set();
    let sock;
    try {
      sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    } catch {
      resolve([]);
      return;
    }
    const msg = Buffer.from([
      'M-SEARCH * HTTP/1.1',
      'HOST: 239.255.255.250:1900',
      'MAN: "ssdp:discover"',
      'MX: 1',
      'ST: urn:schemas-upnp-org:device:ZonePlayer:1',
      '', '',
    ].join('\r\n'));
    sock.on('message', (buf) => {
      const loc = /LOCATION:\s*(\S+)/i.exec(buf.toString());
      if (loc) found.add(hostOf(loc[1]));
    });
    sock.on('error', () => {});
    sock.bind(() => {
      try {
        sock.setBroadcast(true);
        sock.send(msg, 1900, '239.255.255.250');
        setTimeout(() => { try { sock.send(msg, 1900, '239.255.255.250'); } catch {} }, 600);
      } catch {}
    });
    setTimeout(() => {
      try { sock.close(); } catch {}
      resolve([...found].filter(Boolean));
    }, timeoutMs);
  });
}

function cleanArt(art, host) {
  if (!art) return '';
  if (art.startsWith('/')) return `http://${host}:1400${art}`;
  return art;
}

function sourceOf(uri) {
  if (!uri) return 'none';
  if (uri.startsWith('x-rincon-stream:')) return 'linein';
  if (uri.startsWith('x-sonos-htastream:')) return 'tv';
  if (uri.startsWith('x-rincon-queue:')) return 'queue';
  if (STREAM_PREFIXES.some((p) => uri.startsWith(p))) return 'radio';
  return 'stream';
}

export function serviceOf(uri) {
  const sid = /[?&]sid=(\d+)/.exec(uri || '')?.[1];
  if (sid === '204') return 'Apple Music';
  if (sid === '254') return 'TuneIn';
  if (sid === '303') return 'BBC Sounds';
  if (sid === '12' || sid === '9') return 'Spotify';
  if (sid === '201') return 'Amazon Music';
  if (/\/Audio\/[^/]+\/stream/i.test(uri || '')) return 'Jellyfin';
  return '';
}

export class SonosSystem extends EventEmitter {
  constructor({ seeds = [], pollMs = 1500, log = console } = {}) {
    super();
    this.seeds = seeds;
    this.pollMs = pollMs;
    this.log = log;
    this.players = new Map(); // uuid -> {uuid, name, host, model, lineIn, tv}
    this.groups = []; // [{id, coordinator, members:[uuid]}]
    this.status = new Map(); // coordinator uuid -> now playing
    this.volumes = new Map(); // uuid -> {volume, mute}
    this.descCache = new Map(); // host -> description
    this.lastTopology = 0;
    this.knownHosts = new Set(seeds);
    this.appleAccount = null; // {sn, token}
    this.spotifyAccount = null; // {sn, token}
    this.nextPoll = new Map(); // group id -> time of its next check
    this.pollFailures = new Map();
    this.mediaCache = new Map(); // group id -> {at, uri, mi, ts}
    this.error = '';
  }

  async start() {
    await this.refreshTopology(true);
    this.timer = setInterval(() => this.tick().catch(() => {}), this.pollMs);
  }

  stop() { clearInterval(this.timer); }

  anyHost() {
    for (const p of this.players.values()) if (p.online !== false) return p.host;
    return [...this.knownHosts][0];
  }

  async describe(host) {
    if (this.descCache.has(host)) return this.descCache.get(host);
    const res = await fetch(`http://${host}:1400/xml/device_description.xml`, { signal: AbortSignal.timeout(4000) });
    const xml = await res.text();
    const d = {
      model: tag(xml, 'modelName') || tag(xml, 'displayName'),
      modelNumber: tag(xml, 'modelNumber'),
      software: tag(xml, 'softwareVersion') || tag(xml, 'displayVersion'),
      lineIn: xml.includes('urn:schemas-upnp-org:service:AudioIn:1'),
      tv: xml.includes('urn:schemas-upnp-org:service:HTControl:1'),
    };
    this.descCache.set(host, d);
    return d;
  }

  async refreshTopology(discover = false) {
    let hosts = [...this.knownHosts];
    if (discover || hosts.length === 0) {
      const found = await ssdpDiscover();
      found.forEach((h) => this.knownHosts.add(h));
      hosts = [...this.knownHosts];
    }
    for (const p of this.players.values()) if (!hosts.includes(p.host)) hosts.unshift(p.host);
    let state = null;
    for (const host of hosts) {
      try {
        const r = await soap(host, 'ZoneGroupTopology', 'GetZoneGroupState', {}, 4000);
        state = r.ZoneGroupState;
        break;
      } catch (e) {
        this.log.debug?.(`topology from ${host} failed: ${e.message}`);
      }
    }
    if (!state) {
      this.error = hosts.length
        ? `Could not reach any Sonos speaker (${hosts.join(', ')})`
        : 'No Sonos speakers found. Set SONOS_HOSTS to one speaker IP.';
      this.emit('change');
      return;
    }
    this.error = '';
    const groups = [];
    const seen = new Set();
    for (const g of elements(state, 'ZoneGroup')) {
      const open = /^<[^>]*>/.exec(g)[0];
      const coordinator = attr(open, 'Coordinator');
      const members = [];
      for (const mXml of elements(g, 'ZoneGroupMember')) {
        const mOpen = /^<[^>]*>/.exec(mXml)[0];
        if (attr(mOpen, 'Invisible') === '1' || attr(mOpen, 'IsZoneBridge') === '1') continue;
        const uuid = attr(mOpen, 'UUID');
        const host = hostOf(attr(mOpen, 'Location'));
        const name = attr(mOpen, 'ZoneName');
        if (!uuid || !host) continue;
        seen.add(uuid);
        this.knownHosts.add(host);
        const prev = this.players.get(uuid) || {};
        let desc = {};
        try { desc = await this.describe(host); } catch {}
        this.players.set(uuid, {
          ...prev, uuid, host, name, online: true,
          model: desc.model || prev.model || '', lineIn: !!desc.lineIn, tv: !!desc.tv,
          software: attr(mOpen, 'SoftwareVersion') || desc.software || '',
        });
        members.push(uuid);
      }
      if (members.length && members.includes(coordinator)) {
        // Coordinator first, then the others by name.
        members.sort((a, b) => (a === coordinator ? -1 : b === coordinator ? 1
          : this.players.get(a).name.localeCompare(this.players.get(b).name)));
        groups.push({ id: coordinator, coordinator, members });
      }
    }
    for (const [uuid, p] of this.players) if (!seen.has(uuid)) p.online = false;
    groups.sort((a, b) => this.players.get(a.coordinator).name.localeCompare(this.players.get(b.coordinator).name));
    this.groups = groups;
    this.lastTopology = Date.now();
    for (const id of [...this.status.keys()]) if (!groups.find((g) => g.id === id)) this.status.delete(id);
    this.emit('change');
  }

  coordinatorFor(uuid) {
    const g = this.groups.find((x) => x.members.includes(uuid));
    return g ? g.coordinator : uuid;
  }

  host(uuid) {
    const p = this.players.get(uuid);
    if (!p) throw new SoapError(`Unknown speaker ${uuid}`, '', 404);
    return p.host;
  }

  // S1 speakers share a wireless mesh (SonosNet) with the music itself, so
  // checking is kept light: a playing room every 2 ticks (3 s by default), an
  // idle room every 10 ticks (15 s), volumes every 10 ticks, and a room that
  // doesn't answer is left alone for longer each time (up to a minute).
  // Anything done from MusicBox refreshes that room straight away.
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = Date.now();
      if (now - this.lastTopology > 30000) await this.refreshTopology(this.groups.length === 0);
      const due = this.groups.filter((g) => (this.nextPoll.get(g.id) || 0) <= now);
      await Promise.all(due.map((g) => this.pollGroup(g).then(() => {
        this.pollFailures.delete(g.id);
        const playing = ['PLAYING', 'TRANSITIONING'].includes(this.status.get(g.id)?.state);
        this.nextPoll.set(g.id, Date.now() + this.pollMs * (playing ? 2 : 10) - 50);
      }).catch((e) => {
        const n = (this.pollFailures.get(g.id) || 0) + 1;
        this.pollFailures.set(g.id, n);
        this.nextPoll.set(g.id, Date.now() + Math.min(60000, this.pollMs * 2 ** Math.min(n, 6)));
        this.log.debug?.(`poll ${g.id}: ${e.message}`);
      })));
      if (now - (this.lastVolumes || 0) >= this.pollMs * 10 - 50) {
        this.lastVolumes = now;
        await Promise.all([...this.players.values()].filter((p) => p.online).map((p) => this.pollVolume(p).catch(() => {})));
      }
      if (due.length) this.emit('change');
    } finally {
      this.busy = false;
    }
  }

  async pollVolume(p) {
    const [v, m] = await Promise.all([
      soap(p.host, 'RenderingControl', 'GetVolume', { InstanceID: 0, Channel: 'Master' }, 3000),
      soap(p.host, 'RenderingControl', 'GetMute', { InstanceID: 0, Channel: 'Master' }, 3000),
    ]);
    this.volumes.set(p.uuid, { volume: Number(v.CurrentVolume) || 0, mute: m.CurrentMute === '1' });
  }

  async pollGroup(g) {
    const host = this.host(g.coordinator);
    const [ti, pi] = await Promise.all([
      soap(host, 'AVTransport', 'GetTransportInfo', { InstanceID: 0 }, 4000),
      soap(host, 'AVTransport', 'GetPositionInfo', { InstanceID: 0 }, 4000),
    ]);
    // What's loaded and the play mode change rarely: ask again only when the
    // track changes, after something was done from MusicBox, or every 30 s.
    let mc = this.mediaCache.get(g.id);
    if (!mc || mc.trackUri !== pi.TrackURI || mc.track !== pi.Track || Date.now() - mc.at > 30000 || mc.stale) {
      const [mi0, ts0] = await Promise.all([
        soap(host, 'AVTransport', 'GetMediaInfo', { InstanceID: 0 }, 4000),
        soap(host, 'AVTransport', 'GetTransportSettings', { InstanceID: 0 }, 4000),
      ]);
      mc = { at: Date.now(), trackUri: pi.TrackURI, track: pi.Track, mi: mi0, ts: ts0 };
      this.mediaCache.set(g.id, mc);
    }
    const { mi, ts } = mc;
    const track = parseDidl(pi.TrackMetaData)[0] || {};
    const media = parseDidl(mi.CurrentURIMetaData)[0] || {};
    const uri = mi.CurrentURI || '';
    const source = sourceOf(uri);
    let title = track.title || '';
    let artist = track.artist || '';
    let album = track.album || '';
    let station = '';
    if (source === 'radio') {
      station = media.title || title;
      const sc = track.streamContent || '';
      if (sc && !sc.startsWith('ZPSTR_')) {
        const [a, ...rest] = sc.split(' - ');
        if (rest.length) { artist = a; title = rest.join(' - '); } else { title = sc; }
      } else {
        title = station;
        artist = '';
      }
      album = station !== title ? station : '';
    }
    if (source === 'linein') {
      const src = this.players.get(uri.replace('x-rincon-stream:', ''));
      title = 'Line-in';
      artist = src ? src.name : '';
    }
    if (source === 'tv') { title = 'TV'; artist = ''; }
    const pm = ts.PlayMode || 'NORMAL';
    this.status.set(g.id, {
      state: ti.CurrentTransportState, // PLAYING, PAUSED_PLAYBACK, STOPPED, TRANSITIONING
      title, artist, album, station,
      art: cleanArt(track.art || media.art, host),
      position: hmsToSeconds(pi.RelTime),
      duration: hmsToSeconds(pi.TrackDuration),
      trackNumber: Number(pi.Track) || 0,
      queueLength: Number(mi.NrTracks) || 0,
      source,
      service: serviceOf(pi.TrackURI) || serviceOf(uri),
      trackUri: pi.TrackURI || '',
      shuffle: pm.startsWith('SHUFFLE'),
      repeat: pm === 'REPEAT_ALL' || pm === 'SHUFFLE' ? 'all' : pm.includes('REPEAT_ONE') ? 'one' : 'off',
      canSeek: source === 'queue' && hmsToSeconds(pi.TrackDuration) > 0,
      updated: Date.now(),
    });
  }

  snapshot() {
    const groups = this.groups.map((g) => {
      const vols = g.members.map((u) => this.volumes.get(u)?.volume ?? 0);
      return {
        id: g.id,
        coordinator: g.coordinator,
        name: g.members.map((u) => this.players.get(u)?.name).join(' + '),
        members: g.members,
        volume: vols.length ? Math.round(vols.reduce((a, b) => a + b, 0) / vols.length) : 0,
        now: publicStatus(this.status.get(g.id)),
      };
    });
    const players = [...this.players.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => ({
        uuid: p.uuid, name: p.name, host: p.host, model: p.model, online: p.online !== false,
        lineIn: p.lineIn, tv: p.tv,
        group: this.coordinatorFor(p.uuid),
        volume: this.volumes.get(p.uuid)?.volume ?? 0,
        mute: this.volumes.get(p.uuid)?.mute ?? false,
      }));
    return { groups, players, error: this.error };
  }

  async afterAction(groupId) {
    // Refresh quickly so every screen shows the change straight away.
    const mc = this.mediaCache.get(groupId);
    if (mc) mc.stale = true;
    this.nextPoll.set(groupId, Date.now() + 1500); // and keep it fresh for a moment after
    this.pollFailures.delete(groupId);
    setTimeout(() => {
      const g = this.groups.find((x) => x.id === groupId);
      if (g) this.pollGroup(g).then(() => this.emit('change')).catch(() => {});
    }, 250);
  }

  // ---- transport ----
  async transport(groupId, action, value) {
    const id = this.coordinatorFor(groupId);
    const host = this.host(id);
    const st = this.status.get(id);
    switch (action) {
      case 'play':
        await soap(host, 'AVTransport', 'Play', { InstanceID: 0, Speed: 1 });
        break;
      case 'pause':
        if (st && (st.source === 'radio' || st.source === 'linein' || st.source === 'tv')) {
          await soap(host, 'AVTransport', 'Stop', { InstanceID: 0 }).catch(() => soap(host, 'AVTransport', 'Pause', { InstanceID: 0 }));
        } else {
          await soap(host, 'AVTransport', 'Pause', { InstanceID: 0 });
        }
        break;
      case 'toggle':
        return this.transport(id, st && st.state === 'PLAYING' ? 'pause' : 'play');
      case 'next':
        await soap(host, 'AVTransport', 'Next', { InstanceID: 0 });
        break;
      case 'previous':
        if (st && st.position > 4) await soap(host, 'AVTransport', 'Seek', { InstanceID: 0, Unit: 'REL_TIME', Target: '0:00:00' });
        else await soap(host, 'AVTransport', 'Previous', { InstanceID: 0 });
        break;
      case 'seek':
        await soap(host, 'AVTransport', 'Seek', { InstanceID: 0, Unit: 'REL_TIME', Target: secondsToHms(value) });
        break;
      case 'track':
        await this.playQueueTrack(id, Number(value));
        break;
      case 'shuffle':
      case 'repeat': {
        let shuffle = !!st?.shuffle;
        let repeat = st?.repeat || 'off';
        if (action === 'shuffle') shuffle = !!value;
        else repeat = value;
        const mode = shuffle
          ? (repeat === 'all' ? 'SHUFFLE' : repeat === 'one' ? 'SHUFFLE_REPEAT_ONE' : 'SHUFFLE_NOREPEAT')
          : (repeat === 'all' ? 'REPEAT_ALL' : repeat === 'one' ? 'REPEAT_ONE' : 'NORMAL');
        await soap(host, 'AVTransport', 'SetPlayMode', { InstanceID: 0, NewPlayMode: mode });
        break;
      }
      default:
        throw new SoapError(`Unknown action ${action}`, '', 400);
    }
    this.afterAction(id);
    return { ok: true };
  }

  // ---- Tone: bass, treble, loudness; night mode and speech enhancement on home-theatre speakers ----
  async getTone(uuid) {
    const host = this.host(uuid);
    const p = this.players.get(uuid);
    const rc = (action, extra = {}) => soap(host, 'RenderingControl', action, { InstanceID: 0, ...extra }, 4000);
    const [bass, treble, loud] = await Promise.all([rc('GetBass'), rc('GetTreble'), rc('GetLoudness', { Channel: 'Master' })]);
    const tone = {
      uuid, name: p.name, bass: Number(bass.CurrentBass) || 0, treble: Number(treble.CurrentTreble) || 0,
      loudness: loud.CurrentLoudness === '1', tv: !!p.tv,
    };
    if (p.tv) {
      const [night, speech] = await Promise.all([
        rc('GetEQ', { EQType: 'NightMode' }).catch(() => null),
        rc('GetEQ', { EQType: 'DialogLevel' }).catch(() => null),
      ]);
      if (night) tone.nightMode = night.CurrentValue === '1';
      if (speech) tone.speech = speech.CurrentValue === '1';
    }
    return tone;
  }

  async setTone(uuid, t = {}) {
    const host = this.host(uuid);
    const rc = (action, args) => soap(host, 'RenderingControl', action, { InstanceID: 0, ...args });
    const clamp = (v) => Math.max(-10, Math.min(10, Math.round(Number(v) || 0)));
    if ('bass' in t) await rc('SetBass', { DesiredBass: clamp(t.bass) });
    if ('treble' in t) await rc('SetTreble', { DesiredTreble: clamp(t.treble) });
    if ('loudness' in t) await rc('SetLoudness', { Channel: 'Master', DesiredLoudness: t.loudness ? 1 : 0 });
    if ('nightMode' in t) await rc('SetEQ', { EQType: 'NightMode', DesiredValue: t.nightMode ? 1 : 0 });
    if ('speech' in t) await rc('SetEQ', { EQType: 'DialogLevel', DesiredValue: t.speech ? 1 : 0 });
    return this.getTone(uuid);
  }

  async setVolume(uuid, volume) {
    const v = Math.max(0, Math.min(100, Math.round(volume)));
    await soap(this.host(uuid), 'RenderingControl', 'SetVolume', { InstanceID: 0, Channel: 'Master', DesiredVolume: v });
    this.volumes.set(uuid, { ...(this.volumes.get(uuid) || {}), volume: v });
    this.emit('change');
  }

  async setMute(uuid, mute) {
    await soap(this.host(uuid), 'RenderingControl', 'SetMute', { InstanceID: 0, Channel: 'Master', DesiredMute: mute ? 1 : 0 });
    this.volumes.set(uuid, { ...(this.volumes.get(uuid) || {}), mute: !!mute });
    this.emit('change');
  }

  async setGroupVolume(groupId, volume) {
    const id = this.coordinatorFor(groupId);
    const g = this.groups.find((x) => x.id === id);
    if (!g || g.members.length === 1) return this.setVolume(id, volume);
    const host = this.host(id);
    try {
      await soap(host, 'GroupRenderingControl', 'SnapshotGroupVolume', { InstanceID: 0 });
      await soap(host, 'GroupRenderingControl', 'SetGroupVolume', { InstanceID: 0, DesiredVolume: Math.round(volume) });
      setTimeout(() => Promise.all(g.members.map((u) => this.pollVolume(this.players.get(u)).catch(() => {})))
        .then(() => this.emit('change')), 200);
    } catch {
      // Fallback: move every room by the same amount.
      const vols = g.members.map((u) => this.volumes.get(u)?.volume ?? 0);
      const avg = vols.reduce((a, b) => a + b, 0) / vols.length;
      const delta = volume - avg;
      await Promise.all(g.members.map((u, i) => this.setVolume(u, vols[i] + delta)));
    }
  }

  // ---- grouping ----
  // Make `members` (uuids) play together with `coordinator` in charge.
  // Rooms currently in the coordinator's group but not listed are taken out.
  async setGroup(coordinator, members) {
    const want = new Set([coordinator, ...members]);
    const current = this.groups.find((g) => g.members.includes(coordinator));
    if (current && current.coordinator !== coordinator) {
      await soap(this.host(coordinator), 'AVTransport', 'BecomeCoordinatorOfStandaloneGroup', { InstanceID: 0 });
    } else if (current) {
      for (const u of current.members) {
        if (!want.has(u)) await soap(this.host(u), 'AVTransport', 'BecomeCoordinatorOfStandaloneGroup', { InstanceID: 0 });
      }
    }
    for (const u of want) {
      if (u === coordinator) continue;
      if (current && current.coordinator === coordinator && current.members.includes(u)) continue;
      await soap(this.host(u), 'AVTransport', 'SetAVTransportURI', {
        InstanceID: 0, CurrentURI: `x-rincon:${coordinator}`, CurrentURIMetaData: '',
      });
    }
    await this.refreshTopology();
    return { ok: true };
  }

  async ungroup(uuid) {
    await soap(this.host(uuid), 'AVTransport', 'BecomeCoordinatorOfStandaloneGroup', { InstanceID: 0 });
    await this.refreshTopology();
    return { ok: true };
  }

  // ---- queue & playback of content ----
  async getQueue(groupId, start = 0, count = 200) {
    const id = this.coordinatorFor(groupId);
    const host = this.host(id);
    const r = await soap(host, 'ContentDirectory', 'Browse', {
      ObjectID: 'Q:0', BrowseFlag: 'BrowseDirectChildren', Filter: '*',
      StartingIndex: start, RequestedCount: count, SortCriteria: '',
    });
    const items = parseDidl(r.Result).map((it, i) => ({
      index: start + i + 1, title: it.title, artist: it.artist, album: it.album,
      art: cleanArt(it.art, host), duration: hmsToSeconds(it.duration),
    }));
    return { items, total: Number(r.TotalMatches) || items.length };
  }

  async clearQueue(groupId) {
    const id = this.coordinatorFor(groupId);
    this.gen = this.gen || new Map();
    this.gen.set(id, (this.gen.get(id) || 0) + 1);
    await soap(this.host(id), 'AVTransport', 'RemoveAllTracksFromQueue', { InstanceID: 0 });
    this.afterAction(id);
  }

  async removeFromQueue(groupId, index) {
    const id = this.coordinatorFor(groupId);
    await soap(this.host(id), 'AVTransport', 'RemoveTrackFromQueue', { InstanceID: 0, ObjectID: `Q:0/${index}`, UpdateID: 0 });
    this.afterAction(id);
  }

  async playQueueTrack(id, n) {
    const host = this.host(id);
    const mi = await soap(host, 'AVTransport', 'GetMediaInfo', { InstanceID: 0 });
    if (!String(mi.CurrentURI).startsWith('x-rincon-queue:')) {
      await soap(host, 'AVTransport', 'SetAVTransportURI', { InstanceID: 0, CurrentURI: `x-rincon-queue:${id}#0`, CurrentURIMetaData: '' });
    }
    await soap(host, 'AVTransport', 'Seek', { InstanceID: 0, Unit: 'TRACK_NR', Target: n });
    await soap(host, 'AVTransport', 'Play', { InstanceID: 0, Speed: 1 });
  }

  roomName(id) {
    return this.groups.find((g) => g.coordinator === id)?.name || this.players.get(id)?.name || 'The speaker';
  }

  async queueLength(host) {
    try {
      const r = await soap(host, 'ContentDirectory', 'Browse', {
        ObjectID: 'Q:0', BrowseFlag: 'BrowseDirectChildren', Filter: 'dc:title', StartingIndex: 0, RequestedCount: 1, SortCriteria: '',
      });
      return Number(r.TotalMatches) || 0;
    } catch { return 0; }
  }

  // Play, and if the current track can't start (UPnP 701, e.g. a track from a
  // service that's no longer signed in), skip forward a few tracks.
  async startPlaying(id, host) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await soap(host, 'AVTransport', 'Play', { InstanceID: 0, Speed: 1 });
        return;
      } catch (e) {
        if (String(e.code) !== '701' || attempt === 3) {
          if (String(e.code) === '701') throw new SoapError(`${this.roomName(id)} couldn't start this. Its tracks may be from a music service that isn't signed in on Sonos.`, '701', 502);
          throw e;
        }
        await soap(host, 'AVTransport', 'Next', { InstanceID: 0 }).catch(() => {});
      }
    }
  }

  async addToQueue(host, uri, metadata, asNext = false, position = 0) {
    // On a lossy wireless mesh a speaker sometimes answers 800 ("failed") or
    // can't be reached; the same add usually works a moment later. A timeout
    // isn't retried, because the add may have gone through.
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await soap(host, 'AVTransport', 'AddURIToQueue', {
          InstanceID: 0, EnqueuedURI: uri, EnqueuedURIMetaData: metadata || '',
          DesiredFirstTrackNumberEnqueued: position, EnqueueAsNext: asNext ? 1 : 0,
        });
        return { first: Number(r.FirstTrackNumberEnqueued) || 0, added: Number(r.NumTracksAdded) || 1 };
      } catch (e) {
        const retryable = String(e.code) === '800' || e.status === 502;
        if (!retryable || attempt >= ENQUEUE_RETRIES) throw e;
        await new Promise((r) => setTimeout(r, ENQUEUE_RETRY_MS * (attempt + 1)));
      }
    }
  }

  /**
   * Play or enqueue a list of {uri, metadata} entries.
   * mode: 'now' (replace queue and play), 'next' (after current track), 'add' (end of queue).
   */
  async playItems(groupId, items, mode = 'now', startIndex = 0) {
    if (!items.length) throw new SoapError('Nothing to play', '', 400);
    const id = this.coordinatorFor(groupId);
    const host = this.host(id);
    if (mode === 'now') {
      this.starting = this.starting || new Set();
      if (this.starting.has(id)) throw new SoapError(`${this.roomName(id)} is still starting the last thing you picked`, '', 409);
      this.starting.add(id);
      try { return await this.playNow(id, host, items, startIndex); } finally { this.starting.delete(id); }
    }
    return this.enqueueItems(id, host, items, mode);
  }

  async playNow(id, host, items, startIndex) {
    {
      const k = Math.max(0, Math.min(items.length - 1, Number(startIndex) || 0));
      this.gen = this.gen || new Map();
      const gen = (this.gen.get(id) || 0) + 1;
      this.gen.set(id, gen);
      const current = () => this.gen.get(id) === gen;
      // Add the new music after the old queue first, so a failed add leaves
      // the room's queue as it was. Only then drop the old tracks.
      const oldLength = await this.queueLength(host);
      const first = await this.addToQueue(host, items[0].uri, items[0].metadata);
      if (!first.added) throw new SoapError(`${this.roomName(id)} couldn't add this to its queue`, '', 502);
      // Queue everything up to the chosen track (keeps album order).
      for (let i = 1; i <= k; i++) await this.addToQueue(host, items[i].uri, items[i].metadata);
      const startAt = (first.first || oldLength + 1) + k;
      await soap(host, 'AVTransport', 'SetAVTransportURI', { InstanceID: 0, CurrentURI: `x-rincon-queue:${id}#0`, CurrentURIMetaData: '' });
      await soap(host, 'AVTransport', 'Seek', { InstanceID: 0, Unit: 'TRACK_NR', Target: startAt }).catch(() => {});
      try {
        await this.startPlaying(id, host);
      } catch (e) {
        // Nothing would start: take the new tracks back out so the old queue is as it was.
        const added = await this.queueLength(host) - oldLength;
        if (added > 0) await soap(host, 'AVTransport', 'RemoveTrackRangeFromQueue', { InstanceID: 0, UpdateID: 0, StartingIndex: oldLength + 1, NumberOfTracks: added }).catch(() => {});
        throw e;
      }
      // Playing now, so the old tracks in front can go.
      if (oldLength > 0) {
        await soap(host, 'AVTransport', 'RemoveTrackRangeFromQueue', { InstanceID: 0, UpdateID: 0, StartingIndex: 1, NumberOfTracks: oldLength })
          .catch(async () => { for (let i = oldLength; i >= 1; i--) await soap(host, 'AVTransport', 'RemoveTrackFromQueue', { InstanceID: 0, ObjectID: `Q:0/1`, UpdateID: 0 }); });
      }
      this.afterAction(id);
      (async () => {
        for (const it of items.slice(k + 1)) {
          if (!current()) return;
          try { await this.addToQueue(host, it.uri, it.metadata); } catch (e) { this.log.warn?.(`enqueue failed: ${e.message}`); }
        }
        this.emit('queue', id);
      })();
      return { ok: true };
    }
  }

  async enqueueItems(id, host, items, mode) {
    if (mode === 'next') {
      const st = this.status.get(id);
      let pos = st && st.source === 'queue' && st.trackNumber ? st.trackNumber + 1 : 0;
      for (const it of items) {
        const r = await this.addToQueue(host, it.uri, it.metadata, false, pos);
        if (r.first) pos = r.first + r.added;
      }
    } else {
      for (const it of items) await this.addToQueue(host, it.uri, it.metadata);
    }
    this.emit('queue', id);
    this.afterAction(id);
    return { ok: true };
  }

  async playUri(groupId, uri, metadata = '') {
    const id = this.coordinatorFor(groupId);
    const host = this.host(id);
    await soap(host, 'AVTransport', 'SetAVTransportURI', { InstanceID: 0, CurrentURI: uri, CurrentURIMetaData: metadata });
    await soap(host, 'AVTransport', 'Play', { InstanceID: 0, Speed: 1 });
    this.afterAction(id);
    return { ok: true };
  }

  async playLineIn(groupId, sourceUuid) {
    const src = this.players.get(sourceUuid);
    if (!src) throw new SoapError('Unknown line-in source', '', 404);
    if (src.tv) return this.playUri(groupId, `x-sonos-htastream:${sourceUuid}:spdif`);
    return this.playUri(groupId, `x-rincon-stream:${sourceUuid}`);
  }

  // ---- Sonos favourites and playlists (includes anything saved from Apple Music in the Sonos app) ----
  async browse(objectId, count = 200) {
    const host = this.anyHost();
    const r = await soap(host, 'ContentDirectory', 'Browse', {
      ObjectID: objectId, BrowseFlag: 'BrowseDirectChildren', Filter: '*',
      StartingIndex: 0, RequestedCount: count, SortCriteria: '',
    });
    return parseDidl(r.Result).map((it) => ({ ...it, art: cleanArt(it.art, host) }));
  }

  async favourites() {
    const items = await this.browse('FV:2');
    this.learnAppleAccount(items);
    // Sonos "shortcut" favourites (like a music library folder) have no
    // playable URI, so they're left out.
    return items.filter((it) => it.uri && it.type !== 'shortcut').map((it) => ({
      id: it.id,
      title: it.title,
      subtitle: it.desc || serviceOf(it.uri) || '',
      art: it.art,
      uri: it.uri,
      metadata: it.resMD,
      kind: isContainer(it) ? 'container' : STREAM_PREFIXES.some((p) => it.uri.startsWith(p)) ? 'stream' : 'track',
    }));
  }

  async playlists() {
    const items = await this.browse('SQ:');
    return items.map((it) => ({ id: it.id, title: it.title, uri: it.uri, art: it.art, subtitle: 'Sonos playlist' }));
  }

  async playFavourite(groupId, fav, mode = 'now') {
    if (fav.kind === 'stream' || (fav.uri && STREAM_PREFIXES.some((p) => fav.uri.startsWith(p)))) {
      return this.playUri(groupId, fav.uri, fav.metadata);
    }
    return this.playItems(groupId, [{ uri: fav.uri, metadata: fav.metadata }], mode);
  }

  // Apple Music through Sonos needs the account serial number ("sn") that
  // Sonos uses for the household's Apple Music login. We learn it from any
  // Apple Music favourite or queue item.
  learnAppleAccount(items) {
    this.learnSpotifyAccount(items);
    for (const it of items) {
      const text = `${it.uri} ${it.resMD || ''}`;
      if (!/sid=204\b/.test(text) && !text.includes('52231')) continue;
      const sn = /[?&]sn=(\d+)/.exec(text)?.[1];
      const token = /(SA_RINCON52231_[^<"]*)/.exec(unescapeXml(it.resMD || ''))?.[1];
      if (sn || token) {
        this.appleAccount = {
          sn: sn || this.appleAccount?.sn || '',
          token: token || this.appleAccount?.token || '',
        };
        return;
      }
    }
  }

  // Spotify works the same way, with its own sn. Older (S1) households use
  // service id 9 for Spotify, newer ones 12, so the id is learned too.
  learnSpotifyAccount(items) {
    if (this.spotifyAccount?.sn) return;
    for (const it of items) {
      const text = `${it.uri} ${unescapeXml(it.resMD || '')}`;
      const m = /x-sonos-spotify:[^"<\s]*?[?&]sid=(\d+)[^"<\s]*?[?&]sn=(\d+)/.exec(text)
        || /[?&]sid=(9|12)&[^"<\s]*?sn=(\d+)/.exec(text);
      if (!m) continue;
      const token = /(SA_RINCON(?:3079|2311)_[^<"]*)/.exec(text)?.[1];
      this.spotifyAccount = { sid: m[1], sn: m[2], token: token || '' };
      return;
    }
  }

  async detectSpotifyAccount() {
    if (this.spotifyAccount?.sn) return this.spotifyAccount;
    try { await this.favourites(); } catch {}
    if (this.spotifyAccount?.sn) return this.spotifyAccount;
    try {
      for (const pl of await this.playlists()) {
        this.learnSpotifyAccount(await this.browse(pl.id, 200).catch(() => []));
        if (this.spotifyAccount?.sn) return this.spotifyAccount;
      }
    } catch {}
    for (const g of this.groups) {
      try {
        const r = await soap(this.host(g.coordinator), 'ContentDirectory', 'Browse', {
          ObjectID: 'Q:0', BrowseFlag: 'BrowseDirectChildren', Filter: '*', StartingIndex: 0, RequestedCount: 200, SortCriteria: '',
        });
        this.learnSpotifyAccount(parseDidl(r.Result));
        if (this.spotifyAccount?.sn) break;
      } catch {}
    }
    return this.spotifyAccount;
  }

  async detectAppleAccount() {
    if (this.appleAccount?.sn) return this.appleAccount;
    try { await this.favourites(); } catch {}
    if (this.appleAccount?.sn) return this.appleAccount;
    try {
      for (const pl of await this.playlists()) {
        const tracks = await this.browse(pl.id, 50).catch(() => []);
        this.learnAppleAccount(tracks);
        if (this.appleAccount?.sn) return this.appleAccount;
      }
    } catch {}
    for (const g of this.groups) {
      try {
        const host = this.host(g.coordinator);
        const r = await soap(host, 'ContentDirectory', 'Browse', {
          ObjectID: 'Q:0', BrowseFlag: 'BrowseDirectChildren', Filter: '*', StartingIndex: 0, RequestedCount: 100, SortCriteria: '',
        });
        this.learnAppleAccount(parseDidl(r.Result));
        if (this.appleAccount?.sn) break;
      } catch {}
    }
    return this.appleAccount;
  }
}

// The track URI can hold a Jellyfin API key, so it stays on the server.
function publicStatus(st) {
  if (!st) return null;
  const { trackUri, ...rest } = st;
  return rest;
}

function isContainer(it) {
  if (/^x-rincon-cpcontainer:|^x-rincon-playlist:|^file:\/\/\/jffs\/settings\/savedqueues/.test(it.uri)) return true;
  const cls = tag(it.resMD, 'class') || '';
  return cls.includes('container');
}
