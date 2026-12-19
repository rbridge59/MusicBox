// Writes ~60 days of pretend listening to <dataDir>/history.jsonl for demos and tests.
//   node test/seed-history.js /tmp/data
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'data';
const DAY = 86400e3;
const now = Date.now();
const rooms = [['Kitchen'], ['Kitchen', 'Frontroom2'], ['Bedroom'], ['Projector'], ['Conservatory'], ['Front1', 'Frontroom2']];
const lib = [
  ['Fleetwood Mac', 'Rumours', ['Dreams', 'Go Your Own Way', 'The Chain', 'Songbird', 'Never Going Back Again']],
  ['Tame Impala', 'Currents', ['Let It Happen', 'The Less I Know the Better', 'Eventually', 'New Person, Same Old Mistakes']],
  ['Amy Winehouse', 'Back to Black', ['Rehab', 'Back to Black', 'Tears Dry on Their Own', 'Love Is a Losing Game']],
  ['Daft Punk', 'Random Access Memories', ['Get Lucky', 'Instant Crush', 'Lose Yourself to Dance', 'Fragments of Time']],
  ['Kate Bush', 'Hounds of Love', ['Running Up That Hill', 'Cloudbusting', 'Hounds of Love']],
  ['Khruangbin', 'Con Todo El Mundo', ['Maria También', 'Friday Morning', 'Evan Finds the Third Room']],
  ['Radiohead', 'In Rainbows', ['Weird Fishes/Arpeggi', 'Reckoner', 'Nude', 'House of Cards']],
  ['Lorde', 'Melodrama', ['Green Light', 'Supercut', 'Liability']],
];
let id = 7000;
const tracks = lib.flatMap(([artist, album, ts], ai) => ts.map((title) => ({
  artist, album, title, duration: 180 + ((id * 37) % 120),
  ...(ai % 3 === 2
    ? { uri: `http://127.0.0.30:8096/Audio/alb${ai}-t${id}/stream.flac?static=true&api_key=test-key`, service: 'Jellyfin', art: `http://127.0.0.30:8096/Items/alb${ai}/Images/Primary` }
    : { uri: `x-sonos-http:song%3a${id++}.mp4?sid=204&flags=8224&sn=3`, service: 'Apple Music', art: `http://127.0.0.11:1400/getaa?u=${encodeURIComponent(album)}` }),
})));
let seed = 42;
const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
const out = [];
for (let d = 60; d >= 0; d--) {
  const sessions = 1 + Math.floor(rnd() * 3);
  for (let s = 0; s < sessions; s++) {
    const hour = [8, 13, 18, 19, 20, 21, 22][Math.floor(rnd() * 7)];
    let t = now - d * DAY - (now % DAY) + hour * 3600e3 + Math.floor(rnd() * 3600e3);
    if (t > now) continue;
    const r = rooms[Math.floor(rnd() * rooms.length)];
    // Recent weeks lean on Tame Impala/Khruangbin; older weeks on Fleetwood Mac.
    const pool = d < 25 ? tracks.filter((x, i) => i % 2 || /Tame|Khruangbin|Lorde/.test(x.artist)) : tracks.filter((x) => !/Lorde/.test(x.artist));
    for (let k = 0; k < 4 + Math.floor(rnd() * 6); k++) {
      const tr = pool[Math.floor(Math.pow(rnd(), 1.6) * pool.length)];
      const played = rnd() < 0.85 ? tr.duration : 30 + Math.floor(rnd() * 60);
      out.push({ t, ...tr, rooms: r, played });
      t += played * 1000;
    }
  }
}
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'history.jsonl'), out.map((x) => JSON.stringify(x)).join('\n') + '\n');
console.log(`wrote ${out.length} plays to ${path.join(dir, 'history.jsonl')}`);
