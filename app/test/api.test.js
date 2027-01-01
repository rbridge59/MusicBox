// End-to-end tests against the pretend Sonos household in mock-sonos.js.
// Run with: npm test   (needs Linux loopback addresses 127.0.0.x)

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { startMock, speakers, calls, lastfmMock, appleLibMock, startCastMock, castMock, spotifyMock, enqueueMock } from './mock-sonos.js';
import crypto from 'node:crypto';
import { LastFm } from '../src/lastfm.js';
import { parseDidl, hmsToSeconds } from '../src/xml.js';
import { Jellyfin } from '../src/jellyfin.js';
import { AlexaSkill } from '../src/alexa.js';
import { AppleMusic } from '../src/apple.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 18090;
const base = `http://127.0.0.1:${PORT}`;
let stopMock;
let stopCast;
let server;
let data;

const get = async (p) => (await fetch(base + p)).json();
const post = async (p, body) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BEDROOM = speakers[0].uuid;
const KITCHEN = speakers[4].uuid;

before(async () => {
  stopMock = await startMock();
  stopCast = await startCastMock();
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-'));
  server = spawn(process.execPath, ['src/server.js'], {
    cwd: root,
    env: {
      ...process.env, PORT: String(PORT), DATA_DIR: data, SONOS_HOSTS: speakers[2].ip, POLL_MS: '500',
      JELLYFIN_URL: 'http://127.0.0.30:8096', JELLYFIN_API_KEY: 'test-key',
      APPLE_SEARCH_BASE: 'http://127.0.0.31:8080', APPLE_CHART_BASE: 'http://127.0.0.31:8080',
      WIKI_BASE: 'http://127.0.0.31:8080', APPLE_MUSIC_API_BASE: 'http://127.0.0.31:8080', APPLE_RETRY_MS: '5', ENQUEUE_RETRY_MS: '5', SPOTIFY_API_BASE: 'http://127.0.0.31:8080/spotify', SPOTIFY_ACCOUNTS_BASE: 'http://127.0.0.31:8080/spaccounts', CAST_HOSTS: '127.0.0.40', CAST_TLS: 'false', ALEXA_SKIP_VERIFY: 'true', ECHO_LIBRARY: path.join(root, 'test/mock-amazon.js'), ECHO_MOCK_LOG: path.join(data, 'echo.log'), ECHO_OPEN_MS: '600', AMAZON_LOGIN_HOST: '127.0.0.1', ALEXA_SKILL_ID: 'amzn1.ask.skill.test', PUBLIC_URL: 'http://127.0.0.1:18090', LASTFM_API_BASE: 'http://127.0.0.31:8080/2.0/',
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { const s = await get('/api/state'); if (s.players.length === 8 && s.groups.every((g) => g.now)) break; } catch {}
    await sleep(200);
  }
});

after(() => { server?.kill(); stopMock?.(); stopCast?.(); });

test('finds all eight rooms from one speaker IP and groups them', async () => {
  const s = await get('/api/state');
  assert.equal(s.players.length, 8);
  assert.deepEqual(s.players.map((p) => p.name), ['Bedroom', 'Conservatory', 'Front1', 'Frontroom2', 'Kitchen', 'Projector', 'Turntable', 'TV']);
  const kitchen = s.groups.find((g) => g.id === KITCHEN);
  assert.equal(kitchen.name, 'Kitchen + Frontroom2');
  assert.equal(kitchen.now.state, 'PLAYING');
  assert.equal(kitchen.now.artist, 'The Beatles');
  assert.match(kitchen.now.art, /^http:\/\/127\.0\.0\.15:1400\/getaa/);
  assert.equal(kitchen.now.service, 'Apple Music');
  const radio = s.groups.find((g) => g.name === 'Projector').now;
  assert.equal(radio.source, 'radio');
  assert.equal(radio.title, 'Maria También');
  assert.equal(radio.album, 'BBC Radio 6 Music');
  assert.ok(s.players.find((p) => p.name === 'Turntable').lineIn);
  assert.ok(s.players.find((p) => p.name === 'TV').tv);
});

test('Jellyfin album plays from the tapped track with album order kept', async () => {
  await post('/api/jellyfin/play', { group: BEDROOM, type: 'album', id: 'alb0', start: 2 });
  await sleep(600);
  const q = await get(`/api/queue?group=${BEDROOM}`);
  assert.equal(q.total, 6);
  assert.equal(q.items[0].title, 'Rumours Intro');
  const s = await get('/api/state');
  const now = s.groups.find((g) => g.id === BEDROOM).now;
  assert.equal(now.trackNumber, 3);
  assert.equal(now.title, 'Rumours Second Hand News');
  assert.equal(now.service, 'Jellyfin');
  // Stream URLs: 44.1k FLAC direct, 96k/24-bit converted to 48k/16-bit FLAC, MP3 direct.
  const adds = calls.filter((c) => c.action === 'AddURIToQueue' && c.room === 'Bedroom').map((c) => c.args.EnqueuedURI);
  assert.match(adds[0], /\/Audio\/alb0-t1\/stream\.flac\?static=true&ApiKey=test-key$/);
  assert.match(adds[1], /\/Audio\/alb0-t2\/stream\.mp3\?static=true/);
  assert.match(adds[2], /stream\.flac\?audioCodec=flac&maxAudioSampleRate=48000&maxAudioBitDepth=16/);
});

test('Apple Music songs and albums use the Sonos Apple Music service with the detected account', async () => {
  calls.length = 0;
  await post('/api/apple/play', { group: BEDROOM, type: 'song', id: '5001', title: 'Go Your Own Way' });
  await post('/api/apple/play', { group: BEDROOM, type: 'album', id: '900', title: 'Rumours', mode: 'add' });
  const adds = calls.filter((c) => c.action === 'AddURIToQueue');
  assert.equal(adds[0].args.EnqueuedURI, 'x-sonos-http:song%3a5001.mp4?sid=204&flags=8224&sn=3');
  assert.match(adds[0].args.EnqueuedURIMetaData, /SA_RINCON52231_X_#Svc52231-0-Token/);
  assert.equal(adds[1].args.EnqueuedURI, 'x-rincon-cpcontainer:0004206calbum%3a900');
  const r = await get('/api/apple/search?q=fleetwood');
  assert.equal(r.songs[0].title, 'Dreams');
  assert.match(r.albums[0].art, /600x600bb\.jpg$/);
});

test('favourites: radio plays directly, playlists go through the queue', async () => {
  const fav = await get('/api/favourites');
  assert.equal(fav.items.length, 6);
  calls.length = 0;
  await post('/api/favourites/play', { group: BEDROOM, id: 'FV:2/1' });
  assert.ok(calls.find((c) => c.action === 'SetAVTransportURI' && c.args.CurrentURI.startsWith('x-sonosapi-stream:s24940')));
  calls.length = 0;
  await post('/api/favourites/play', { group: BEDROOM, id: 'FV:2/0' });
  assert.ok(calls.find((c) => c.action === 'AddURIToQueue' && c.args.EnqueuedURI.includes('playlist')));
});

test('grouping, volume, transport and line-in', async () => {
  await post('/api/group', { coordinator: BEDROOM, members: [speakers[2].uuid] });
  let s = await get('/api/state');
  assert.deepEqual(s.groups.find((g) => g.id === BEDROOM).members, [BEDROOM, speakers[2].uuid]);
  await post('/api/group', { coordinator: BEDROOM, members: [] });
  s = await get('/api/state');
  assert.deepEqual(s.groups.find((g) => g.id === BEDROOM).members, [BEDROOM]);

  await post('/api/volume', { uuid: BEDROOM, volume: 33 });
  assert.equal(speakers[0].volume, 33);
  await post('/api/mute', { uuid: BEDROOM, mute: true });
  assert.equal(speakers[0].mute, true);

  await post('/api/transport', { group: BEDROOM, action: 'pause' });
  await post('/api/transport', { group: BEDROOM, action: 'shuffle', value: true });
  assert.ok(calls.find((c) => c.action === 'SetPlayMode' && c.args.NewPlayMode === 'SHUFFLE_NOREPEAT'));

  calls.length = 0;
  await post('/api/linein', { group: speakers[1].uuid, source: speakers[6].uuid });
  assert.ok(calls.find((c) => c.action === 'SetAVTransportURI' && c.args.CurrentURI === `x-rincon-stream:${speakers[6].uuid}`));
  await post('/api/linein', { group: speakers[1].uuid, source: speakers[7].uuid });
  assert.ok(calls.find((c) => c.args.CurrentURI === `x-sonos-htastream:${speakers[7].uuid}:spdif`));
});

test('settings keep the Jellyfin key secret and art proxy only fetches known hosts', async () => {
  const s = await get('/api/settings');
  assert.ok(!JSON.stringify(s).includes('test-key'));
  await post('/api/settings', { jellyfinUser: 'russell', jellyfinApiKey: '' });
  assert.equal((await post('/api/jellyfin/test', {})).ok, true);
  // A refused key comes back as 424 with the real reason, not a bare 502.
  await post('/api/settings', { jellyfinApiKey: 'wrong-key' });
  const bad = await fetch(`${base}/api/jellyfin/test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(bad.status, 424);
  assert.match((await bad.json()).error, /rejected the API key/);
  await post('/api/settings', { jellyfinApiKey: 'test-key' });
  assert.equal((await post('/api/jellyfin/test', {})).ok, true);
  assert.equal((await fetch(`${base}/api/art?u=${encodeURIComponent('http://169.254.169.254/latest')}`)).status, 400);
  const art = await fetch(`${base}/api/art?u=${encodeURIComponent(`http://${speakers[0].ip}:1400/getaa?u=x`)}`);
  assert.equal(art.status, 200);
});

test('xml helpers', () => {
  assert.equal(hmsToSeconds('1:02:03'), 3723);
  const d = parseDidl('<DIDL-Lite><item id="a" parentID="b"><dc:title>A &amp; B</dc:title><res protocolInfo="x" duration="0:03:00">http://h/x?a=1&amp;b=2</res></item></DIDL-Lite>');
  assert.equal(d[0].title, 'A & B');
  assert.equal(d[0].uri, 'http://h/x?a=1&b=2');
  const jf = new Jellyfin(() => ({ jellyfinUrl: 'http://jf:8096', jellyfinApiKey: 'k' }));
  const item = jf.sonosItem({ Id: 'x', Name: 'Tom & Jerry', Artists: ['A'], MediaSources: [{ Container: 'mp3' }] });
  assert.match(item.metadata, /Tom &amp; Jerry/);
  const am = new AppleMusic(() => ({}));
  assert.match(am.sonosItem('song', '1', 'x', null).uri, /sn=1$/);
});

test('Last.fm: connect an account through the app, then now-playing updates are sent', async () => {
  await post('/api/settings', { lastfmApiKey: 'lfm-key', lastfmSecret: 'lfm-secret' });
  const c = await post('/api/lastfm/connect', {});
  assert.match(c.url, /^https:\/\/www\.last\.fm\/api\/auth\/\?api_key=lfm-key&token=tok123$/);
  const f = await post('/api/lastfm/finish', {});
  assert.equal(f.user, 'russell');
  const st = await get('/api/lastfm');
  assert.equal(st.connected, true);
  assert.equal(st.enabled, true);
  await sleep(1500);
  assert.ok(lastfmMock.nowPlaying.some((n) => n.artist === 'The Beatles' && n.sk === 'sess456'));
  const settings = await get('/api/settings');
  assert.ok(!JSON.stringify(settings).includes('lfm-secret') && !JSON.stringify(settings).includes('sess456'));
});

test('artist and album info come from Last.fm, with a 1500px cover for Immersive View', async () => {
  const al = await get(`/api/info/album?artist=${encodeURIComponent('Fleetwood Mac')}&album=${encodeURIComponent('Rumours (Deluxe Edition)')}`);
  assert.equal(al.source, 'Last.fm');
  assert.match(al.bio, /eleventh studio album/);
  assert.match(al.art, /1500x1500bb\.jpg$/);
  const ar = await get(`/api/info/artist?artist=${encodeURIComponent('Fleetwood Mac')}`);
  assert.equal(ar.source, 'Last.fm');
  assert.ok(!ar.bio.includes('Read more on Last.fm') && !ar.bio.includes('Creative Commons'));
  assert.deepEqual(ar.similar, ['Stevie Nicks', 'Eagles']);
});

test('collections hold albums from both sources, newest release first', async () => {
  const c = await post('/api/collections', { name: 'Road trip' });
  await post(`/api/collections/${c.id}/add`, { album: { source: 'jellyfin', id: 'alb5', title: 'Kind of Blue', artist: 'Miles Davis', released: '1959-08-17' } });
  await post(`/api/collections/${c.id}/add`, { album: { source: 'apple', id: '901', title: 'Tusk', artist: 'Fleetwood Mac', released: '1979-10-12' } });
  await post(`/api/collections/${c.id}/add`, { album: { source: 'jellyfin', id: 'alb4', title: 'Currents', artist: 'Tame Impala', released: '2015-07-17' } });
  await post(`/api/collections/${c.id}/add`, { album: { source: 'jellyfin', id: 'alb4', title: 'Currents', artist: 'Tame Impala', released: '2015-07-17' } });
  let r = await get(`/api/collections/${c.id}`);
  assert.deepEqual(r.items.map((x) => x.title), ['Currents', 'Tusk', 'Kind of Blue']);
  r = await get(`/api/collections/${c.id}?sort=oldest`);
  assert.deepEqual(r.items.map((x) => x.title), ['Kind of Blue', 'Tusk', 'Currents']);
  assert.deepEqual((await get('/api/collections-for?source=apple&id=901')).ids, [c.id]);
  await post(`/api/collections/${c.id}/remove`, { source: 'apple', id: '901' });
  assert.equal((await get('/api/collections')).items.find((x) => x.id === c.id).count, 2);
  const jf = await get('/api/jellyfin/albums');
  assert.equal(jf.items.length > 0, true);
});

test('scrobbler: half the track or 4 minutes, survives Last.fm outages, no doubles', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfm-'));
  const cfg = { lastfmApiKey: 'lfm-key', lastfmSecret: 'lfm-secret', lastfmSession: 'sess456', lastfmUser: 'russell' };
  process.env.LASTFM_API_BASE = 'http://127.0.0.31:8080/2.0/';
  const lf = new LastFm({ getConfig: () => cfg, saveConfig: () => {}, dataDir: dir, log: { warn() {} } });
  clearInterval(lf.timer);
  lastfmMock.scrobbles.length = 0;
  lastfmMock.down = true;
  const song = (pos, extra = {}) => ({ state: 'PLAYING', source: 'queue', artist: 'Kate Bush', title: 'Running Up That Hill', album: 'Hounds of Love', duration: 300, position: pos, ...extra });
  let t = 1_800_000_000_000;
  // Two separate rooms playing the same song at once.
  for (let s = 0; s <= 160; s += 2, t += 2000) lf.observe([{ id: 'A', now: song(s) }, { id: 'B', now: song(s) }], t);
  await sleep(300);
  assert.equal(lf.queue.length, 1, 'one scrobble queued while Last.fm is down');
  assert.ok(fs.existsSync(path.join(dir, 'scrobble-queue.json')), 'queue saved to disk');
  // A fresh server (e.g. after a restart) picks the waiting scrobble up and sends it.
  lastfmMock.down = false;
  const lf2 = new LastFm({ getConfig: () => cfg, saveConfig: () => {}, dataDir: dir, log: { warn() {} } });
  clearInterval(lf2.timer);
  assert.equal(lf2.queue.length, 1);
  await lf2.flush();
  assert.equal(lf2.queue.length, 0);
  assert.equal(lastfmMock.scrobbles.length, 1);
  assert.equal(lastfmMock.scrobbles[0].track, 'Running Up That Hill');
  // Paused time doesn't count; skipped tracks aren't scrobbled.
  for (let s = 0; s < 100; s += 2, t += 2000) lf2.observe([{ id: 'A', now: song(10, { title: 'Paused', state: 'PAUSED_PLAYBACK' }) }], t);
  for (let s = 0; s < 20; s += 2, t += 2000) lf2.observe([{ id: 'A', now: song(s, { title: 'Skipped' }) }], t);
  // Radio and line-in are ignored by default.
  for (let s = 0; s < 400; s += 2, t += 2000) lf2.observe([{ id: 'A', now: song(0, { title: 'On the radio', source: 'radio', duration: 0 }) }], t);
  await sleep(200);
  assert.equal(lf2.queue.length + lastfmMock.scrobbles.length, 1);
});

test('history: records plays per room after 30 s, powers My Flow, stats and insights', async () => {
  const { History } = await import('../src/history.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-'));
  let t = 1_800_000_000_000;
  const h = new History({ dataDir: dir, now: () => t });
  const players = [{ uuid: 'A', name: 'Kitchen' }, { uuid: 'B', name: 'Bedroom' }];
  const groups = [{ id: 'A', members: ['A', 'B'] }];
  const st = (title, pos) => new Map([['A', { state: 'PLAYING', source: 'queue', artist: 'Kate Bush', title, album: 'Hounds of Love', duration: 200, position: pos, trackUri: `x-sonos-http:song%3a${title.length}.mp4?sid=204&flags=8224&sn=3`, service: 'Apple Music' }]]);
  for (let s = 0; s < 40; s += 2, t += 2000) h.observe(groups, players, st('Cloudbusting', s), t);
  for (let s = 0; s < 10; s += 2, t += 2000) h.observe(groups, players, st('Skipped', s), t);
  for (let s = 0; s < 60; s += 2, t += 2000) h.observe(groups, players, st('Cloudbusting', s), t);
  h.observe([], players, new Map(), t);
  assert.equal(h.plays.length, 2, 'skipped track not recorded');
  assert.deepEqual(h.plays[0].rooms, ['Kitchen', 'Bedroom']);
  const again = new History({ dataDir: dir, now: () => t });
  assert.equal(again.plays.length, 2, 'history survives a restart');
  const s = again.stats({ range: '7d' });
  assert.equal(s.totals.plays, 2);
  assert.equal(s.rooms.find((r) => r.room === 'Kitchen').plays, 2);
  assert.equal(s.topTracks[0].name, 'Cloudbusting');
  assert.equal(again.stats({ range: '7d', room: 'Bedroom' }).totals.plays, 2);
});

test('My Flow, Quick Play and Endless Mix over the API', async () => {
  // Seed a fresh server-side history by playing through the API is slow, so use the seeded demo instead.
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-'));
  const seed = spawn(process.execPath, ['test/seed-history.js', data], { cwd: root });
  await new Promise((r) => seed.on('exit', r));
  const PORT2 = 18091;
  const srv = spawn(process.execPath, ['src/server.js'], {
    cwd: root, stdio: 'ignore',
    env: { ...process.env, PORT: String(PORT2), DATA_DIR: data, SONOS_HOSTS: speakers[2].ip, POLL_MS: '500', JELLYFIN_URL: 'http://127.0.0.30:8096', JELLYFIN_API_KEY: 'test-key', APPLE_SEARCH_BASE: 'http://127.0.0.31:8080', LASTFM_API_BASE: 'http://127.0.0.31:8080/2.0/', LASTFM_API_KEY: 'lfm-key', LASTFM_SECRET: 'lfm-secret' },
  });
  const b2 = `http://127.0.0.1:${PORT2}`;
  const g2 = async (p) => (await fetch(b2 + p)).json();
  const p2 = async (p, body) => { const r = await fetch(b2 + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
  try {
    for (let i = 0; i < 40; i++) { try { if ((await g2('/api/state')).players.length === 8) break; } catch {} await sleep(200); }
    const flow = await g2('/api/flow');
    assert.ok(flow.flows.find((f) => f.id === 'on-repeat'));
    assert.ok(flow.insights.length >= 3);
    const detail = await g2('/api/flow/on-repeat');
    assert.ok(!JSON.stringify(detail).includes('ApiKey') && !JSON.stringify(detail).includes('api_key'), 'stream URLs with the Jellyfin key stay on the server');
    const conserv = speakers[1].uuid;
    calls.length = 0;
    await p2('/api/flow/play', { group: conserv, id: 'on-repeat' });
    assert.ok(calls.filter((c) => c.action === 'AddURIToQueue').length >= 1);
    await p2('/api/quickplay/add', { tile: { source: 'flow', type: 'flow', id: 'on-repeat', title: 'On Repeat' } });
    await p2('/api/quickplay/add', { tile: { source: 'sonos', type: 'favourite', id: 'FV:2/1', title: 'BBC Radio 6 Music' } });
    assert.equal((await g2('/api/quickplay')).items.length, 2);
    calls.length = 0;
    await p2('/api/quickplay/play', { group: conserv, id: 'sonos:favourite:FV:2/1' });
    assert.ok(calls.find((c) => c.action === 'SetAVTransportURI' && c.args.CurrentURI.startsWith('x-sonosapi-stream')));
    const stats = await g2('/api/stats?range=30d');
    assert.ok(stats.totals.minutes > 0 && stats.rooms.length > 0 && stats.byHour.length === 24);
    // Endless Mix: last track of a Jellyfin album gets similar music added.
    const front1 = speakers[2].uuid;
    await p2('/api/jellyfin/play', { group: front1, type: 'album', id: 'alb1', start: 5 });
    await p2('/api/endless', { group: front1, on: true });
    let q;
    for (let i = 0; i < 30; i++) { await sleep(300); q = await g2(`/api/queue?group=${front1}`); if (q.total > 6) break; }
    assert.ok(q.total > 6, 'tracks were added');
    assert.ok(q.items.slice(6).every((t) => !t.title.startsWith('Random Access')), 'added music is new');
    assert.equal((await g2('/api/state')).groups.find((g) => g.id === front1).endless, true);
  } finally { srv.kill(); }
});

test('a failed play keeps the room\'s queue, and library shortcuts are hidden', async () => {
  const favs = await get('/api/favourites');
  assert.ok(!favs.items.some((f) => f.title === 'Folders'));
  const lists = await get('/api/sonos-playlists');
  await post('/api/sonos-playlists/play', { group: BEDROOM, id: lists.items.find((p) => p.title === 'Party').id });
  const before = await get(`/api/queue?group=${BEDROOM}`);
  assert.ok(before.total > 0);
  await assert.rejects(post('/api/sonos-playlists/play', { group: BEDROOM, id: lists.items.find((p) => p.title === 'Broken').id }));
  const afterFail = await get(`/api/queue?group=${BEDROOM}`);
  assert.deepEqual(afterFail.items.map((t) => t.title), before.items.map((t) => t.title));
  // Added fine but nothing will start (UPnP 701): the old queue still survives.
  await assert.rejects(post('/api/sonos-playlists/play', { group: BEDROOM, id: lists.items.find((p) => p.title === 'Unsigned').id }), /isn't signed in/);
  const after701 = await get(`/api/queue?group=${BEDROOM}`);
  assert.deepEqual(after701.items.map((t) => t.title), before.items.map((t) => t.title));
  // A working play replaces the old queue completely.
  await post('/api/sonos-playlists/play', { group: BEDROOM, id: lists.items.find((p) => p.title === 'Party').id });
  const replaced = await get(`/api/queue?group=${BEDROOM}`);
  assert.equal(replaced.total, before.total);
});

test('Apple Music library: MusicKit key + sign-in shows your playlists and plays them through Sonos', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  appleLibMock.publicKey = publicKey;
  assert.equal((await get('/api/applelib/status')).configured, false);
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  // Pasted with its line breaks squashed, as a phone keyboard might.
  await post('/api/settings', { appleTeamId: 'TEAM123456', appleKeyId: 'KEY1234567', appleKey: pem.replace(/\n/g, ' ') });
  const settings = await get('/api/settings');
  assert.ok(!JSON.stringify(settings).includes(pem.split('\n')[1]), 'key never returned');
  assert.equal(settings.appleLibrary.configured, true);
  assert.equal(settings.appleLibrary.signedIn, false);
  assert.match((await get('/api/applelib/devtoken')).token, /^ey[\w-]+\.[\w-]+\.[\w-]+$/);
  await post('/api/applelib/token', { token: 'mut-123' });
  assert.equal((await get('/api/settings')).appleUserToken, undefined);
  const home = await get('/api/applelib/home');
  assert.deepEqual(home.playlists.map((p) => p.title), ['Sunday Morning', 'Road Trip']);
  assert.deepEqual(home.albums.map((a) => a.title), ['Tusk', 'Rumours']);
  // Apple's gateway sometimes refuses a good request with an empty 401; MusicBox retries.
  appleLibMock.refuseNext = 3;
  assert.deepEqual((await get('/api/applelib/home')).playlists.map((p) => p.title), ['Sunday Morning', 'Road Trip']);
  assert.equal(appleLibMock.refuseNext, 0);
  appleLibMock.refuseNext = 100;
  const busy = await fetch(`${base}/api/applelib/playlist/p.AAA`);
  assert.equal(busy.status, 424);
  assert.match((await busy.json()).error, /busy/);
  appleLibMock.refuseNext = 0;
  const pl = await get('/api/applelib/playlist/p.AAA');
  assert.deepEqual(pl.items.map((t) => t.id), ['1440656472', '1440656480']);
  assert.equal(pl.skipped, 1);
  calls.length = 0;
  await post('/api/applelib/play', { group: BEDROOM, type: 'playlist', id: 'p.AAA' });
  await sleep(300);
  const added = calls.filter((c) => c.action === 'AddURIToQueue').map((c) => c.args.EnqueuedURI);
  assert.ok(added[0].startsWith('x-sonos-http:song%3a1440656472.mp4?sid=204'));
  assert.ok(added.some((u) => u.includes('1440656480')));
  // An expired sign-in gives a clear message.
  appleLibMock.userToken = 'other';
  await assert.rejects(get('/api/applelib/playlist/p.AAA').then((r) => { if (r.error) throw new Error(r.error); }), /Sign in again/);
  await post('/api/applelib/signout', {});
  assert.equal((await get('/api/applelib/status')).signedIn, false);
});

test('sound settings: bass, treble, loudness per room, night mode and speech on the Playbar, all rooms at once', async () => {
  const tv = speakers.find((x) => x.model === 'Playbar');
  let t = await get(`/api/tone?uuid=${BEDROOM}`);
  assert.deepEqual([t.bass, t.treble, t.loudness, 'nightMode' in t], [0, 0, true, false]);
  t = await post('/api/tone', { uuid: BEDROOM, bass: 4, treble: -12, loudness: false });
  assert.deepEqual([t.bass, t.treble, t.loudness], [4, -10, false]);
  t = await post('/api/tone', { uuid: tv.uuid, nightMode: true, speech: true });
  assert.equal(t.nightMode, true);
  assert.equal(t.speech, true);
  const r = await post('/api/tone', { all: true, bass: 2, treble: 1, loudness: true });
  assert.equal(r.rooms, 8);
  assert.equal((await get(`/api/tone?uuid=${KITCHEN}`)).bass, 2);
});

test('Google Cast: finds the device, plays Jellyfin albums on it, pause, skip, volume; Apple Music refused', async () => {
  let devs = [];
  for (let i = 0; i < 40 && !devs.length; i++) { devs = (await get('/api/cast')).devices; if (!devs.length) await sleep(250); }
  assert.equal(devs[0].name, 'Kitchen Nest Hub');
  const id = devs[0].id;
  assert.equal(devs[0].volume, 30);
  const albums = await get('/api/jellyfin/albums');
  await post('/api/jellyfin/play', { group: id, type: 'album', id: albums.items[0].id, start: 1 });
  assert.equal(castMock.app, 'CC1AD845');
  assert.ok(castMock.loaded.length > 1);
  assert.equal(castMock.index, 1);
  assert.match(castMock.loaded[0].media.contentId, /^http:\/\/127\.0\.0\.30:8096\/Audio\//);
  await sleep(200);
  let st = await get('/api/state');
  let g = st.cast.find((c) => c.id === id);
  assert.equal(g.now.state, 'PLAYING');
  assert.equal(g.now.title, castMock.loaded[1].media.metadata.title);
  await post('/api/transport', { group: id, action: 'toggle' });
  assert.equal(castMock.state, 'PAUSED');
  await post('/api/transport', { group: id, action: 'next' });
  assert.equal(castMock.index, 2);
  await post('/api/volume', { group: id, volume: 55 });
  assert.equal(castMock.volume, 0.55);
  await assert.rejects(post('/api/apple/play', { group: id, type: 'song', id: '1', title: 'x' }), /Jellyfin music only/);
  const q = await get(`/api/queue?group=${encodeURIComponent(id)}`);
  assert.equal(q.total, castMock.loaded.length);
});

test('Alexa skill: play an album by voice, stream through signed links, next/pause/resume, refuses other skills', async () => {
  const ask = async (request, device = 'echo-mirror') => {
    const r = await fetch(base + '/alexa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      version: '1.0', context: { System: { application: { applicationId: 'amzn1.ask.skill.test' }, device: { deviceId: device } }, AudioPlayer: { offsetInMilliseconds: 42000 } },
      request: { timestamp: new Date().toISOString(), ...request } }) });
    return { status: r.status, body: await r.json() };
  };
  const albums = await get('/api/jellyfin/albums');
  const name = albums.items[0].title;
  let r = await ask({ type: 'IntentRequest', intent: { name: 'PlayAlbumIntent', slots: { album: { name: 'album', value: name.toLowerCase() } } } });
  assert.equal(r.status, 200);
  assert.match(r.body.response.outputSpeech.text, new RegExp(`Playing ${name}`));
  const play = r.body.response.directives[0];
  assert.equal(play.type, 'AudioPlayer.Play');
  assert.equal(play.playBehavior, 'REPLACE_ALL');
  const streamUrl = play.audioItem.stream.url;
  assert.match(streamUrl, /^http:\/\/127\.0\.0\.1:18090\/alexa\/stream\/[^?]+\?e=\d+&s=/);
  assert.ok(!streamUrl.includes('test-key'), 'Jellyfin key never reaches Alexa');
  const audio = await fetch(streamUrl);
  assert.equal(audio.status, 200);
  assert.equal((await fetch(streamUrl.replace(/s=[^&]+/, 's=forged'))).status, 403);
  // Nearly finished: queue the next track.
  r = await ask({ type: 'AudioPlayer.PlaybackNearlyFinished', token: play.audioItem.stream.token });
  assert.equal(r.body.response.directives[0].playBehavior, 'ENQUEUE');
  assert.equal(r.body.response.directives[0].audioItem.stream.expectedPreviousToken, play.audioItem.stream.token);
  r = await ask({ type: 'IntentRequest', intent: { name: 'AMAZON.PauseIntent' } });
  assert.equal(r.body.response.directives[0].type, 'AudioPlayer.Stop');
  r = await ask({ type: 'IntentRequest', intent: { name: 'AMAZON.ResumeIntent' } });
  assert.equal(r.body.response.directives[0].audioItem.stream.offsetInMilliseconds, 42000);
  r = await ask({ type: 'IntentRequest', intent: { name: 'AMAZON.NextIntent' } });
  assert.match(r.body.response.directives[0].audioItem.stream.token, /^1:/);
  r = await ask({ type: 'IntentRequest', intent: { name: 'PlayAlbumIntent', slots: { album: { value: 'zzzz no such album zzzz' } } } });
  assert.ok(r.body.response.outputSpeech.text);
  // Another skill's request is refused.
  const bad = await fetch(base + '/alexa', { method: 'POST', body: JSON.stringify({ context: { System: { application: { applicationId: 'amzn1.ask.skill.other' } } }, request: { type: 'LaunchRequest', timestamp: new Date().toISOString() } }) });
  assert.equal(bad.status, 403);
});

test('Alexa speakers: sign in, list Echos beside the rooms, play picks through the skill, Apple Music by name, controls', async () => {
  const log = () => fs.readFileSync(path.join(data, 'echo.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const until = async (fn) => { for (let i = 0; i < 40; i++) { const v = await fn(); if (v) return v; await sleep(50); } throw new Error('timed out'); };
  const study = async () => (await get('/api/state')).echo.find((e) => e.id === 'echo:ECHO1');
  assert.deepEqual((await get('/api/state')).echo, []);
  await assert.rejects(post('/api/volume', { group: 'echo:ECHO1', volume: 5 }), /Sign in to Amazon/);
  const login = await post('/api/echo/signin', {});
  assert.equal(login.loginUrl, 'http://127.0.0.1:3467/');
  await until(async () => (await get('/api/echo')).speakers.length);
  // Speakers only: no multi-room group, no phone.
  let list = (await get('/api/state')).echo;
  assert.deepEqual(list.map((e) => e.name), ['Hallway Show', 'Study']);
  assert.equal(list[1].volume, 35);
  await until(async () => (await get('/api/state')).echo[0].now.title === 'Dreams');
  const saved = path.join(data, 'amazon.json');
  assert.equal(fs.statSync(saved).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(await get('/api/settings')).includes('refresh-secret'), 'the Amazon sign-in never reaches the browser');

  // Jellyfin: the Echo opens the skill and gets exactly the picked song.
  const album = (await get('/api/jellyfin/albums')).items[0];
  await post('/api/jellyfin/play', { group: 'echo:ECHO1', type: 'album', id: album.id, start: 1 });
  const played = await until(() => log().find((l) => l.played));
  assert.match(played.played, /^1:/);
  let s = await study();
  assert.equal(s.now.state, 'PLAYING');
  assert.equal(s.now.trackNumber, 2);
  const q = await get('/api/queue?group=echo%3AECHO1');
  assert.equal(q.items[1].title, s.now.title);

  // Alexa reports a pause; the app's button then resumes.
  const event = (type, token, offsetInMilliseconds) => fetch(base + '/alexa', { method: 'POST', body: JSON.stringify({ context: { System: { application: { applicationId: 'amzn1.ask.skill.test' }, device: { deviceId: 'skill-ECHO1' } } }, request: { type, token, offsetInMilliseconds, timestamp: new Date().toISOString() } }) });
  await event('AudioPlayer.PlaybackStopped', played.played, 30000);
  s = await study();
  assert.deepEqual([s.now.state, s.now.position], ['PAUSED_PLAYBACK', 30]);
  await event('AudioPlayer.PlaybackStarted', '0:some-older-queue', 0);
  assert.equal((await study()).now.state, 'PAUSED_PLAYBACK');
  await post('/api/transport', { group: 'echo:ECHO1', action: 'toggle' });
  assert.equal(log().at(-1).value, 'resume');
  // Something not started by MusicBox uses the ordinary controls.
  await post('/api/transport', { group: 'echo:ECHO2', action: 'toggle' });
  assert.deepEqual(log().at(-1), { serial: 'ECHO2', command: 'pause' });

  await post('/api/volume', { uuid: 'echo:ECHO1', volume: 50 });
  await post('/api/mute', { uuid: 'echo:ECHO1', mute: true });
  assert.equal(log().at(-1).value, 0);
  await post('/api/mute', { uuid: 'echo:ECHO1', mute: false });
  assert.equal(log().at(-1).value, 50);

  // Apple Music goes by name, in plain words only.
  await post('/api/apple/play', { group: 'echo:ECHO2', type: 'album', id: '1', title: 'Rumours (Deluxe); "x"', artist: 'Fleetwood Mac' });
  assert.equal(log().at(-1).value, 'play the album Rumours Deluxe x by Fleetwood Mac on apple music');
  await post('/api/apple/play', { group: 'echo:ECHO2', type: 'album', id: '1', title: 'Rumours', start: 1, track: { title: 'Dreams', artist: 'Fleetwood Mac' } });
  assert.equal(log().at(-1).value, 'play the song Dreams by Fleetwood Mac on apple music');
  await assert.rejects(post('/api/flow/play', { group: 'echo:ECHO2', id: 'x' }), /only works on Sonos/);
  await assert.rejects(post('/api/jellyfin/play', { group: 'echo:ECHO2', type: 'album', id: album.id, mode: 'add' }), /only play now/);

  // An Echo that doesn't open the skill gives a clear message.
  const deaf = path.join(data, 'echo.log.deaf');
  fs.writeFileSync(deaf, '');
  await assert.rejects(post('/api/jellyfin/play', { group: 'echo:ECHO2', type: 'album', id: album.id }), /didn't open MusicBox/);

  const out = await post('/api/echo/signout', {});
  assert.equal(out.state, 'out');
  assert.ok(!fs.existsSync(saved));
  assert.deepEqual((await get('/api/state')).echo, []);
});

test('Alexa request checks: certificate URL must be Amazon\'s and requests must be signed', async () => {
  delete process.env.ALEXA_SKIP_VERIFY;
  const a = new AlexaSkill({ jellyfin: {}, getConfig: () => ({}), dataSecret: 'x' });
  const body = { request: { timestamp: new Date().toISOString() } };
  await assert.rejects(a.verify({}, Buffer.from('{}'), body), /Missing Alexa signature/);
  for (const u of ['http://s3.amazonaws.com/echo.api/echo-api-cert.pem', 'https://notamazon.com/echo.api/echo-api-cert.pem',
    'https://s3.amazonaws.com/EcHo.aPi/echo-api-cert.pem', 'https://s3.amazonaws.com:563/echo.api/echo-api-cert.pem',
    'https://s3.amazonaws.com/echo.api/../invalid.pem']) {
    await assert.rejects(a.verify({ signaturecertchainurl: u, 'signature-256': 'abc' }, Buffer.from('{}'), body), /not Amazon/, u);
  }
});

test('hostile paths: malformed escapes and dot segments are refused and the server keeps running', async () => {
  const raw = (path) => new Promise((resolve) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path, method: 'GET' }, (res) => { res.resume(); resolve(res.statusCode); });
    r.on('error', () => resolve(0));
    r.end();
  });
  assert.equal(await raw('/alexa/stream/%ZZ'), 400);
  assert.equal(await raw('/%ZZ'), 400);
  for (const p of ['/alexa/../api/alexa', '/alexa/%2e%2e/api/alexa', '/alexa/%252e%252e/api/alexa', '/alexa/..%5capi/alexa', '/alexa/..\\api/alexa', '/alexa%2f..%2fapi/alexa', '/alexa/./stream/x']) {
    assert.equal(await raw(p), 400, p);
  }
  assert.equal(await raw('/alexa/stream/abc?e=1&s=x'), 403);
  assert.equal((await fetch(base + '/healthz')).status, 200);
});

test('Spotify: PKCE sign-in, your playlists and albums, search, and play through Sonos with the linked account', async () => {
  assert.equal((await get('/api/spotify/status')).configured, false);
  await post('/api/settings', { spotifyClientId: 'sp-client' });
  const login = await post('/api/spotify/login', { origin: 'http://example' });
  const u = new URL(login.url);
  assert.equal(u.pathname, '/spaccounts/authorize');
  assert.equal(u.searchParams.get('client_id'), 'sp-client');
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('redirect_uri'), 'http://127.0.0.1:18090/api/spotify/callback');
  // A wrong state is refused; the right one signs in and goes back to the app.
  const bad = await fetch(`${base}/api/spotify/callback?code=good-code&state=nope`, { redirect: 'manual' });
  assert.match(bad.headers.get('location'), /spotify_error=/);
  const cb = await fetch(`${base}/api/spotify/callback?code=good-code&state=${u.searchParams.get('state')}`, { redirect: 'manual' });
  assert.equal(cb.status, 302);
  assert.equal(cb.headers.get('location'), '/?spotify=connected');
  const st = await get('/api/spotify/status');
  assert.equal(st.signedIn, true);
  assert.equal(st.user, 'Russell');
  assert.equal(st.product, 'premium');
  const refused = await fetch(`${base}/api/spotify/search?q=forbidden`);
  assert.equal(refused.status, 424);
  assert.match((await refused.json()).error, /Active premium subscription required/);
  const settings = await get('/api/settings');
  assert.ok(!JSON.stringify(settings).includes('rt-1'), 'the refresh token stays on the server');

  const home = await get('/api/spotify/home');
  assert.deepEqual(home.playlists.map((p) => p.title), ['Sunday Sofa', 'Road Trip']);
  assert.deepEqual(home.albums.map((a) => a.title), ['Mordechai', 'Con Todo El Mundo']);
  assert.equal(home.albums[0].art, 'https://i.scdn.co/image/big');
  const r = await get('/api/spotify/search?q=khruangbin');
  assert.equal(r.songs[0].title, 'Time (You and I)');
  assert.deepEqual(r.playlists.map((p) => p.id), ['PL9']);
  const pl = await get('/api/spotify/playlist/PL1');
  assert.deepEqual(pl.items.map((t) => t.id), ['3TRK2', '3TRK3']);

  // Albums go to Sonos as one container; the sn comes from the Spotify favourite.
  calls.length = 0;
  await post('/api/spotify/play', { group: BEDROOM, type: 'album', id: '2X5fAv', title: 'Mordechai' });
  await sleep(300);
  let added = calls.filter((c) => c.action === 'AddURIToQueue').map((c) => c.args);
  assert.equal(added[0].EnqueuedURI, 'x-rincon-cpcontainer:1004206cspotify%3aalbum%3a2X5fAv');
  assert.match(added[0].EnqueuedURIMetaData, /SA_RINCON2311_X_#Svc2311-0-Token/);
  // Starting part-way through a playlist queues its tracks.
  calls.length = 0;
  await post('/api/spotify/play', { group: BEDROOM, type: 'playlist', id: 'PL1', title: 'Sunday Sofa', start: 1 });
  await sleep(300);
  added = calls.filter((c) => c.action === 'AddURIToQueue').map((c) => c.args.EnqueuedURI);
  assert.deepEqual(added, ['x-sonos-spotify:spotify%3atrack%3a3TRK2?sid=9&flags=8224&sn=5', 'x-sonos-spotify:spotify%3atrack%3a3TRK3?sid=9&flags=8224&sn=5']);
  assert.equal((await get('/api/settings')).spotifyAccount.sn, '5');
  assert.equal((await get('/api/settings')).spotifyAccount.sid, '9');
  // Newer households use service 12 with account type 3079.
  const { Spotify } = await import('../src/spotify.js');
  const sp12 = new Spotify({ getConfig: () => ({}), saveConfig: () => {} }).sonosItem('song', 'abc', 'X', { sid: '12', sn: '2' });
  assert.equal(sp12.uri, 'x-sonos-spotify:spotify%3atrack%3aabc?sid=12&flags=8224&sn=2');
  assert.match(sp12.metadata, /SA_RINCON3079_X_#Svc3079-0-Token/);

  await post('/api/spotify/signout', {});
  assert.equal((await get('/api/spotify/status')).signedIn, false);
  assert.ok(spotifyMock.tokens.every((t) => !t.client_secret), 'PKCE: no client secret is ever sent');
});

test('a speaker that briefly refuses to add a song (UPnP 800) is asked again, so no songs go missing', async () => {
  calls.length = 0;
  enqueueMock.failNext = 2;
  await post('/api/apple/play', { group: BEDROOM, type: 'album', id: '900', title: 'Rumours', start: 1 });
  await sleep(500);
  assert.equal(enqueueMock.failNext, 0);
  const q = await get(`/api/queue?group=${BEDROOM}`);
  assert.equal(q.total, 6);
});
