// Listening history for every room, recorded by the server. It powers My
// Flow (smart playlists and insights), the listening statistics and the
// Endless Mix. Stored as one JSON line per play in /data/history.jsonl.

import fs from 'node:fs';
import path from 'node:path';

const DAY = 86400e3;
const MIN_PLAY = 30; // seconds before a track counts as played

const keyOf = (e) => `${e.artist.toLowerCase()}\u0000${e.title.toLowerCase()}`;
const albumKey = (e) => `${(e.artist || '').toLowerCase()}\u0000${(e.album || '').toLowerCase()}`;
const PART_OF_DAY = [
  [5, 12, 'Morning'], [12, 17, 'Afternoon'], [17, 22, 'Evening'], [22, 29, 'Late Night'],
];
function partOfDay(h) {
  const hh = h < 5 ? h + 24 : h;
  return PART_OF_DAY.find(([a, b]) => hh >= a && hh < b)[2];
}

export class History {
  constructor({ dataDir, log = console, now = () => Date.now() }) {
    this.file = path.join(dataDir, 'history.jsonl');
    this.log = log;
    this.now = now;
    this.plays = [];
    this.current = new Map(); // group id -> in-progress play
    try {
      const text = fs.readFileSync(this.file, 'utf8');
      for (const line of text.split('\n')) if (line.trim()) { try { this.plays.push(JSON.parse(line)); } catch {} }
    } catch {}
    this.plays.sort((a, b) => a.t - b.t);
  }

  // Called with every Sonos snapshot (plus the raw status, which has the
  // track URI needed to play a track again later).
  observe(groups, players, rawStatus, now = this.now()) {
    const seen = new Set();
    const nameOf = (u) => players.find((p) => p.uuid === u)?.name || '';
    for (const g of groups) {
      seen.add(g.id);
      const n = rawStatus.get(g.id);
      const music = n && (n.source === 'queue' || n.source === 'stream') && n.title && n.artist && !/^unknown artist$/i.test(n.artist);
      if (!music) { this.finish(g.id); continue; }
      const key = `${n.artist}\u0000${n.title}\u0000${n.album}`;
      let c = this.current.get(g.id);
      const restarted = c && c.key === key && n.duration && n.position + 10 < c.lastPos && c.played > MIN_PLAY;
      if (!c || c.key !== key || restarted) {
        this.finish(g.id);
        c = {
          key, lastTick: now, lastPos: n.position, played: 0,
          entry: {
            t: now - Math.round((n.position || 0) * 1000), artist: n.artist, title: n.title, album: n.album || '',
            art: n.art || '', uri: n.trackUri || '', service: n.service || '', duration: n.duration || 0,
            rooms: g.members.map(nameOf).filter(Boolean),
          },
        };
        this.current.set(g.id, c);
      }
      if (n.state === 'PLAYING') c.played += Math.min(10, Math.max(0, (now - c.lastTick) / 1000));
      c.lastTick = now;
      c.lastPos = n.position;
      // Rooms joining mid-song count too.
      for (const r of g.members.map(nameOf)) if (r && !c.entry.rooms.includes(r)) c.entry.rooms.push(r);
    }
    for (const id of [...this.current.keys()]) if (!seen.has(id)) this.finish(id);
  }

  finish(id) {
    const c = this.current.get(id);
    this.current.delete(id);
    if (!c || c.played < MIN_PLAY) return;
    this.record({ ...c.entry, played: Math.round(c.played) });
  }

