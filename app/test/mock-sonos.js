import net from 'node:net';
// A pretend Sonos household (plus Jellyfin and Apple search) for local tests
// and screenshots. Each speaker listens on its own loopback IP, port 1400,
// like the real thing: 127.0.0.11, 127.0.0.12, ...
//   node test/mock-sonos.js

import http from 'node:http';
import crypto from 'node:crypto';

const ROOMS = [
  ['Bedroom', 'Play:1'], ['Conservatory', 'ZP100'], ['Front1', 'Play:1'], ['Frontroom2', 'Play:1'],
  ['Kitchen', 'Play:3'], ['Projector', 'Play:5'], ['Turntable', 'Connect'], ['TV', 'Playbar'],
];
const COLORS = ['#e4572e', '#29335c', '#f3a712', '#a8c686', '#669bbc', '#8e44ad', '#16a085', '#c0392b'];

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hms = (s) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export const speakers = ROOMS.map(([name, model], i) => ({
  name, model, ip: `127.0.0.${11 + i}`, uuid: `RINCON_MOCK${String(i).padStart(2, '0')}01400`,
  volume: 20 + i * 5, mute: false, coordinator: null,
  queue: [], uri: '', uriMeta: '', state: 'STOPPED', track: 1, pos: 0, startedAt: 0, playMode: 'NORMAL',
}));
speakers.forEach((s) => { s.coordinator = s.uuid; });
const byUuid = (u) => speakers.find((s) => s.uuid === u);

function trackDidl(t, host) {
  return `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"><item id="-1" parentID="-1" restricted="true"><res protocolInfo="sonos.com-http:*:audio/mp4:*" duration="${hms(t.duration)}">${esc(t.uri)}</res><upnp:albumArtURI>${esc(t.art || `/getaa?s=1&u=${encodeURIComponent(t.title)}`)}</upnp:albumArtURI><upnp:class>object.item.audioItem.musicTrack</upnp:class><dc:title>${esc(t.title)}</dc:title><dc:creator>${esc(t.artist)}</dc:creator><upnp:album>${esc(t.album)}</upnp:album></item></DIDL-Lite>`;
}

function seedPlaying() {
  const k = speakers[4]; // Kitchen + Frontroom2 playing an album
  k.queue = ['Hey Jude', 'Let It Be', 'Something', 'Come Together', 'Here Comes the Sun'].map((t, i) => ({
    title: t, artist: 'The Beatles', album: '1 (Remastered)', duration: 180 + i * 17, uri: `x-sonos-http:song%3a${100 + i}.mp4?sid=204&flags=8224&sn=3`,
  }));
  k.uri = `x-rincon-queue:${k.uuid}#0`; k.state = 'PLAYING'; k.track = 2; k.pos = 42; k.startedAt = Date.now();
  speakers[3].coordinator = k.uuid;
  const p = speakers[5]; // Projector on the radio
  p.uri = 'x-sonosapi-stream:s24940?sid=254&flags=8224&sn=0'; p.uriMeta = 'BBC Radio 6 Music'; p.state = 'PLAYING'; p.startedAt = Date.now();
  p.streamContent = 'Khruangbin - Maria También';
}
seedPlaying();

function now(s) {
  return s.state === 'PLAYING' ? s.pos + (Date.now() - s.startedAt) / 1000 : s.pos;
}

function topology() {
  const groups = speakers.filter((s) => s.coordinator === s.uuid).map((c) => {
    const members = speakers.filter((s) => s.coordinator === c.uuid);
    return `<ZoneGroup Coordinator="${c.uuid}" ID="${c.uuid}:1">${members.map((m) => `<ZoneGroupMember UUID="${m.uuid}" Location="http://${m.ip}:1400/xml/device_description.xml" ZoneName="${m.name}" SoftwareVersion="57.19-41110"/>`).join('')}</ZoneGroup>`;
  });
  return `<ZoneGroupState><ZoneGroups>${groups.join('')}</ZoneGroups><VanishedDevices></VanishedDevices></ZoneGroupState>`;
}

export const enqueueMock = { failNext: 0 };

const FAVS = [
  { title: 'Chill Vibes', desc: 'Apple Music playlist', uri: 'x-rincon-cpcontainer:1006206cplaylist%3apl.abc?sid=204&flags=8300&sn=3', cls: 'object.container.playlistContainer', color: 3 },
  { title: 'BBC Radio 6 Music', desc: 'TuneIn', uri: 'x-sonosapi-stream:s24940?sid=254&flags=8224&sn=0', cls: 'object.item.audioItem.audioBroadcast', color: 1 },
  { title: 'Rumours', desc: 'Apple Music album', uri: 'x-rincon-cpcontainer:0004206calbum%3a1440656471', cls: 'object.container.album.musicAlbum', color: 0 },
  { title: 'Classic FM', desc: 'TuneIn', uri: 'x-sonosapi-stream:s8439?sid=254&flags=8224&sn=0', cls: 'object.item.audioItem.audioBroadcast', color: 5 },
  { title: 'Friday Night Mix', desc: 'Apple Music playlist', uri: 'x-rincon-cpcontainer:1006206cplaylist%3apl.def?sid=204&flags=8300&sn=3', cls: 'object.container.playlistContainer', color: 6 },
  { title: 'Folders', desc: 'From Music Library', uri: '', cls: 'object.container', color: 2, type: 'shortcut' },
  { title: 'Pelota', desc: 'Spotify track', uri: 'x-sonos-spotify:spotify%3atrack%3a3TRK2?sid=9&flags=8224&sn=5', cls: 'object.container.playlistContainer', color: 4, token: 'none' },
];

function browse(s, objectId) {
  let items = '';
  let n = 0;
  if (objectId === 'FV:2') {
    items = FAVS.map((f, i) => `<item id="FV:2/${i}" parentID="FV:2" restricted="false"><dc:title>${esc(f.title)}</dc:title><upnp:class>object.itemobject.item.sonos-favorite</upnp:class><r:ordinal>${i}</r:ordinal><res protocolInfo="x:*:*:*">${esc(f.uri)}</res><upnp:albumArtURI>/getaa?s=1&amp;u=${encodeURIComponent(f.title)}</upnp:albumArtURI><r:type>${f.type || 'instantPlay'}</r:type><r:description>${esc(f.desc)}</r:description><r:resMD>${esc(`<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"><item id="x" parentID="y" restricted="true"><dc:title>${esc(f.title)}</dc:title><upnp:class>${f.cls}</upnp:class>${f.token === 'none' ? '' : `<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">${f.token || 'SA_RINCON52231_X_#Svc52231-0-Token'}</desc>`}</item></DIDL-Lite>`)}</r:resMD></item>`).join('');
    n = FAVS.length;
  } else if (objectId === 'SQ:') {
    items = '<container id="SQ:1" parentID="SQ:" restricted="true"><dc:title>Party</dc:title><res protocolInfo="file:*:audio/mpegurl:*">file:///jffs/settings/savedqueues.rsq#1</res><upnp:class>object.container.playlistContainer</upnp:class></container>'
      + '<container id="SQ:2" parentID="SQ:" restricted="true"><dc:title>Broken</dc:title><res protocolInfo="file:*:audio/mpegurl:*">file:///missing/savedqueues.rsq#2</res><upnp:class>object.container.playlistContainer</upnp:class></container>'
      + '<container id="SQ:3" parentID="SQ:" restricted="true"><dc:title>Unsigned</dc:title><res protocolInfo="file:*:audio/mpegurl:*">file:///wontplay/savedqueues.rsq#3</res><upnp:class>object.container.playlistContainer</upnp:class></container>';
    n = 3;
  } else if (objectId === 'Q:0') {
    items = s.queue.map((t, i) => trackDidl(t, s.ip).replace(/^<DIDL-Lite[^>]*>|<\/DIDL-Lite>$/g, '').replace('id="-1"', `id="Q:0/${i + 1}"`)).join('');
    n = s.queue.length;
  }
  const result = `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">${items}</DIDL-Lite>`;
  return { Result: result, NumberReturned: n, TotalMatches: n, UpdateID: 1 };
}

export const calls = [];