  record(entry) {
    this.plays.push(entry);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, `${JSON.stringify(entry)}\n`);
    } catch (e) { this.log.warn?.(`history: ${e.message}`); }
  }

  // Plays including the ones still in progress (so stats feel live).
  all() {
    const live = [...this.current.values()].filter((c) => c.played >= MIN_PLAY).map((c) => ({ ...c.entry, played: Math.round(c.played) }));
    return live.length ? [...this.plays, ...live] : this.plays;
  }

  since(ms) {
    const from = this.now() - ms;
    return this.all().filter((p) => p.t >= from);
  }

  recentKeys(ms) { return new Set(this.since(ms).map(keyOf)); }

  // ---------- statistics ----------
  stats({ range = '30d', room = '' } = {}) {
    const spans = { '7d': 7 * DAY, '30d': 30 * DAY, '90d': 90 * DAY, '365d': 365 * DAY, all: Infinity };
    const span = spans[range] ?? spans['30d'];
    let plays = span === Infinity ? this.all() : this.since(span);
    if (room) plays = plays.filter((p) => (p.rooms || []).includes(room));
    const minutes = (arr) => Math.round(arr.reduce((a, p) => a + (p.played || 0), 0) / 60);
    const top = (arr, kf, mk, n = 10) => {
      const m = new Map();
      for (const p of arr) {
        const k = kf(p);
        if (!k) continue;
        const v = m.get(k) || { ...mk(p), plays: 0, minutes: 0 };
        v.plays++; v.minutes += (p.played || 0) / 60;
        if (!v.art && p.art) v.art = p.art;
        m.set(k, v);
      }
      return [...m.values()].sort((a, b) => b.plays - a.plays || b.minutes - a.minutes).slice(0, n).map((v) => ({ ...v, minutes: Math.round(v.minutes) }));
    };
    const byRoom = new Map();
    for (const p of plays) {
      for (const r of p.rooms || []) {
        const v = byRoom.get(r) || { room: r, plays: 0, minutes: 0, artists: new Map() };
        v.plays++; v.minutes += (p.played || 0) / 60;
        v.artists.set(p.artist, (v.artists.get(p.artist) || 0) + 1);
        byRoom.set(r, v);
      }
    }
    const rooms = [...byRoom.values()].map((v) => ({
      room: v.room, plays: v.plays, minutes: Math.round(v.minutes),
      topArtist: [...v.artists.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '',
    })).sort((a, b) => b.minutes - a.minutes);
    const byHour = Array(24).fill(0);
    const byWeekday = Array(7).fill(0);
    const byDayMap = new Map();
    for (const p of plays) {
      const d = new Date(p.t);
      byHour[d.getHours()] += (p.played || 0) / 60;
      byWeekday[(d.getDay() + 6) % 7] += (p.played || 0) / 60;
      const day = d.toISOString().slice(0, 10);
      byDayMap.set(day, (byDayMap.get(day) || 0) + (p.played || 0) / 60);
    }
    const days = Math.min(span === Infinity ? 90 : span / DAY, 90);
    const byDay = [];
    for (let i = days - 1; i >= 0; i--) {
      const day = new Date(this.now() - i * DAY).toISOString().slice(0, 10);
      byDay.push({ day, minutes: Math.round(byDayMap.get(day) || 0) });
    }
    const services = top(plays, (p) => p.service || 'Other', (p) => ({ name: p.service || 'Other' }), 6);
    return {
      range, room,
      totals: {
        plays: plays.length, minutes: minutes(plays),
        artists: new Set(plays.map((p) => p.artist.toLowerCase())).size,
        tracks: new Set(plays.map(keyOf)).size,
      },
      topArtists: top(plays, (p) => p.artist.toLowerCase(), (p) => ({ name: p.artist })),
      topAlbums: top(plays, (p) => (p.album ? albumKey(p) : ''), (p) => ({ name: p.album, artist: p.artist })),
      topTracks: top(plays, keyOf, (p) => ({ name: p.title, artist: p.artist })),
      rooms,
      byHour: byHour.map(Math.round),
      byWeekday: byWeekday.map(Math.round),
      byDay,
      services,
      allRooms: [...new Set(this.all().flatMap((p) => p.rooms || []))].sort(),
    };
  }

  // ---------- My Flow ----------
  trackList(plays, n = 50) {
    // One entry per track, most recent copy (it has the freshest URI).
    const m = new Map();
    for (const p of plays) if (p.uri) m.set(keyOf(p), p);
    return [...m.values()].slice(-n);
  }

  ranked(plays, minPlays = 1) {
    const m = new Map();
    for (const p of plays) {
      if (!p.uri) continue;
      const k = keyOf(p);
      const v = m.get(k) || { entry: p, plays: 0, last: 0 };
      v.plays++; v.entry = p; v.last = Math.max(v.last, p.t);
      m.set(k, v);
    }
    return [...m.values()].filter((v) => v.plays >= minPlays).sort((a, b) => b.plays - a.plays || b.last - a.last);
  }

  flows() {
    const now = this.now();
    const all = this.all();
    const lists = [];
    const add = (id, title, subtitle, entries, extra = {}) => {
      if (entries.length >= 3) lists.push({ id, title, subtitle, items: entries.slice(0, 60), art: [...new Set(entries.map((e) => e.art).filter(Boolean))].slice(0, 4), ...extra });
    };
    const last30 = all.filter((p) => p.t >= now - 30 * DAY);
    add('on-repeat', 'On Repeat', 'What you keep coming back to this month', this.ranked(last30, 2).map((v) => v.entry));
    const part = partOfDay(new Date(now).getHours());
    const partPlays = all.filter((p) => partOfDay(new Date(p.t).getHours()) === part && p.t >= now - 90 * DAY);
    add('part-of-day', `Your ${part} Mix`, `What you usually play in the ${part.toLowerCase()}`, shuffleDay(this.ranked(partPlays).map((v) => v.entry), now));
    const recentKeys = this.recentKeys(30 * DAY);
    const older = all.filter((p) => p.t < now - 45 * DAY);
    add('rediscover', 'Rediscover', 'Old favourites you haven\'t played lately', this.ranked(older, 2).map((v) => v.entry).filter((e) => !recentKeys.has(keyOf(e))));
    // Top artists mix: the best tracks of your five most played artists.
    const artistCount = new Map();
    for (const p of last30.length ? last30 : all) artistCount.set(p.artist, (artistCount.get(p.artist) || 0) + 1);
    const topArtists = [...artistCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([a]) => a);
    const tam = topArtists.flatMap((a) => this.ranked(all.filter((p) => p.artist === a)).slice(0, 8).map((v) => v.entry));
    add('top-artists', 'Top Artists Mix', topArtists.slice(0, 3).join(', '), interleave(tam, (e) => e.artist));
    // Per-room favourites.
    const rooms = [...new Set(all.flatMap((p) => p.rooms || []))];
    for (const r of rooms) {
      const rp = all.filter((p) => (p.rooms || []).includes(r) && p.t >= now - 90 * DAY);
      add(`room:${r}`, `${r} Favourites`, `Most played in the ${r}`, this.ranked(rp).map((v) => v.entry), { room: r });
    }
    add('recent', 'Recently Played', 'Your latest tracks', this.trackList(all, 60).reverse());
    return lists;
  }

  insights() {
    const now = this.now();
    const week = this.since(7 * DAY);
    const prevWeek = this.all().filter((p) => p.t >= now - 14 * DAY && p.t < now - 7 * DAY);
    const mins = (a) => a.reduce((s, p) => s + (p.played || 0), 0) / 60;
    const out = [];
    const w = mins(week);
    const pw = mins(prevWeek);
    if (w > 0) {
      const h = w >= 60 ? `${(w / 60).toFixed(1)} hours` : `${Math.round(w)} minutes`;
      const change = pw > 0 ? Math.round(((w - pw) / pw) * 100) : null;
      out.push({ icon: 'clock', text: `${h} of music this week${change !== null ? ` (${change >= 0 ? 'up' : 'down'} ${Math.abs(change)}% on last week)` : ''}` });
    }
    const s = this.stats({ range: '30d' });
    if (s.topArtists[0]) out.push({ icon: 'artist', text: `Top artist this month: ${s.topArtists[0].name} (${s.topArtists[0].plays} plays)` });
    if (s.rooms[0]) out.push({ icon: 'room', text: `${s.rooms[0].room} is your busiest room: ${Math.round(s.rooms[0].minutes / 60 * 10) / 10} hours this month` });
    const peak = s.byHour.indexOf(Math.max(...s.byHour));
    if (s.totals.plays && peak >= 0) out.push({ icon: 'time', text: `You listen most around ${String(peak).padStart(2, '0')}:00` });
    const before = new Set(this.all().filter((p) => p.t < now - 30 * DAY).map((p) => p.artist.toLowerCase()));
    const newArtists = new Set(this.since(30 * DAY).map((p) => p.artist.toLowerCase()).filter((a) => !before.has(a)));
    if (before.size && newArtists.size) out.push({ icon: 'new', text: `${newArtists.size} artist${newArtists.size === 1 ? '' : 's'} new to you this month` });
    return out;
  }
}

// A daily-stable shuffle so the time-of-day mix changes day to day but not on every refresh.
function shuffleDay(arr, now) {
  let seed = Math.floor(now / DAY) * 9301 + 49297;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function interleave(arr, groupOf) {
  const groups = new Map();
  for (const x of arr) { const g = groupOf(x); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
  const lists = [...groups.values()];
  const out = [];
  for (let i = 0; lists.some((l) => l[i]); i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

export { keyOf };