function handle(s, action, a) {
  calls.push({ room: s.name, action, args: a });
  const c = byUuid(s.coordinator);
  switch (action) {
    case 'GetZoneGroupState': return { ZoneGroupState: topology() };
    case 'GetVolume': return { CurrentVolume: s.volume };
    case 'GetBass': return { CurrentBass: s.bass ?? 0 };
    case 'SetBass': s.bass = Number(a.DesiredBass); return {};
    case 'GetTreble': return { CurrentTreble: s.treble ?? 0 };
    case 'SetTreble': s.treble = Number(a.DesiredTreble); return {};
    case 'GetLoudness': return { CurrentLoudness: s.loudness === false ? 0 : 1 };
    case 'SetLoudness': s.loudness = a.DesiredLoudness === '1'; return {};
    case 'GetEQ': if (s.model !== 'Playbar') throw Object.assign(new Error(action), { code: 402 }); return { CurrentValue: s.eq?.[a.EQType] ? 1 : 0 };
    case 'SetEQ': if (s.model !== 'Playbar') throw Object.assign(new Error(action), { code: 402 }); s.eq = { ...(s.eq || {}), [a.EQType]: a.DesiredValue === '1' }; return {};
    case 'SetVolume': s.volume = Number(a.DesiredVolume); return {};
    case 'GetMute': return { CurrentMute: s.mute ? 1 : 0 };
    case 'SetMute': s.mute = a.DesiredMute === '1'; return {};
    case 'SnapshotGroupVolume': return {};
    case 'SetGroupVolume': {
      const members = speakers.filter((m) => m.coordinator === s.uuid);
      const avg = members.reduce((x, m) => x + m.volume, 0) / members.length;
      members.forEach((m) => { m.volume = Math.max(0, Math.min(100, Math.round(m.volume + Number(a.DesiredVolume) - avg))); });
      return {};
    }
    case 'GetTransportInfo': return { CurrentTransportState: c.state, CurrentTransportStatus: 'OK', CurrentSpeed: 1 };
    case 'GetTransportSettings': return { PlayMode: c.playMode, RecQualityMode: 'NOT_IMPLEMENTED' };
    case 'SetPlayMode': s.playMode = a.NewPlayMode; return {};
    case 'GetMediaInfo': return {
      NrTracks: c.queue.length, CurrentURI: c.uri,
      CurrentURIMetaData: c.uriMeta ? `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"><item id="R" parentID="R" restricted="true"><dc:title>${esc(c.uriMeta)}</dc:title><upnp:class>object.item.audioItem.audioBroadcast</upnp:class></item></DIDL-Lite>` : '',
    };
    case 'GetPositionInfo': {
      if (c.uri.startsWith('x-sonosapi-stream')) {
        return { Track: 1, TrackDuration: '0:00:00', RelTime: hms(now(c)), TrackURI: c.uri,
          TrackMetaData: `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"><item id="-1" parentID="-1" restricted="true"><upnp:albumArtURI>/getaa?s=1&amp;u=radio</upnp:albumArtURI><r:streamContent>${esc(c.streamContent || '')}</r:streamContent><dc:title>x</dc:title><upnp:class>object.item</upnp:class></item></DIDL-Lite>` };
      }
      if (c.uri.startsWith('x-rincon-stream')) {
        return { Track: 1, TrackDuration: '0:00:00', RelTime: '0:00:00', TrackURI: c.uri, TrackMetaData: '' };
      }
      const t = c.queue[c.track - 1];
      if (!t) return { Track: 0, TrackDuration: '0:00:00', RelTime: '0:00:00', TrackURI: '', TrackMetaData: '' };
      let p = now(c);
      if (p > t.duration) { c.track = c.track % c.queue.length + 1; c.pos = 0; c.startedAt = Date.now(); p = 0; }
      return { Track: c.track, TrackDuration: hms(t.duration), RelTime: hms(p), TrackURI: t.uri, TrackMetaData: trackDidl(t, c.ip) };
    }
    case 'Play':
      if (String(s.queue[s.track - 1]?.uri || '').includes('wontplay')) throw Object.assign(new Error(action), { code: 701 });
      s.state = 'PLAYING'; s.startedAt = Date.now(); return {};
    case 'Pause': case 'Stop': s.pos = now(s); s.state = action === 'Stop' ? 'STOPPED' : 'PAUSED_PLAYBACK'; return {};
    case 'Next': s.track = Math.min(s.queue.length, s.track + 1); s.pos = 0; s.startedAt = Date.now(); return {};
    case 'Previous': s.track = Math.max(1, s.track - 1); s.pos = 0; s.startedAt = Date.now(); return {};
    case 'Seek':
      if (a.Unit === 'TRACK_NR') { s.track = Number(a.Target); s.pos = 0; } else {
        const [h, m, sec] = a.Target.split(':').map(Number); s.pos = h * 3600 + m * 60 + sec;
      }
      s.startedAt = Date.now();
      return {};
    case 'SetAVTransportURI':
      if (a.CurrentURI.startsWith('x-rincon:')) {
        const rest = speakers.filter((m) => m.coordinator === s.uuid && m !== s);
        rest.forEach((m) => { m.coordinator = rest[0].uuid; });
        s.coordinator = a.CurrentURI.slice(9);
        return {};
      }
      s.uri = a.CurrentURI; s.uriMeta = /<dc:title>([^<]*)/.exec(a.CurrentURIMetaData || '')?.[1] || ''; s.pos = 0;
      if (s.uri.startsWith('x-sonosapi-stream')) s.streamContent = 'Fleetwood Mac - Dreams';
      return {};
    case 'BecomeCoordinatorOfStandaloneGroup':
      if (s.coordinator === s.uuid) {
        // Hand the rest of the group to the next member.
        const rest = speakers.filter((m) => m.coordinator === s.uuid && m !== s);
        if (rest[0]) { rest.forEach((m) => { m.coordinator = rest[0].uuid; }); Object.assign(rest[0], { queue: s.queue, uri: s.uri.replace(s.uuid, rest[0].uuid), state: s.state, track: s.track, pos: now(s), startedAt: Date.now() }); }
      }
      s.coordinator = s.uuid; s.state = 'STOPPED';
      return {};
    case 'RemoveAllTracksFromQueue': s.queue = []; return {};
    case 'RemoveTrackFromQueue': s.queue.splice(Number(a.ObjectID.split('/')[1]) - 1, 1); return {};
    case 'RemoveTrackRangeFromQueue': {
      const from = Number(a.StartingIndex); const n = Number(a.NumberOfTracks);
      s.queue.splice(from - 1, n);
      if (s.track >= from + n) s.track -= n;
      return {};
    }
    case 'AddURIToQueue': {
      if (a.EnqueuedURI.includes('/missing/')) throw Object.assign(new Error(action), { code: 714 });
      if (enqueueMock.failNext > 0) { enqueueMock.failNext--; throw Object.assign(new Error(action), { code: 800 }); }
      const title = /<dc:title>([^<]*)/.exec(a.EnqueuedURIMetaData || '')?.[1] || a.EnqueuedURI;
      const artist = /<dc:creator>([^<]*)/.exec(a.EnqueuedURIMetaData || '')?.[1] || 'Unknown artist';
      const album = /<upnp:album>([^<]*)/.exec(a.EnqueuedURIMetaData || '')?.[1] || '';
      const art = /<upnp:albumArtURI>([^<]*)/.exec(a.EnqueuedURIMetaData || '')?.[1] || '';
      const isContainer = a.EnqueuedURI.startsWith('x-rincon-cpcontainer') || a.EnqueuedURI.startsWith('file:');
      const tracks = isContainer ? [1, 2, 3, 4].map((n) => ({ title: `${title} – track ${n}`, artist: 'Various', album: title, duration: 200, uri: `${a.EnqueuedURI}#${n}` }))
        : [{ title: title.replace(/&amp;/g, '&'), artist, album, art: art.replace(/&amp;/g, '&'), duration: 215, uri: a.EnqueuedURI }];
      const pos = Number(a.DesiredFirstTrackNumberEnqueued) || 0;
      const at = pos > 0 ? pos - 1 : s.queue.length;
      s.queue.splice(at, 0, ...tracks);
      return { FirstTrackNumberEnqueued: at + 1, NumTracksAdded: tracks.length, NewQueueLength: s.queue.length };
    }
    case 'Browse': return browse(s, a.ObjectID);
    default: throw Object.assign(new Error(action), { code: 401 });
  }
}

function art(label, color) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="#111"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><circle cx="220" cy="80" r="50" fill="rgba(255,255,255,.15)"/><text x="20" y="270" font-family="sans-serif" font-size="26" font-weight="700" fill="#fff">${esc(label).slice(0, 18)}</text></svg>`;
}
const colorFor = (s) => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

function speakerServer(s) {
  return http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.url.startsWith('/xml/device_description.xml')) {
        const services = ['AVTransport', 'RenderingControl'];
        if (s.model === 'Connect' || s.model === 'Play:5') services.push('AudioIn');
        if (s.model === 'Playbar') services.push('HTControl');
        res.end(`<root><device><modelName>Sonos ${s.model}</modelName><modelNumber>S1</modelNumber><softwareVersion>57.19-41110</softwareVersion><serviceList>${services.map((x) => `<service><serviceType>urn:schemas-upnp-org:service:${x}:1</serviceType></service>`).join('')}</serviceList></device></root>`);
        return;
      }
      if (req.url.startsWith('/getaa')) {
        const u = new URL(req.url, 'http://x').searchParams.get('u') || 'Sonos';
        res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
        res.end(art(decodeURIComponent(u).replace(/^.*%3a/, ''), colorFor(u)));
        return;
      }
      const action = /#(\w+)"?$/.exec(req.headers.soapaction || '')?.[1];
      const args = {};
      const inner = /<u:\w+[^>]*>([\s\S]*)<\/u:\w+>/.exec(body)?.[1] || '';
      inner.replace(/<(\w+)>([\s\S]*?)<\/\1>|<(\w+)\/>/g, (_, k, v, k2) => {
        if (k) args[k] = v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
        else args[k2] = '';
      });
      try {
        const out = handle(s, action, args);
        const xml = Object.entries(out).map(([k, v]) => `<${k}>${esc(v)}</${k}>`).join('');
        res.writeHead(200, { 'Content-Type': 'text/xml' });
        res.end(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response xmlns:u="urn:x">${xml}</u:${action}Response></s:Body></s:Envelope>`);
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'text/xml' });
        res.end(`<s:Envelope><s:Body><s:Fault><detail><UPnPError><errorCode>${e.code || 402}</errorCode></UPnPError></detail></s:Fault></s:Body></s:Envelope>`);
      }
    });
  });
}

// ---- pretend Jellyfin on 127.0.0.30:8096 ----
const JF_ALBUMS = [
  ['Rumours', 'Fleetwood Mac', 1977], ['Random Access Memories', 'Daft Punk', 2013], ['Blue', 'Joni Mitchell', 1971],
  ['In Rainbows', 'Radiohead', 2007], ['Currents', 'Tame Impala', 2015], ['Kind of Blue', 'Miles Davis', 1959],
  ['Back to Black', 'Amy Winehouse', 2006], ['Hounds of Love', 'Kate Bush', 1985], ['Discovery', 'Daft Punk', 2001],
  ['OK Computer', 'Radiohead', 1997], ['Melodrama', 'Lorde', 2017], ['Purple Rain', 'Prince', 1984],
].map(([name, artist, year], i) => ({ Id: `alb${i}`, Name: name, AlbumArtist: artist, ProductionYear: year, Type: 'MusicAlbum', ImageTags: { Primary: 't' } }));
function jfTracks(album) {
  return [1, 2, 3, 4, 5, 6].map((n) => ({
    Id: `${album.Id}-t${n}`, Name: `${album.Name} ${['Intro', 'Dreams', 'Second Hand News', 'Songbird', 'The Chain', 'Gold Dust Woman'][n - 1]}`,
    Type: 'Audio', Album: album.Name, AlbumId: album.Id, AlbumArtist: album.AlbumArtist, Artists: [album.AlbumArtist], IndexNumber: n,
    RunTimeTicks: (180 + n * 20) * 1e7, AlbumPrimaryImageTag: 't',
    MediaSources: [{ Container: n % 2 ? 'flac' : 'mp3', MediaStreams: [{ Type: 'Audio', Codec: n % 2 ? 'flac' : 'mp3', SampleRate: n === 3 ? 96000 : 44100, BitDepth: n === 3 ? 24 : 16 }] }],
  }));
}
function jellyfinServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const q = url.searchParams;
    const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (p.startsWith('/Audio/') && /\/stream\./.test(p)) {
      if (req.headers.authorization !== 'MediaBrowser Token="test-key"' && q.get('ApiKey') !== 'test-key') { res.writeHead(401); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': 4 }); return res.end('ID3x');
    }
    if (p.startsWith('/Items/') && p.endsWith('/Images/Primary')) {
      const id = p.split('/')[2];
      const a = JF_ALBUMS.find((x) => x.Id === id) || { Name: id };
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end(art(a.Name, colorFor(a.Name)));
      return;
    }
    if (req.headers.authorization !== 'MediaBrowser Token="test-key"') { res.writeHead(401); res.end(); return; }
    if (p === '/System/Info') return json({ ServerName: 'mock-jellyfin', Version: '10.10.7' });
    if (p === '/Users') return json([{ Id: 'u1', Name: 'russell', Policy: { IsAdministrator: true } }]);
    if (p === '/Artists/AlbumArtists' || p === '/Artists') {
      const names = [...new Set(JF_ALBUMS.map((a) => a.AlbumArtist))].filter((n) => !q.get('SearchTerm') || n.toLowerCase().includes(q.get('SearchTerm').toLowerCase()));
      return json({ Items: names.map((n, i) => ({ Id: `art${i}`, Name: n, Type: 'MusicArtist' })), TotalRecordCount: names.length });
    }
    let m = /^\/Users\/u1\/Items\/(.+)$/.exec(p);
    if (m) {
      const id = m[1];
      const a = JF_ALBUMS.find((x) => x.Id === id);
      if (a) return json(a);
      if (id.startsWith('art')) return json({ Id: id, Name: 'Artist', Type: 'MusicArtist' });
      if (id === 'pl1') return json({ Id: 'pl1', Name: 'Sunday Morning', Type: 'Playlist', ImageTags: { Primary: 't' } });
      const t = JF_ALBUMS.flatMap(jfTracks).find((x) => x.Id === id);
      return json(t || {});
    }
    if (p === '/Users/u1/Items') {
      const types = q.get('IncludeItemTypes') || '';
      const term = (q.get('SearchTerm') || '').toLowerCase();
      if (q.get('ParentId')) return json({ Items: jfTracks(JF_ALBUMS.find((a) => a.Id === q.get('ParentId'))), TotalRecordCount: 6 });
      let items = [];
      if (types.includes('MusicAlbum')) items.push(...JF_ALBUMS);
      if (types.includes('Playlist')) items.push({ Id: 'pl1', Name: 'Sunday Morning', Type: 'Playlist', ChildCount: 12, ImageTags: { Primary: 't' } });
      if (types === 'Audio' || types.includes('Audio,')) items.push(...JF_ALBUMS.slice(0, 3).flatMap(jfTracks));
      if (term) items = items.filter((x) => `${x.Name} ${x.AlbumArtist}`.toLowerCase().includes(term));
      return json({ Items: items, TotalRecordCount: items.length });
    }
    if (p === '/Playlists/pl1/Items') return json({ Items: jfTracks(JF_ALBUMS[1]) });
    res.writeHead(404); res.end();
  });
}

// ---- pretend Last.fm ----
export const lastfmMock = { down: false, scrobbles: [], nowPlaying: [], secret: 'lfm-secret' };
function lastfm(req, res, url, body, json) {
  const p = Object.fromEntries(req.method === 'POST' ? new URLSearchParams(body) : url.searchParams);
  if (lastfmMock.down) { res.writeHead(503); res.end('{"error":16,"message":"Service temporarily unavailable"}'); return; }
  if (p.api_sig) {
    const base = Object.keys(p).filter((k) => k !== 'format' && k !== 'api_sig').sort().map((k) => k + p[k]).join('');
    const sig = crypto.createHash('md5').update(base + lastfmMock.secret, 'utf8').digest('hex');
    if (sig !== p.api_sig) return json({ error: 13, message: 'Invalid method signature supplied' });
  }
  switch (p.method) {
    case 'auth.getToken': return json({ token: 'tok123' });
    case 'auth.getSession': return json({ session: { name: 'russell', key: 'sess456', subscriber: 0 } });
    case 'track.updateNowPlaying': lastfmMock.nowPlaying.push(p); return json({ nowplaying: {} });
    case 'track.scrobble': {
      for (let i = 0; p[`artist[${i}]`]; i++) lastfmMock.scrobbles.push({ artist: p[`artist[${i}]`], track: p[`track[${i}]`], album: p[`album[${i}]`], timestamp: Number(p[`timestamp[${i}]`]) });
      return json({ scrobbles: { '@attr': { accepted: 1, ignored: 0 } } });
    }
    case 'track.getSimilar': return json({ similartracks: { track: ['Dreams', 'Landslide', 'Rhiannon', 'Everywhere', 'The Chain', 'Go Your Own Way'].map((n) => ({ name: n, artist: { name: 'Fleetwood Mac' } })) } });
    case 'artist.getInfo': return json({ artist: { name: p.artist, url: 'https://www.last.fm/music/x', stats: { listeners: '3400000', playcount: '250000000' }, tags: { tag: [{ name: 'rock' }, { name: 'classic rock' }, { name: '70s' }] }, similar: { artist: [{ name: 'Stevie Nicks' }, { name: 'Eagles' }] }, bio: { content: `${p.artist} are a British-American rock band formed in London in 1967. They have sold more than 120 million records worldwide, making them one of the best-selling bands of all time.\n\nThe band's best-known line-up featured Mick Fleetwood, John McVie, Christine McVie, Lindsey Buckingham and Stevie Nicks. <a href="x">Read more on Last.fm</a>. User-contributed text is available under the Creative Commons.` } } });
    case 'album.getInfo': return json({ album: { name: p.album, url: 'https://www.last.fm/music/x/y', listeners: '1500000', playcount: '60000000', tags: { tag: [{ name: 'albums I own' }, { name: 'soft rock' }] }, wiki: { published: '01 Jan 2009', content: `${p.album} is the eleventh studio album by ${p.artist}. Largely recorded in California in 1976, it was released in February 1977 and became one of the best-selling albums of all time.` } } });
    default: return json({ error: 3, message: 'Invalid method' });
  }
}

// ---- pretend Apple Music library API (MusicKit) ----
export const appleLibMock = { publicKey: null, userToken: 'mut-123', refuseNext: 0 };
function verifyJwt(auth) {
  const [h, p, sig] = String(auth || '').replace(/^Bearer /, '').split('.');
  if (!sig || !appleLibMock.publicKey) return false;
  const header = JSON.parse(Buffer.from(h, 'base64url'));
  const ok = crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: appleLibMock.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'));
  const payload = JSON.parse(Buffer.from(p, 'base64url'));
  return ok && header.alg === 'ES256' && header.kid === 'KEY1234567' && payload.iss === 'TEAM123456' && payload.exp > Date.now() / 1000;
}
function appleLibraryMock(req, res, url, json) {
  if (appleLibMock.refuseNext > 0) { appleLibMock.refuseNext--; res.writeHead(401); return res.end(); }
  if (!verifyJwt(req.headers.authorization) || req.headers['music-user-token'] !== appleLibMock.userToken) {
    res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ errors: [{ status: '401', title: 'Unauthorized' }] }));
  }
  const art = { url: 'http://127.0.0.11:1400/getaa?u=lib&s={w}x{h}' };
  const song = (id, name, catalogId, n) => ({ id, type: 'library-songs', attributes: { name, artistName: 'Fleetwood Mac', albumName: 'Rumours', trackNumber: n, durationInMillis: 200000, artwork: art, playParams: { id, kind: 'song', isLibrary: true, ...(catalogId ? { catalogId } : {}) } } });
  const p = url.pathname;
  if (p === '/v1/me/library/playlists') {
    if (!url.searchParams.get('offset')) return json({ data: [{ id: 'p.AAA', attributes: { name: 'Sunday Morning', artwork: art } }], next: '/v1/me/library/playlists?offset=1' });
    return json({ data: [{ id: 'p.BBB', attributes: { name: 'Road Trip' } }] });
  }
  if (p === '/v1/me/library/playlists/p.AAA') return json({ data: [{ id: 'p.AAA', attributes: { name: 'Sunday Morning', artwork: art } }] });
  if (p === '/v1/me/library/playlists/p.AAA/tracks') return json({ data: [song('i.1', 'Dreams', '1440656472', 2), song('i.2', 'My Own Demo', '', 1), song('i.3', 'Landslide', '1440656480', 3)] });
  if (p === '/v1/me/library/albums') return json({ data: [
    { id: 'l.old', attributes: { name: 'Rumours', artistName: 'Fleetwood Mac', releaseDate: '1977-02-04', artwork: art } },
    { id: 'l.new', attributes: { name: 'Tusk', artistName: 'Fleetwood Mac', releaseDate: '1979-10-12', artwork: art } },
  ] });
  res.writeHead(404); return res.end('{}');
}

// ---- pretend Spotify accounts + Web API (under /spaccounts and /spotify) ----
export const spotifyMock = { tokens: [], refresh: 'rt-1', access: 'at-1' };
function spotifyApi(req, res, url, body, json) {
  const p = url.pathname;
  if (p === '/spaccounts/api/token') {
    const f = new URLSearchParams(body);
    spotifyMock.tokens.push(Object.fromEntries(f));
    if (f.get('client_id') !== 'sp-client') { res.writeHead(400); return res.end('{"error":"invalid_client"}'); }
    if (f.get('grant_type') === 'authorization_code' && f.get('code') === 'good-code' && f.get('code_verifier')) {
      return json({ access_token: spotifyMock.access, refresh_token: spotifyMock.refresh, expires_in: 3600 });
    }
    if (f.get('grant_type') === 'refresh_token' && f.get('refresh_token') === spotifyMock.refresh) return json({ access_token: spotifyMock.access, expires_in: 3600 });
    res.writeHead(400); return res.end('{"error":"invalid_grant"}');
  }
  if (req.headers.authorization !== `Bearer ${spotifyMock.access}`) { res.writeHead(401); return res.end('{}'); }
  const base = 'http://127.0.0.31:8080/spotify';
  const img = [{ url: 'https://i.scdn.co/image/big', width: 640 }, { url: 'https://i.scdn.co/image/small', width: 64 }];
  const album = (id, name, date) => ({ id, name, release_date: date, total_tracks: 2, images: img, artists: [{ name: 'Khruangbin' }] });
  const track = (id, name, n, a) => ({ id, type: 'track', name, track_number: n, duration_ms: 200000, artists: [{ name: 'Khruangbin' }], album: a, explicit: false });
  const A1 = album('2X5fAv', 'Mordechai', '2020-06-26');
  const A2 = album('7fvYk1', 'Con Todo El Mundo', '2018-01-26');
  if (p === '/spotify/v1/me') return json({ id: 'russ', display_name: 'Russell', product: 'premium' });
  if (p === '/spotify/v1/search' && url.searchParams.get('q') === 'forbidden') { res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { status: 403, message: 'Active premium subscription required for the owner of the app.' } })); }
  if (p === '/spotify/v1/me/playlists') {
    if (!url.searchParams.get('offset')) return json({ items: [{ id: 'PL1', name: 'Sunday Sofa', images: img, owner: { display_name: 'Russell' } }], next: `${base}/v1/me/playlists?offset=1&limit=50` });
    return json({ items: [{ id: 'PL2', name: 'Road Trip', images: [], owner: { display_name: 'Russell' } }], next: null });
  }
  if (p === '/spotify/v1/me/albums') return json({ items: [{ album: A2 }, { album: A1 }], next: null });
  if (p === '/spotify/v1/search') return json({ tracks: { items: [track('3TRK1', 'Time (You and I)', 1, A1)] }, albums: { items: [A1] }, artists: { items: [{ id: 'ART1', name: 'Khruangbin', images: img, genres: ['psych'] }] }, playlists: { items: [null, { id: 'PL9', name: 'Psych Mix', images: img, owner: { display_name: 'Spotify' } }] } });
  if (p === '/spotify/v1/albums/2X5fAv') return json({ ...A1, tracks: { items: [track('3TRK1', 'Time (You and I)', 1), track('3TRK2', 'Pelota', 2)], next: null } });
  if (p === '/spotify/v1/playlists/PL1') return json({ id: 'PL1', name: 'Sunday Sofa', images: img, owner: { display_name: 'Russell' } });
  if (p === '/spotify/v1/playlists/PL1/items') return json({ items: [{ item: track('3TRK2', 'Pelota', 2, A1) }, { item: { id: 'EP1', type: 'episode', name: 'A podcast' } }, { track: track('3TRK3', 'Maria También', 3, A2) }], next: null });
  res.writeHead(404); return res.end('{}');
}

// ---- pretend Apple search API, Wikipedia and Last.fm on 127.0.0.31:8080 ----
function itunesServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    let body = '';
    for await (const c of req) body += c;
    if (url.pathname === '/2.0/') return lastfm(req, res, url, body, json);
    if (url.pathname.startsWith('/spaccounts/') || url.pathname.startsWith('/spotify/')) return spotifyApi(req, res, url, body, json);
    if (url.pathname.startsWith('/v1/me/')) return appleLibraryMock(req, res, url, json);
    if (url.pathname.startsWith('/api/rest_v1/page/summary/')) {
      const t = decodeURIComponent(url.pathname.split('/').pop()).replace(/_/g, ' ');
      return json({ type: 'standard', title: t, description: 'rock band', extract: `${t} is a rock band (from Wikipedia).`, content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/x' } } });
    }
    const albumRow = (i, name) => ({ wrapperType: 'collection', collectionType: 'Album', collectionId: 900 + i, collectionName: name, artistName: 'Fleetwood Mac', artistId: 77, artworkUrl100: `http://127.0.0.11:1400/getaa?u=${encodeURIComponent(name)}&x=/100x100bb.jpg`, releaseDate: `${1975 + i}-01-01`, trackCount: 11 });
    const songRow = (i, name) => ({ wrapperType: 'track', kind: 'song', trackId: 5000 + i, trackName: name, artistName: 'Fleetwood Mac', collectionName: 'Rumours', collectionId: 900, artworkUrl100: albumRow(0, 'Rumours').artworkUrl100, trackTimeMillis: 210000 + i * 1000 });
    if (url.pathname === '/search') {
      const e = url.searchParams.get('entity');
      if (e === 'song') return json({ results: ['Dreams', 'Go Your Own Way', 'The Chain', 'Everywhere', 'Landslide', 'Rhiannon'].map((n, i) => songRow(i, n)) });
      if (e === 'album') return json({ results: ['Rumours', 'Tusk', 'Tango in the Night', 'Mirage', 'Fleetwood Mac'].map((n, i) => albumRow(i, n)) });
      return json({ results: [{ wrapperType: 'artist', artistId: 77, artistName: 'Fleetwood Mac', primaryGenreName: 'Rock' }] });
    }
    if (url.pathname === '/lookup') {
      const id = Number(url.searchParams.get('id'));
      if (id === 77) return json({ results: [{ wrapperType: 'artist', artistId: 77, artistName: 'Fleetwood Mac' }, ...['Rumours', 'Tusk', 'Mirage'].map((n, i) => albumRow(i, n))] });
      return json({ results: [albumRow(id - 900, 'Rumours'), ...['Second Hand News', 'Dreams', 'Never Going Back Again', "Don't Stop", 'Go Your Own Way', 'Songbird'].map((n, i) => songRow(i, n))] });
    }
    if (url.pathname.includes('most-played')) {
      return json({ feed: { results: ['Rumours', 'Tusk', 'Abbey Road', 'Thriller', 'Nevermind', 'Blue Lines', 'Dummy', 'Ágætis byrjun'].map((n, i) => ({ id: String(900 + i), name: n, artistName: ['Fleetwood Mac', 'Fleetwood Mac', 'The Beatles', 'Michael Jackson', 'Nirvana', 'Massive Attack', 'Portishead', 'Sigur Rós'][i], artworkUrl100: `http://127.0.0.11:1400/getaa?u=${encodeURIComponent(n)}&x=/100x100bb.jpg` })) } });
    }
    res.writeHead(404); res.end();
  });
}

export async function startMock() {
  const servers = [];
  for (const s of speakers) {
    const srv = speakerServer(s);
    await new Promise((r) => srv.listen(1400, s.ip, r));
    servers.push(srv);
  }
  const jf = jellyfinServer();
  await new Promise((r) => jf.listen(8096, '127.0.0.30', r));
  const it = itunesServer();
  await new Promise((r) => it.listen(8080, '127.0.0.31', r));
  servers.push(jf, it);
  return () => servers.forEach((x) => x.close());
}

if (process.argv[1] && process.argv[1].endsWith('mock-sonos.js')) {
  startMock().then(() => console.log(`Mock Sonos speakers on ${speakers.map((s) => s.ip).join(', ')}; Jellyfin on 127.0.0.30:8096 (key test-key)`));
}

// ---- pretend Google Cast speaker on 127.0.0.40 (plain TCP instead of TLS for the test) ----
import { encodeMessage, decodeMessage } from '../src/cast.js';
export const castMock = { loaded: null, volume: 0.3, app: null, state: 'IDLE', index: 0, commands: [] };
export async function startCastMock() {
  const srv = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    const send = (namespace, data, source = 'receiver-0') => sock.write(encodeMessage({ source, destination: 'sender-0', namespace, data }));
    const recvStatus = (requestId) => send('urn:x-cast:com.google.cast.receiver', { type: 'RECEIVER_STATUS', requestId, status: {
      volume: { level: castMock.volume, muted: false }, applications: castMock.app ? [{ appId: castMock.app, transportId: 'web-1', sessionId: 's1' }] : [] } });
    const mediaStatus = (requestId) => {
      const item = castMock.loaded?.[castMock.index];
      send('urn:x-cast:com.google.cast.media', { type: 'MEDIA_STATUS', requestId, status: item ? [{ mediaSessionId: 7, playerState: castMock.state, currentTime: 12, media: item.media }] : [] }, 'web-1');
    };
    sock.on('error', () => {});
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4) {
        const len = buf.readUInt32BE(0);
        if (buf.length < 4 + len) break;
        const m = decodeMessage(buf.subarray(4, 4 + len));
        buf = buf.subarray(4 + len);
        const { type, requestId } = m.data || {};
        if (m.namespace.endsWith('.receiver')) {
          if (type === 'LAUNCH') castMock.app = m.data.appId;
          if (type === 'SET_VOLUME' && m.data.volume.level !== undefined) castMock.volume = m.data.volume.level;
          recvStatus(requestId);
        }
        if (m.namespace.endsWith('.media')) {
          castMock.commands.push(type);
          if (type === 'QUEUE_LOAD') { castMock.loaded = m.data.items; castMock.index = m.data.startIndex; castMock.state = 'PLAYING'; }
          if (type === 'PAUSE') castMock.state = 'PAUSED';
          if (type === 'PLAY') castMock.state = 'PLAYING';
          if (type === 'QUEUE_UPDATE') castMock.index += m.data.jump;
          mediaStatus(requestId);
        }
      }
    });
  });
  const info = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ name: 'Kitchen Nest Hub' })); });
  await new Promise((r) => srv.listen(8009, '127.0.0.40', r));
  await new Promise((r) => info.listen(8008, '127.0.0.40', r));
  return () => { srv.close(); info.close(); };
}
