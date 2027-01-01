// MusicBox web app: Sonos control for Echo Show 15, iPad and iPhone.

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`; };
const artUrl = (u, size) => (!u ? '' : u.startsWith('data:') || u.startsWith('/') ? u : `/api/art?u=${encodeURIComponent(size ? u : u)}`);

const ICON = {
  play: '<path d="M8 5v14l11-7z"/>',
  pause: '<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>',
  next: '<path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/>',
  prev: '<path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/>',
  shuffle: '<path d="M10.59 9.17 5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/>',
  repeat: '<path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/>',
  repeatOne: '<path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4zm-4-2V9h-1l-2 1v1h1.5v4H13z"/>',
  vol: '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>',
  mute: '<path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/>',
  speaker: '<path d="M17 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-5 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm0 16a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/>',
  back: '<path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>',
  add: '<path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>',
  close: '<path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>',
  check: '<path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>',
  next2: '<path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z"/>',
  input: '<path d="M21 3H3a2 2 0 0 0-2 2v3h2V5h18v14h-7v2h7a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zM1 18v3h3a3 3 0 0 0-3-3zm0-4v2a5 5 0 0 1 5 5h2a7 7 0 0 0-7-7zm0-4v2a9 9 0 0 1 9 9h2c0-6.08-4.93-11-11-11z"/>',
  search: '<path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>',
  flow: '<path d="M12 3a9 9 0 1 0 9 9h-2a7 7 0 1 1-7-7V3zm1 0v2.07A7 7 0 0 1 18.93 11H21a9 9 0 0 0-8-8zm-1 5a4 4 0 1 0 4 4h-2a2 2 0 1 1-2-2V8z"/>',
  tune: '<path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"/>',
  pin: '<path d="M16 9V4h1V2H7v2h1v5l-2 2v2h5.2v7h1.6v-7H18v-2l-2-2z"/>',
  endless: '<path d="M18.6 6.62c-1.44 0-2.8.56-3.77 1.53L12 10.66 10.48 12h.01L7.8 14.39c-.64.64-1.49.99-2.4.99a3.38 3.38 0 0 1 0-6.76c.91 0 1.76.35 2.44 1.03l1.13 1 1.51-1.34L9.22 8.2A5.37 5.37 0 0 0 5.4 6.62C2.42 6.62 0 9.04 0 12s2.42 5.38 5.4 5.38c1.44 0 2.8-.56 3.77-1.53l2.83-2.5.01.01L13.52 12h-.01l2.69-2.39c.64-.64 1.49-.99 2.4-.99a3.38 3.38 0 0 1 0 6.76c-.9 0-1.76-.35-2.44-1.03l-1.14-1.01-1.51 1.34 1.27 1.12a5.39 5.39 0 0 0 3.82 1.57c2.98 0 5.4-2.41 5.4-5.38s-2.42-5.37-5.4-5.37z"/>',
  coll: '<path d="M4 6H2v14a2 2 0 0 0 2 2h14v-2H4V6zm16-4H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-1 9h-4v4h-2v-4H9V9h4V5h2v4h4v2z"/>',
  info: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/>',
  full: '<path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/>',
  edit: '<path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>',
  star: '<path d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/>',
  spotify: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 14.4a.6.6 0 0 1-.9.2c-2.4-1.5-5.4-1.8-8.9-1a.6.6 0 1 1-.3-1.2c3.9-.9 7.2-.5 9.9 1.1.3.2.4.6.2.9zm1.2-2.7a.8.8 0 0 1-1.1.3c-2.7-1.7-6.9-2.2-10.1-1.2a.8.8 0 1 1-.5-1.5c3.7-1.1 8.3-.6 11.4 1.3.4.2.5.7.3 1.1zm.1-2.8C14.7 9 9.4 8.8 6.3 9.7a.9.9 0 1 1-.5-1.8c3.5-1.1 9.4-.9 13.1 1.4a.9.9 0 0 1-1 1.6z"/>',
  apple: '<path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/>',
  jelly: '<path d="M12 2C9.3 2 1.6 15.6 2.9 18.2 4.2 20.8 19.8 20.8 21.1 18.2 22.4 15.6 14.7 2 12 2zm5.8 14.8c-.9 1.6-10.7 1.6-11.6 0-.9-1.6 3.9-10.2 5.8-10.2s6.7 8.6 5.8 10.2zM12 9.4c-1.1 0-3.2 3.9-2.7 4.7.4.8 5 .8 5.4 0 .5-.8-1.6-4.7-2.7-4.7z"/>',
};
const ic = (name, cls = '') => `<svg viewBox="0 0 24 24" class="ic ${cls}">${ICON[name]}</svg>`;
const PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b2f3a"/><stop offset="1" stop-color="#14161c"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><path d="M50 22v32.6A10 10 0 1 0 56 64V36h12V22H50z" fill="#4a5060"/></svg>');
const img = (u, cls = '') => `<img class="${cls}" src="${u ? artUrl(u) : PLACEHOLDER}" loading="lazy" onerror="this.onerror=null;this.src='${PLACEHOLDER}'" alt="">`;

// ---------------- state ----------------
const S = {
  groups: [], players: [], jellyfin: false, error: '',
  active: localStorage.getItem('mb.group') || '',
  view: 'browse', // browse | rooms | queue | now (narrow only)
  source: localStorage.getItem('mb.source') || 'foryou', // foryou | favourites | apple | jellyfin | collections
  statsRange: '30d', statsRoom: '', editQuick: false,
  jfTab: 'albums', jfSort: localStorage.getItem('mb.jfsort') || 'released', collSort: localStorage.getItem('mb.collsort') || 'released', editColl: false,
  stack: [], // browse detail pages [{source, type, id, title}]
  search: { foryou: '', favourites: '', apple: '', spotify: '', jellyfin: '', collections: '' },
  cache: new Map(),
  queue: null,
  dragging: new Set(),
  posAt: 0,
};

const wide = () => window.matchMedia('(min-width: 900px)').matches;

async function api(path, body) {
  const opts = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

let toastTimer;
function toast(msg, isErr = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = isErr ? 'err' : '';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isErr ? 5000 : 2200);
}
const guard = (p) => p.catch((e) => toast(e.message, true));

function activeGroup() {
  let g = S.groups.find((x) => x.id === S.active) || S.groups.find((x) => x.members.includes(S.active));
  if (!g) g = S.groups.find((x) => x.now && x.now.state === 'PLAYING') || S.groups[0];
  if (g && g.id !== S.active) { S.active = g.id; localStorage.setItem('mb.group', g.id); }
  return g;
}
const player = (u) => S.players.find((p) => p.uuid === u);

// ---------------- live updates ----------------
function connect() {
  const es = new EventSource('/api/events');
  es.addEventListener('state', (e) => {
    const d = JSON.parse(e.data);
    S.groups = [...d.groups, ...(d.cast || []).filter((c) => c.online), ...(d.echo || []).filter((c) => c.online)]; S.players = d.players; S.jellyfin = d.jellyfin; S.error = d.error;
    $('#title').textContent = d.title || 'MusicBox';
    S.posAt = Date.now();
    renderNow();
    renderMini();
    if (S.view === 'rooms') renderRooms();
    if (S.view === 'queue') markQueue();
    renderImmersive();
  });
  es.addEventListener('queue', (e) => {
    const { group } = JSON.parse(e.data);
    if (S.view === 'queue' && activeGroup()?.id === group) loadQueue();
  });
  es.onerror = () => { /* EventSource reconnects by itself */ };
}

// ---------------- now playing ----------------
function nowInfo(g) {
  const n = g?.now || {};
  const idle = !n.title && !n.artist;
  return {
    title: idle ? 'Nothing playing' : n.title,
    sub: idle ? 'Pick some music to start' : [n.artist, n.album].filter(Boolean).join(' — '),
    art: n.art || '', playing: n.state === 'PLAYING' || n.state === 'TRANSITIONING',
  };
}

function position(n) {
  if (!n) return 0;
  let p = n.position || 0;
  if (n.state === 'PLAYING') p += (Date.now() - S.posAt) / 1000;
  return n.duration ? Math.min(p, n.duration) : p;
}

let lastArt = '';
function renderNow() {
  const g = activeGroup();
  const el = $('#pane-now');
  if (!g) {
    el.innerHTML = `<div class="empty">${S.error ? esc(S.error) : 'Looking for Sonos speakers…'}<button class="btn" onclick="openSettings()">Settings</button></div>`;
    return;
  }
  const n = g.now || {};
  const i = nowInfo(g);
  if (i.art !== lastArt) {
    lastArt = i.art;
    $('#bg').style.backgroundImage = i.art ? `url("${artUrl(i.art)}")` : '';
  }
  const pct = n.duration ? (position(n) / n.duration) * 100 : 0;
  const busy = S.dragging.has('gvol');
  if (el.dataset.group === g.id && el.firstElementChild) {
    // Patch in place so sliders don't jump while touched.
    $('.np-art img', el).src = i.art ? artUrl(i.art) : PLACEHOLDER;
    $('.np-title', el).textContent = i.title;
    $('.np-sub', el).textContent = i.sub;
    $('.np-service', el).textContent = [n.service, n.source === 'linein' ? 'Line-in' : '', n.source === 'tv' ? 'TV' : ''].filter(Boolean).join(' · ');
    $('.np-room-name', el).textContent = g.name;
    $('[data-act=endless]', el).classList.toggle('on', !!g.endless);
    $('[data-act=toggle]', el).innerHTML = ic(i.playing ? 'pause' : 'play');
    $('[data-act=shuffle]', el).classList.toggle('on', !!n.shuffle);
    const rp = $('[data-act=repeat]', el);
    rp.classList.toggle('on', n.repeat && n.repeat !== 'off');
    rp.innerHTML = ic(n.repeat === 'one' ? 'repeatOne' : 'repeat');
    const prog = $('.np-progress', el);
    prog.hidden = !n.duration;
    if (!S.dragging.has('seek')) {
      const s = $('input.seek', el);
      s.max = n.duration || 1; s.value = position(n); s.style.setProperty('--pct', `${pct}%`);
      $('.t-pos', el).textContent = fmt(position(n)); $('.t-dur', el).textContent = fmt(n.duration);
    }
    if (!busy) { const v = $('input.gvol', el); v.value = g.volume; v.style.setProperty('--pct', `${g.volume}%`); }
    return;
  }
  el.dataset.group = g.id;
  el.classList.toggle('is-echo', !!g.echo);
  el.innerHTML = `
    <div class="np">
      <div class="np-art" data-act="immersive">${img(i.art)}</div>
      <div class="np-meta">
        <div class="np-title">${esc(i.title)}</div>
        <div class="np-sub">${esc(i.sub)}</div>
        <div class="np-service"></div>
      </div>
      <div class="np-progress" ${n.duration ? '' : 'hidden'}>
        <span class="t-pos">${fmt(position(n))}</span>
        <input type="range" class="seek" min="0" max="${n.duration || 1}" step="1" value="${position(n)}" style="--pct:${pct}%">
        <span class="t-dur">${fmt(n.duration)}</span>
      </div>
      <div class="np-ctl">
        <button class="ctl small ${n.shuffle ? 'on' : ''}" data-act="shuffle" aria-label="Shuffle">${ic('shuffle')}</button>
        <button class="ctl" data-act="previous" aria-label="Previous">${ic('prev')}</button>
        <button class="ctl big" data-act="toggle" aria-label="Play or pause">${ic(i.playing ? 'pause' : 'play')}</button>
        <button class="ctl" data-act="next" aria-label="Next">${ic('next')}</button>
        <button class="ctl small ${n.repeat && n.repeat !== 'off' ? 'on' : ''}" data-act="repeat" aria-label="Repeat">${ic(n.repeat === 'one' ? 'repeatOne' : 'repeat')}</button>
      </div>
      <div class="np-vol">
        ${ic('vol', 'muted')}
        <input type="range" class="gvol" min="0" max="100" value="${g.volume}" style="--pct:${g.volume}%">
      </div>
      <div class="np-extra">
        <button class="np-room" data-act="rooms">${ic('speaker')}<span class="np-room-name">${esc(g.name)}</span></button>
        <button class="np-pill wide ${g.endless ? 'on' : ''}" data-act="endless" aria-label="Endless Mix">${ic('endless')}<span>Endless</span></button>
        <button class="np-pill" data-act="info" aria-label="About this music">${ic('info')}</button>
        <button class="np-pill" data-act="immersive" aria-label="Immersive View">${ic('full')}</button>
      </div>
    </div>`;
  renderNow(); // fill the patched-only parts
}

function bindNow() {
  const el = $('#pane-now');
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const g = activeGroup();
    const n = g?.now || {};
    const act = b.dataset.act;
    if (act === 'rooms') return setView('rooms');
    if (act === 'immersive') return openImmersive();
    if (act === 'info') return openNowInfo();
    if (act === 'endless') {
      const on = !g.endless;
      g.endless = on; b.classList.toggle('on', on);
      return guard(api('/api/endless', { group: g.id, on }).then(() => toast(on ? 'Endless Mix on: similar music is added before the queue runs out' : 'Endless Mix off')));
    }
    if (act === 'shuffle') return guard(api('/api/transport', { group: g.id, action: 'shuffle', value: !n.shuffle }));
    if (act === 'repeat') {
      const next = { off: 'all', all: 'one', one: 'off' }[n.repeat || 'off'];
      return guard(api('/api/transport', { group: g.id, action: 'repeat', value: next }));
    }
    if (act === 'toggle' && g.now) g.now.state = n.state === 'PLAYING' ? 'PAUSED_PLAYBACK' : 'PLAYING';
    if (act === 'toggle') renderNow();
    guard(api('/api/transport', { group: g.id, action: act }));
  });
  slider(el, 'input.seek', 'seek', (v) => guard(api('/api/transport', { group: activeGroup().id, action: 'seek', value: Number(v) })), (v, s) => {
    $('.t-pos', el).textContent = fmt(v);
    s.style.setProperty('--pct', `${(v / s.max) * 100}%`);
  }, true);
  slider(el, 'input.gvol', 'gvol', (v) => guard(api('/api/volume', { group: activeGroup().id, volume: Number(v) })));
}

// Range input helper: live updates while dragging (throttled), final value on release.
function slider(root, sel, key, send, onMove, onlyOnRelease = false) {
  let t = 0;
  root.addEventListener('input', (e) => {
    const s = e.target.closest(sel);
    if (!s) return;
    S.dragging.add(key);
    s.style.setProperty('--pct', `${(s.value / (s.max || 100)) * 100}%`);
    onMove?.(Number(s.value), s);
    if (!onlyOnRelease && Date.now() - t > 200) { t = Date.now(); send(s.value, s); }
  });
  root.addEventListener('change', (e) => {
    const s = e.target.closest(sel);
    if (!s) return;
    send(s.value, s);
    setTimeout(() => S.dragging.delete(key), 1200);
  });
}

setInterval(() => {
  const g = activeGroup();
  if (!g?.now || g.now.state !== 'PLAYING' || S.dragging.has('seek')) return;
  const el = $('#pane-now');
  const s = $('input.seek', el);
  if (!s) return;
  const p = position(g.now);
  s.value = p;
  s.style.setProperty('--pct', `${g.now.duration ? (p / g.now.duration) * 100 : 0}%`);
  $('.t-pos', el).textContent = fmt(p);
  const mp = $('#mini .mini-prog');
  if (mp) mp.style.width = `${g.now.duration ? (p / g.now.duration) * 100 : 0}%`;
}, 1000);

function renderMini() {
  const g = activeGroup();
  const el = $('#mini');
  if (!g || wide() || S.view === 'now') { el.hidden = true; return; }
  const i = nowInfo(g);
  const n = g.now || {};
  el.hidden = false;
  el.innerHTML = `<div class="mini-prog" style="width:${n.duration ? (position(n) / n.duration) * 100 : 0}%"></div>
    <div class="mini-row" data-act="open">${img(i.art)}<div class="mini-text"><div class="t1">${esc(i.title)}</div><div class="t2">${esc(g.name)}</div></div>
    <button class="ctl" data-act="toggle">${ic(i.playing ? 'pause' : 'play')}</button><button class="ctl" data-act="next">${ic('next')}</button></div>`;
}

// ---------------- views ----------------
function setView(v) {
  if (v === 'now' && wide()) v = 'browse';
  S.view = v;
  document.body.dataset.view = v;
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  if (v === 'browse') renderBrowse();
  if (v === 'rooms') renderRooms();
  if (v === 'queue') loadQueue();
  if (v === 'stats') renderStats();
  renderMini();
}

// ---- rooms ----
// Google and Alexa speakers play on their own, so they get a card with a volume slider and no grouping.
function soloSpeakers(list, title, note, g) {
  if (!list.length) return '';
  return `<div class="section-head">${title}<span class="muted small">${note}</span></div>
    <div class="groups">${list.map((x) => {
      const i = nowInfo(x);
      return `<div class="group cast-dev ${x.id === g.id ? 'on' : ''}">
        <button class="g-main" data-group="${x.id}">
          ${img(i.art, 'thumb')}
          <div class="g-text"><div class="t1">${esc(x.name)}</div><div class="t2">${i.playing ? '▶ ' : ''}${esc(x.now && x.now.title ? [x.now.title, x.now.artist].filter(Boolean).join(' · ') : x.model || 'Idle')}</div></div>
        </button>
        <div class="room-vol">
          <button class="tiny-btn" data-mute="${x.id}" aria-label="Mute">${ic(x.mute ? 'mute' : 'vol')}</button>
          <input type="range" class="rvol" data-uuid="${x.id}" min="0" max="100" value="${x.volume}" style="--pct:${x.volume}%">
          <span class="vol-n">${x.volume}</span>
          ${x.now && x.now.title ? `<button class="tiny-btn" data-gtoggle="${x.id}">${ic(i.playing ? 'pause' : 'play')}</button>` : ''}
        </div>
      </div>`;
    }).join('')}</div>`;
}

function renderRooms() {
  if (S.dragging.size && [...S.dragging].some((k) => k.startsWith('vol:'))) return;
  const g = activeGroup();
  const view = $('#view');
  if (!g) { view.innerHTML = `<div class="hint">${esc(S.error || 'No speakers found yet.')}</div>`; return; }
  const inputs = S.players.filter((p) => p.lineIn || p.tv);
  view.innerHTML = `
    <div class="section-head">Now controlling</div>
    <div class="groups">${S.groups.filter((x) => !x.cast && !x.echo).map((x) => {
      const i = nowInfo(x);
      return `<button class="group ${x.id === g.id ? 'on' : ''}" data-group="${x.id}">
        ${img(i.art, 'thumb')}
        <div class="g-text"><div class="t1">${esc(x.name)}</div><div class="t2">${i.playing ? '▶ ' : ''}${esc(x.now && (x.now.title || x.now.artist) ? [x.now.title, x.now.artist].filter(Boolean).join(' · ') : 'Idle')}</div></div>
        <span class="g-play" data-gtoggle="${x.id}">${ic(i.playing ? 'pause' : 'play')}</span>
      </button>`;
    }).join('')}</div>
    ${soloSpeakers(S.groups.filter((x) => x.cast), 'Google speakers', 'your Jellyfin music only', g)}
    ${soloSpeakers(S.groups.filter((x) => x.echo), 'Alexa speakers', 'Jellyfin, Apple Music and Spotify', g)}
    ${g.cast ? `<div class="hint small">${esc(g.name)} is a Google device. It plays on its own and can't join Sonos rooms. Pick an album or playlist from Jellyfin to play it here.</div>` : g.echo ? `<div class="hint small">${esc(g.name)} is an Alexa speaker. It plays on its own and can't join Sonos rooms. Jellyfin plays exactly what you pick. Apple Music and Spotify are asked for by name, using the account linked in your Alexa app.</div>` : `
    <div class="section-head">Rooms playing with ${esc(player(g.coordinator)?.name || '')}<span class="muted small">tap to add or remove</span></div>
    <div class="rooms">${S.players.map((p) => {
      const inG = g.members.includes(p.uuid);
      return `<div class="room ${inG ? 'on' : ''} ${p.online ? '' : 'off'}">
        <button class="room-top" data-room="${p.uuid}" ${p.online ? '' : 'disabled'}>
          <span class="tick">${inG ? ic('check') : ''}</span>
          <span class="r-text"><span class="t1">${esc(p.name)}</span><span class="t2">${esc(p.model || '')}${p.online ? '' : ' · offline'}${!inG && p.group !== p.uuid ? ` · with ${esc(player(p.group)?.name || '')}` : ''}</span></span>
        </button>
        <div class="room-vol">
          <button class="tiny-btn" data-mute="${p.uuid}" aria-label="Mute">${ic(p.mute ? 'mute' : 'vol')}</button>
          <input type="range" class="rvol" data-uuid="${p.uuid}" min="0" max="100" value="${p.volume}" style="--pct:${p.volume}%">
          <span class="vol-n">${p.volume}</span>
          ${p.online ? `<button class="tiny-btn" data-tone="${p.uuid}" aria-label="Sound settings">${ic('tune')}</button>` : ''}
        </div>
      </div>`;
    }).join('')}</div>
    <div class="row-btns">
      <button class="btn ghost" data-all="1">All rooms</button>
      <button class="btn ghost" data-solo="1">Just ${esc(player(g.coordinator)?.name || '')}</button>
    </div>`}
    ${inputs.length ? `<div class="section-head">Inputs</div><div class="inputs">${inputs.map((p) => `
      <button class="chip" data-linein="${p.uuid}">${ic('input')} ${esc(p.name)} ${p.tv ? 'TV' : 'line-in'}</button>`).join('')}</div>` : ''}
  `;
}

function bindRooms() {
  const view = $('#view');
  view.addEventListener('click', (e) => {
    if (S.view !== 'rooms') return;
    const g = activeGroup();
    const gt = e.target.closest('[data-gtoggle]');
    if (gt) { e.stopPropagation(); return guard(api('/api/transport', { group: gt.dataset.gtoggle, action: 'toggle' })); }
    const gb = e.target.closest('[data-group]');
    if (gb) { S.active = gb.dataset.group; localStorage.setItem('mb.group', S.active); delete $('#pane-now').dataset.group; renderNow(); renderRooms(); renderMini(); return; }
    const rb = e.target.closest('[data-room]');
    if (rb) {
      const u = rb.dataset.room;
      if (u === g.coordinator) {
        // Hand the group to another room, or stop it if it's on its own.
        if (g.members.length === 1) return toast(`${player(u).name} is the only room. Pick another room to add.`);
        return guard(api('/api/ungroup', { uuid: u }).then(() => toast(`${player(u).name} removed`)));
      }
      const members = g.members.includes(u) ? g.members.filter((x) => x !== u) : [...g.members, u];
      rb.parentElement.classList.toggle('on');
      return guard(api('/api/group', { coordinator: g.coordinator, members }));
    }
    const tb = e.target.closest('[data-tone]');
    if (tb) return openTone(tb.dataset.tone);
    const mb = e.target.closest('[data-mute]');
    if (mb) { const p = player(mb.dataset.mute) || S.groups.find((x) => x.id === mb.dataset.mute); return guard(api('/api/mute', { uuid: mb.dataset.mute, mute: !p.mute })); }
    if (e.target.closest('[data-all]')) return guard(api('/api/group', { coordinator: g.coordinator, members: S.players.filter((p) => p.online).map((p) => p.uuid) }));
    if (e.target.closest('[data-solo]')) return guard(api('/api/group', { coordinator: g.coordinator, members: [] }));
    const li = e.target.closest('[data-linein]');
    if (li) return guard(api('/api/linein', { group: g.id, source: li.dataset.linein }).then(() => toast('Playing input')));
  });
  view.addEventListener('input', (e) => {
    const s = e.target.closest('input.rvol');
    if (!s) return;
    S.dragging.add(`vol:${s.dataset.uuid}`);
    s.style.setProperty('--pct', `${s.value}%`);
    s.nextElementSibling.textContent = s.value;
    clearTimeout(s._t);
    s._t = setTimeout(() => guard(api('/api/volume', { uuid: s.dataset.uuid, volume: Number(s.value) })), 120);
  });
  view.addEventListener('change', (e) => {
    const s = e.target.closest('input.rvol');
    if (!s) return;
    guard(api('/api/volume', { uuid: s.dataset.uuid, volume: Number(s.value) }));
    setTimeout(() => S.dragging.delete(`vol:${s.dataset.uuid}`), 1000);
  });
}

// ---- Sound settings (tone) for one room ----
async function openTone(uuid) {
  let t;
  try { t = await api(`/api/tone?uuid=${encodeURIComponent(uuid)}`); } catch (e) { return toast(e.message, true); }
  const slider = (k, label) => `<label class="tone-row"><span>${label}</span>
      <input type="range" class="rvol" data-tk="${k}" min="-10" max="10" step="1" value="${t[k]}" style="--pct:${(t[k] + 10) * 5}%">
      <span class="vol-n" data-tn="${k}">${t[k] > 0 ? '+' : ''}${t[k]}</span></label>`;
  const check = (k, label, help) => `<label class="check"><input type="checkbox" data-tc="${k}" ${t[k] ? 'checked' : ''}> ${label}</label>${help ? `<p class="small muted">${help}</p>` : ''}`;
  openSheet(`<div class="settings tone" id="tone">
    <div class="menu-title">${esc(t.name)} sound<button type="button" class="icon-btn" data-close="1">${ic('close')}</button></div>
    ${slider('bass', 'Bass')}
    ${slider('treble', 'Treble')}
    ${check('loudness', 'Loudness', 'Boosts bass and treble at low volume.')}
    ${t.tv && 'nightMode' in t ? check('nightMode', 'Night sound', 'Quieter loud bits, clearer quiet bits, for late-night TV.') : ''}
    ${t.tv && 'speech' in t ? check('speech', 'Speech enhancement', 'Makes dialogue easier to hear.') : ''}
    <div class="row-btns">
      <button type="button" class="btn ghost" id="tone-reset">Reset to flat</button>
      <button type="button" class="btn ghost" id="tone-all">Use bass and treble in every room</button>
    </div>
    <p class="small muted">Sonos S1 speakers have bass, treble and loudness, not a multi-band equaliser.</p>
  </div>`);
  const box = $('#tone');
  const send = (patch) => guard(api('/api/tone', { uuid, ...patch }));
  box.addEventListener('input', (e) => {
    const r = e.target.closest('[data-tk]');
    if (!r) return;
    const v = Number(r.value);
    r.style.setProperty('--pct', `${(v + 10) * 5}%`);
    box.querySelector(`[data-tn="${r.dataset.tk}"]`).textContent = `${v > 0 ? '+' : ''}${v}`;
    clearTimeout(r._t);
    r._t = setTimeout(() => send({ [r.dataset.tk]: v }), 150);
  });
  box.addEventListener('change', (e) => {
    const c = e.target.closest('[data-tc]');
    if (c) send({ [c.dataset.tc]: c.checked });
  });
  $('#tone-reset').onclick = () => guard(api('/api/tone', { uuid, bass: 0, treble: 0, loudness: true }).then(() => openTone(uuid)));
  $('#tone-all').onclick = () => {
    const v = (k) => Number(box.querySelector(`[data-tk="${k}"]`).value);
    guard(api('/api/tone', { all: true, bass: v('bass'), treble: v('treble'), loudness: box.querySelector('[data-tc="loudness"]').checked })
      .then((r) => toast(`Set in ${r.rooms} rooms`)));
  };
}

// ---- queue ----
async function loadQueue() {
  const g = activeGroup();
  const view = $('#view');
  if (!g) return;
  if (!S.queue || S.queue.group !== g.id) view.innerHTML = '<div class="hint">Loading queue…</div>';
  try {
    const q = await api(`/api/queue?group=${encodeURIComponent(g.id)}`);
    S.queue = { group: g.id, ...q };
    if (S.view !== 'queue') return;
    const n = g.now || {};
    view.innerHTML = `
      <div class="section-head">Queue · ${q.total} tracks<button class="link" data-clear="1">Clear</button></div>
      ${n.source && n.source !== 'queue' && n.source !== 'none' ? '<div class="hint">The speakers are playing a radio station or input, not the queue. Tap a track to switch to it.</div>' : ''}
      <div class="list">${q.items.map((t) => `
        <div class="row" data-index="${t.index}">
          <span class="num">${t.index}</span>${img(t.art, 'thumb')}
          <div class="r-text"><div class="t1">${esc(t.title)}</div><div class="t2">${esc([t.artist, t.album].filter(Boolean).join(' · '))}</div></div>
          <span class="dur">${t.duration ? fmt(t.duration) : ''}</span>
          <button class="tiny-btn" data-remove="${t.index}" aria-label="Remove">${ic('close')}</button>
        </div>`).join('') || '<div class="hint">The queue is empty. Pick an album or playlist from Music.</div>'}</div>`;
    markQueue();
  } catch (e) {
    view.innerHTML = `<div class="hint">${esc(e.message)}</div>`;
  }
}

function markQueue() {
  const g = activeGroup();
  if (!g || !S.queue || S.queue.group !== g.id) { if (S.view === 'queue') loadQueue(); return; }
  const cur = g.now && g.now.source === 'queue' ? g.now.trackNumber : -1;
  document.querySelectorAll('#view .row[data-index]').forEach((r) => r.classList.toggle('cur', Number(r.dataset.index) === cur));
  if (g.now && g.now.queueLength && g.now.queueLength !== S.queue.total && !S.queueReload) {
    S.queueReload = setTimeout(() => { S.queueReload = null; loadQueue(); }, 800);
  }
}

function bindQueue() {
  $('#view').addEventListener('click', (e) => {
    if (S.view !== 'queue') return;
    const g = activeGroup();
    const rm = e.target.closest('[data-remove]');
    if (rm) { e.stopPropagation(); return guard(api('/api/queue/remove', { group: g.id, index: Number(rm.dataset.remove) }).then(loadQueue)); }
    if (e.target.closest('[data-clear]')) return guard(api('/api/queue/clear', { group: g.id }).then(loadQueue));
    const row = e.target.closest('[data-index]');
    if (row) guard(api('/api/transport', { group: g.id, action: 'track', value: Number(row.dataset.index) }));
  });
}

// ---- browse ----
async function cached(key, fn) {
  if (S.cache.has(key)) return S.cache.get(key);
  const v = await fn();
  S.cache.set(key, v);
  return v;
}

function browseHeader() {
  const src = S.source;
  const top = S.stack[S.stack.length - 1];
  return `
    <div class="browse-head">
      <div class="seg">
        <button data-src="foryou" class="${src === 'foryou' ? 'on' : ''}">${ic('flow')} For You</button>
        <button data-src="favourites" class="${src === 'favourites' ? 'on' : ''}">${ic('star')} Favourites</button>
        <button data-src="apple" class="${src === 'apple' ? 'on' : ''}">${ic('apple')} Apple Music</button>
        <button data-src="spotify" class="${src === 'spotify' ? 'on' : ''}">${ic('spotify')} Spotify</button>
        <button data-src="jellyfin" class="${src === 'jellyfin' ? 'on' : ''}">${ic('jelly')} Jellyfin</button>
        <button data-src="collections" class="${src === 'collections' ? 'on' : ''}">${ic('coll')} Collections</button>
      </div>
      ${top ? `<div class="crumb"><button class="icon-btn" data-back="1">${ic('back')}</button><span>${esc(top.title || '')}</span></div>`
    : src === 'foryou' ? '' : `<label class="search">${ic('search')}<input type="search" id="q" placeholder="${src === 'apple' ? 'Search Apple Music' : src === 'spotify' ? 'Search Spotify' : src === 'jellyfin' ? 'Search your Jellyfin library' : src === 'collections' ? 'Filter collections' : 'Filter favourites'}" value="${esc(S.search[src])}" autocomplete="off" enterkeyhint="search"></label>`}
      ${!top && src === 'jellyfin' && S.jellyfin && !S.search.jellyfin ? `<div class="subtabs">
        ${['albums', 'artists', 'playlists'].map((t) => `<button data-jf="${t}" class="${S.jfTab === t ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}
        ${S.jfTab === 'albums' ? `<select id="jfsort">${[['released', 'Newest release first'], ['recent', 'Recently added'], ['name', 'A–Z'], ['artist', 'Artist']].map(([v, l]) => `<option value="${v}" ${S.jfSort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}
      </div>` : ''}
    </div>
    <div class="browse-body" id="browse-body"><div class="hint">Loading…</div></div>`;
}

let browseSeq = 0;
async function renderBrowse() {
  const view = $('#view');
  view.innerHTML = browseHeader();
  const body = $('#browse-body');
  const seq = ++browseSeq;
  const put = (html) => { if (seq === browseSeq && S.view === 'browse') body.innerHTML = html; };
  try {
    const top = S.stack[S.stack.length - 1];
    if (top) return put(await renderDetail(top));
    if (S.source === 'foryou') return put(await renderForYou());
    if (S.source === 'favourites') {
      const [fav, pl] = await Promise.all([
        cached('fav', () => api('/api/favourites')),
        cached('sqpl', () => api('/api/sonos-playlists').catch(() => ({ items: [] }))),
      ]);
      const q = S.search.favourites.toLowerCase();
      const f = (x) => !q || `${x.title} ${x.subtitle}`.toLowerCase().includes(q);
      const favItems = fav.items.filter(f);
      const plItems = pl.items.filter(f);
      return put(`
        ${favItems.length ? grid(favItems) : `<div class="hint">${q ? 'No matches.' : 'No Sonos favourites yet. In the Sonos app, star albums, playlists and stations (including your Apple Music playlists) and they appear here.'}</div>`}
        ${plItems.length ? `<div class="section-head">Sonos playlists</div>${grid(plItems)}` : ''}`);
    }
    if (S.source === 'apple') {
      const q = S.search.apple.trim();
      if (!q) {
        const [top, lib] = await Promise.all([
          cached('apple-top', () => api('/api/apple/top')).catch(() => ({ items: [] })),
          cached('apple-lib', () => api('/api/applelib/status').then((st) => (st.signedIn ? api('/api/applelib/home').then((h) => ({ ...h, st })) : { st })))
            .catch((e) => ({ error: e.message })),
        ]);
        const mine = lib.playlists ? `
          ${lib.playlists.length ? `<div class="section-head">Your playlists</div>${grid(lib.playlists)}` : ''}
          ${lib.albums.length ? `<div class="section-head">Your albums · newest release first</div>${grid(S.allLibAlbums ? lib.albums : lib.albums.slice(0, 24))}
            ${!S.allLibAlbums && lib.albums.length > 24 ? `<button class="btn ghost" data-liball="1">Show all ${lib.albums.length} albums</button>` : ''}` : ''}`
          : lib.error ? `<div class="hint small">${esc(lib.error)}</div>`
          : `<div class="hint small">Search the Apple Music catalogue. To see your own playlists and albums here, <button class="link" onclick="openSettings()">sign in with Apple Music</button> in Settings.</div>`;
        return put(`${mine}
          ${top.items.length ? `<div class="section-head">Most played albums</div>${grid(top.items)}` : ''}`);
      }
      const r = await cached(`apple-s:${q}`, () => api(`/api/apple/search?q=${encodeURIComponent(q)}`));
      return put(results(r));
    }
    if (S.source === 'spotify') {
      const st = await cached('sp-status', () => api('/api/spotify/status'));
      if (!st.signedIn) {
        return put(`<div class="hint">${st.configured ? 'Sign in with Spotify to search it and see your playlists and albums.' : 'Connect Spotify in Settings: add your Spotify app\'s Client ID, then sign in.'}</div><button class="btn" onclick="openSettings()">Open Settings</button>`);
      }
      const q = S.search.spotify.trim();
      if (q) return put(results(await cached(`sp-s:${q}`, () => api(`/api/spotify/search?q=${encodeURIComponent(q)}`))));
      const h = await cached('sp-home', () => api('/api/spotify/home'));
      return put(`${h.warning ? `<div class="hint small">${esc(h.warning)}</div>` : ''}
        ${h.playlists.length ? `<div class="section-head">Your playlists</div>${grid(h.playlists)}` : ''}
        ${h.albums.length ? `<div class="section-head">Your albums · newest release first</div>${grid(S.allSpAlbums ? h.albums : h.albums.slice(0, 24))}
          ${!S.allSpAlbums && h.albums.length > 24 ? `<button class="btn ghost" data-spall="1">Show all ${h.albums.length} albums</button>` : ''}` : ''}
        ${!h.playlists.length && !h.albums.length ? '<div class="hint">No playlists or saved albums yet. Search Spotify above.</div>' : ''}`);
    }
    if (S.source === 'collections') {
      const r = await api('/api/collections');
      const q = S.search.collections.toLowerCase();
      const items = r.items.filter((c) => !q || c.title.toLowerCase().includes(q));
      return put(`<div class="row-btns"><button class="btn ghost" data-newcoll="1">${ic('add')} New collection</button></div>
        ${items.length ? `<div class="grid">${items.map((c) => `
          <button class="card" data-item="${esc(JSON.stringify({ source: 'collections', type: 'collection', id: c.id, title: c.title }))}">
            <div class="card-art mosaic n${Math.min(4, c.art.length)}">${c.art.length ? c.art.map((a) => img(a)).join('') : img('')}</div>
            <div class="t1">${esc(c.title)}</div><div class="t2">${c.count} album${c.count === 1 ? '' : 's'}</div>
          </button>`).join('')}</div>`
    : `<div class="hint">${q ? 'No matches.' : 'No collections yet. Open any album from Apple Music or Jellyfin and tap <b>Collection</b> to add it, or create one here.'}</div>`}`);
    }
    if (S.source === 'jellyfin') {
      if (!S.jellyfin) return put('<div class="hint">Jellyfin isn\'t set up yet.</div><button class="btn" onclick="openSettings()">Add Jellyfin server</button>');
      const q = S.search.jellyfin.trim();
      if (q) return put(results(await cached(`jf-s:${q}`, () => api(`/api/jellyfin/search?q=${encodeURIComponent(q)}`))));
      if (S.jfTab === 'albums') return put(grid((await cached(`jf-albums:${S.jfSort}`, () => api(`/api/jellyfin/albums?sort=${S.jfSort}`))).items));
      if (S.jfTab === 'artists') return put(grid((await cached('jf-artists', () => api('/api/jellyfin/artists'))).items, true));
      if (S.jfTab === 'playlists') {
        const r = await cached('jf-pl', () => api('/api/jellyfin/playlists'));
        return put(r.items.length ? grid(r.items) : '<div class="hint">No playlists in Jellyfin.</div>');
      }
    }
  } catch (e) {
    put(`<div class="hint">${esc(e.message)}</div>`);
  }
}

const enc = (x) => esc(JSON.stringify({ source: x.source, type: x.type, id: x.id, title: x.title, artist: x.artist || x.subtitle, art: Array.isArray(x.art) ? x.art[0] : x.art }));
const mosaic = (arts) => {
  const a = (Array.isArray(arts) ? arts : [arts]).filter(Boolean).slice(0, 4);
  return `<span class="mosaic n${a.length === 3 ? 2 : a.length}">${(a.length === 3 ? a.slice(0, 2) : a).map((u) => img(u)).join('') || img('')}</span>`;
};

function grid(items, round = false) {
  return `<div class="grid">${items.map((x) => `
    <button class="card" data-item="${enc(x)}">
      <div class="card-art ${round ? 'round' : ''}">${x.type === 'flow' || x.type === 'collection' ? mosaic(x.art) : img(x.art)}${x.type === 'favourite' || x.type === 'sonosplaylist' || x.type === 'artist' ? '' : `<span class="card-play" data-quick="${enc(x)}">${ic('play')}</span>`}${x.type === 'favourite' || x.type === 'sonosplaylist' ? `<span class="card-pin" data-pin="${enc(x)}" aria-label="Pin to Quick Play">${ic('pin')}</span>` : ''}</div>
      <div class="t1">${esc(x.title)}</div>
      <div class="t2">${esc(x.artist || x.subtitle || x.year || '')}</div>
    </button>`).join('')}</div>`;
}

function trackRows(tracks, ctx) {
  return `<div class="list">${tracks.map((t, i) => `
    <div class="row" data-track="${i}" ${ctx ? `data-ctx="${enc(ctx)}"` : ''} data-item="${enc(t)}">
      ${ctx && ctx.type === 'album' ? `<span class="num">${t.number || i + 1}</span>` : img(t.art, 'thumb')}
      <div class="r-text"><div class="t1">${esc(t.title)}${t.explicit ? ' <span class="e">E</span>' : ''}</div><div class="t2">${esc(ctx && ctx.type === 'album' ? t.artist : [t.artist, t.album].filter(Boolean).join(' · '))}</div></div>
      <span class="dur">${t.duration ? fmt(t.duration) : ''}</span>
      <button class="tiny-btn" data-more="${i}" aria-label="More">${ic('add')}</button>
    </div>`).join('')}</div>`;
}

function results(r) {
  const parts = [];
  if (r.artists?.length) parts.push(`<div class="section-head">Artists</div><div class="hscroll">${grid(r.artists, true)}</div>`);
  if (r.albums?.length) parts.push(`<div class="section-head">Albums</div>${grid(r.albums.slice(0, 18))}`);
  if (r.playlists?.length) parts.push(`<div class="section-head">Playlists</div>${grid(r.playlists)}`);
  if (r.songs?.length) { S.lastSongs = r.songs; parts.push(`<div class="section-head">Songs</div>${trackRows(r.songs, null)}`); }
  return parts.join('') || '<div class="hint">No results.</div>';
}

async function renderDetail(d) {
  if (d.type === 'collection') return renderCollection(d);
  if (d.type === 'flow') return renderFlow(d);
  const base = { apple: '/api/apple', applelib: '/api/applelib', spotify: '/api/spotify' }[d.source] || '/api/jellyfin';
  const r = await cached(`${d.source}:${d.type}:${d.id}`, () => api(`${base}/${d.type}/${encodeURIComponent(d.id)}`));
  d.data = r;
  const when = r.released && r.released.length > 4 ? new Date(r.released).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : r.year;
  const head = `<div class="detail-head">
      <div class="detail-art ${d.type === 'artist' ? 'round' : ''}" ${d.type === 'album' ? 'data-big="1"' : ''}>${img(r.art)}</div>
      <div class="detail-meta">
        <div class="detail-type">${esc(d.type)}${when ? ` · ${esc(when)}` : ''}</div>
        <div class="detail-title">${esc(r.title)}</div>
        <div class="t2">${esc(r.artist || r.subtitle || '')}</div>
        <div class="row-btns">
          <button class="btn" data-play="now">${ic('play')} Play</button>
          <button class="btn ghost" data-play="shuffle">${ic('shuffle')} Shuffle</button>
          <button class="btn ghost" data-play="next">${ic('next2')} Play next</button>
          <button class="btn ghost" data-play="add">${ic('add')} Queue</button>
          ${d.type === 'album' && d.source !== 'applelib' ? `<button class="btn ghost" data-addcoll="1">${ic('coll')} Collection</button>` : ''}
          <button class="btn ghost" data-pintop="1">${ic('pin')} Pin</button>
        </div>
        ${r.skipped ? `<div class="small muted">${r.skipped} song${r.skipped === 1 ? ' isn\'t' : 's aren\'t'} in the Apple Music catalogue, so Sonos can't play ${r.skipped === 1 ? 'it' : 'them'}.</div>` : ''}
      </div>
    </div>`;
  const about = d.type === 'album' || d.type === 'artist' ? '<div class="about" id="about"></div>' : '';
  setTimeout(() => loadAbout(d, r), 0);
  if (d.type === 'artist') return head + about + (r.items.length ? `<div class="section-head">Albums · newest first</div>${grid(r.items)}` : '<div class="hint">No albums.</div>');
  return head + trackRows(r.items, { source: d.source, type: d.type, id: d.id, title: r.title }) + about;
}

// ---- For You: Quick Play, insights and My Flow ----
const INSIGHT_ICON = { clock: 'flow', artist: 'star', room: 'speaker', time: 'flow', new: 'add' };
async function renderForYou() {
  const r = await api('/api/flow');
  S.quick = r.quick;
  const quick = r.quick.length ? `<div class="quick ${S.editQuick ? 'editing' : ''}">${r.quick.map((q, i) => `
      <button class="qtile" data-qp="${esc(q.id)}">
        ${img(q.art)}<span class="q-text"><span class="t1">${esc(q.title)}</span><span class="t2">${esc(q.subtitle || q.type)}</span></span>
        ${S.editQuick ? `<span class="q-edit"><span data-qmove="-1" data-qid="${esc(q.id)}" ${i === 0 ? 'hidden' : ''}>‹</span><span data-qmove="1" data-qid="${esc(q.id)}" ${i === r.quick.length - 1 ? 'hidden' : ''}>›</span><span data-qremove="${esc(q.id)}">${ic('close')}</span></span>` : `<span class="q-play">${ic('play')}</span>`}
      </button>`).join('')}</div>`
    : '<div class="hint small">Pin albums, playlists, favourites, collections or mixes here for one-tap play: use <b>Pin</b> on any of them.</div>';
  const insights = r.insights.length ? `<div class="insights">${r.insights.map((x) => `<div class="insight">${ic(INSIGHT_ICON[x.icon] || 'flow')}<span>${esc(x.text)}</span></div>`).join('')}</div>` : '';
  const flows = r.flows.length ? grid(r.flows) : '<div class="hint">Your mixes appear here after a few days of listening. MusicBox learns from everything played in every room.</div>';
  return `<div class="section-head">Quick Play${r.quick.length ? `<button class="link" data-qedit="1">${S.editQuick ? 'Done' : 'Edit'}</button>` : ''}</div>${quick}
    ${insights ? `<div class="section-head">Your listening</div>${insights}` : ''}
    <div class="section-head">My Flow</div>${flows}`;
}

async function renderFlow(d) {
  const r = await api(`/api/flow/${encodeURIComponent(d.id)}`);
  d.data = r;
  d.title = r.title;
  return `<div class="detail-head">
      <div class="detail-art">${mosaic([...new Set(r.items.map((x) => x.art).filter(Boolean))].slice(0, 4))}</div>
      <div class="detail-meta">
        <div class="detail-type">My Flow · ${r.items.length} tracks</div>
        <div class="detail-title">${esc(r.title)}</div>
        <div class="t2">${esc(r.subtitle || '')}</div>
        <div class="row-btns">
          <button class="btn" data-play="now">${ic('play')} Play</button>
          <button class="btn ghost" data-play="shuffle">${ic('shuffle')} Shuffle</button>
          <button class="btn ghost" data-pintop="1">${ic('pin')} Pin</button>
        </div>
      </div>
    </div>${trackRows(r.items, { source: 'flow', type: 'flow', id: d.id, title: r.title })}`;
}

// ---- Stats ----
function bars(values, labels, { unit = 'min', height = 120, every = 1 } = {}) {
  const max = Math.max(1, ...values);
  const n = values.length;
  const w = 100 / n;
  return `<div class="chart" style="height:${height + 22}px">
    <svg viewBox="0 0 100 ${height}" preserveAspectRatio="none" class="bars" style="height:${height}px">
      ${values.map((v, i) => {
        const h = v ? Math.max(1.5, (v / max) * (height - 4)) : 0;
        return `<g><rect class="hit" x="${i * w}" y="0" width="${w}" height="${height}"><title>${esc(labels[i])}: ${v} ${unit}</title></rect>
          ${h ? `<rect class="bar" x="${i * w + w * 0.12}" y="${height - h}" width="${w * 0.76}" height="${h}" rx="0.6"><title>${esc(labels[i])}: ${v} ${unit}</title></rect>` : ''}</g>`;
      }).join('')}
    </svg>
    <div class="axis">${labels.map((l, i) => `<span style="width:${w}%">${i % every === 0 ? esc(l) : ''}</span>`).join('')}</div>
  </div>`;
}
const hrs = (m) => (m >= 60 ? `${(m / 60).toFixed(m >= 600 ? 0 : 1)} h` : `${m} min`);

async function renderStats() {
  const view = $('#view');
  if (!view.querySelector('.stats')) view.innerHTML = '<div class="hint">Loading your listening…</div>';
  let r;
  try { r = await api(`/api/stats?range=${S.statsRange}&room=${encodeURIComponent(S.statsRoom)}`); } catch (e) { view.innerHTML = `<div class="hint">${esc(e.message)}</div>`; return; }
  if (S.view !== 'stats') return;
  const ranges = [['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days'], ['365d', 'Year'], ['all', 'All time']];
  const list = (rows, kind) => `<div class="list">${rows.map((x, i) => `<div class="row static"><span class="num">${i + 1}</span>${kind === 'artist' ? '' : img(x.art, 'thumb')}
      <div class="r-text"><div class="t1">${esc(x.name)}</div>${x.artist ? `<div class="t2">${esc(x.artist)}</div>` : ''}</div><span class="dur">${x.plays} play${x.plays === 1 ? '' : 's'}</span></div>`).join('') || '<div class="hint small">Nothing yet.</div>'}</div>`;
  const roomMax = Math.max(1, ...r.rooms.map((x) => x.minutes));
  const days = r.byDay.slice(-(S.statsRange === '7d' ? 7 : 30));
  view.innerHTML = `<div class="stats">
    <div class="stats-filters">
      <div class="seg">${ranges.map(([v, l]) => `<button data-range="${v}" class="${S.statsRange === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select id="statsroom"><option value="">All rooms</option>${r.allRooms.map((x) => `<option ${S.statsRoom === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    </div>
    ${r.totals.plays ? `
    <div class="tiles">
      <div class="tile"><div class="big">${hrs(r.totals.minutes)}</div><div class="t2">listened</div></div>
      <div class="tile"><div class="big">${r.totals.plays}</div><div class="t2">plays</div></div>
      <div class="tile"><div class="big">${r.totals.artists}</div><div class="t2">artists</div></div>
      <div class="tile"><div class="big">${r.totals.tracks}</div><div class="t2">different tracks</div></div>
    </div>
    <div class="section-head">Minutes per day</div>
    ${bars(days.map((d) => d.minutes), days.map((d) => new Date(d.day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })), { every: days.length > 10 ? 7 : 1 })}
    ${S.statsRoom ? '' : `<div class="section-head">Rooms</div>
    <div class="roombars">${r.rooms.map((x) => `<button class="roombar" data-statroom="${esc(x.room)}"><span class="rb-name">${esc(x.room)}</span><span class="rb-track"><span style="width:${(x.minutes / roomMax) * 100}%"></span></span><span class="rb-val">${hrs(x.minutes)}</span><span class="rb-sub">${x.topArtist ? `mostly ${esc(x.topArtist)}` : ''}</span></button>`).join('')}</div>`}
    <div class="section-head">Time of day</div>
    ${bars(r.byHour, r.byHour.map((_, h) => `${String(h).padStart(2, '0')}:00`), { every: 3, height: 90 })}
    <div class="cols">
      <div><div class="section-head">Top artists</div>${list(r.topArtists, 'artist')}</div>
      <div><div class="section-head">Top albums</div>${list(r.topAlbums)}</div>
      <div><div class="section-head">Top tracks</div>${list(r.topTracks)}</div>
    </div>` : '<div class="hint">No listening recorded here yet. MusicBox records everything played on your Sonos rooms (including from the Sonos app) once a track has played for 30 seconds.</div>'}
  </div>`;
}

function bindStats() {
  const view = $('#view');
  view.addEventListener('click', (e) => {
    if (S.view !== 'stats') return;
    const rb = e.target.closest('[data-range]');
    if (rb) { S.statsRange = rb.dataset.range; return renderStats(); }
    const rr = e.target.closest('[data-statroom]');
    if (rr) { S.statsRoom = rr.dataset.statroom; return renderStats(); }
  });
  view.addEventListener('change', (e) => {
    if (S.view === 'stats' && e.target.id === 'statsroom') { S.statsRoom = e.target.value; renderStats(); }
  });
}

async function pin(tile) {
  try {
    await api('/api/quickplay/add', { tile });
    toast(`Pinned “${tile.title}” to Quick Play`);
  } catch (e) { toast(e.message, true); }
}

async function renderCollection(d) {
  const r = await api(`/api/collections/${encodeURIComponent(d.id)}?sort=${S.collSort}`);
  d.data = r;
  d.title = r.title;
  const sorts = [['released', 'Newest release first'], ['oldest', 'Oldest first'], ['artist', 'Artist'], ['title', 'A–Z']];
  return `<div class="coll-head">
      <div class="detail-title">${esc(r.title)}</div>
      <div class="row-btns">
        <select id="collsort">${sorts.map(([v, l]) => `<option value="${v}" ${S.collSort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn" data-collplay="0">${ic('play')} Play all</button>
        <button class="btn ghost" data-collplay="1">${ic('shuffle')} Shuffle</button>
        <button class="btn ghost" data-pintop="1">${ic('pin')} Pin</button>
        <button class="btn ghost" data-colledit="1">${ic('edit')} ${S.editColl ? 'Done' : 'Edit'}</button>
        ${S.editColl ? `<button class="btn ghost" data-collrename="1">Rename</button><button class="btn ghost danger" data-colldelete="1">Delete collection</button>` : ''}
      </div>
    </div>
    ${r.items.length ? `<div class="grid ${S.editColl ? 'editing' : ''}">${r.items.map((x) => `
      <button class="card" data-item="${enc(x)}">
        <div class="card-art">${img(x.art)}${S.editColl ? `<span class="card-x" data-collremove="${enc(x)}">${ic('close')}</span>` : `<span class="card-play" data-quick="${enc(x)}">${ic('play')}</span>`}</div>
        <div class="t1">${esc(x.title)}</div>
        <div class="t2">${esc(x.artist)}${x.year ? ` · ${esc(x.year)}` : ''}</div>
      </button>`).join('')}</div>` : '<div class="hint">This collection is empty. Open an album and tap <b>Collection</b> to add it.</div>'}`;
}

function aboutHtml(title, text, extra = {}) {
  if (!text && !(extra.tags || []).length) return '';
  const paras = String(text || '').split(/\n+/).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('');
  return `<div class="about-block">
    <div class="section-head">${esc(title)}${extra.source ? `<span class="small">from ${extra.url ? `<a href="${esc(extra.url)}" target="_blank" rel="noopener">${esc(extra.source)}</a>` : esc(extra.source)}</span>` : ''}</div>
    ${(extra.tags || []).length ? `<div class="tags">${extra.tags.slice(0, 8).map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
    ${extra.stats ? `<div class="small muted">${esc(extra.stats)}</div>` : ''}
    ${paras ? `<div class="bio clamp">${paras}</div><button class="link more" data-more-text="1">Read more</button>` : ''}
  </div>`;
}

const nf = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
const stats = (x) => (x && x.listeners ? `${nf(x.listeners)} listeners · ${nf(x.plays || 0)} plays on Last.fm` : '');

async function loadAbout(d, r) {
  const el = $('#about');
  if (!el) return;
  try {
    if (d.type === 'album') {
      const artist = r.artist || '';
      const [al, ar] = await Promise.all([
        cached(`info-al:${artist}|${r.title}`, () => api(`/api/info/album?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(r.title)}`)).catch(() => ({})),
        cached(`info-ar:${artist}`, () => api(`/api/info/artist?artist=${encodeURIComponent(artist)}`)).catch(() => ({})),
      ]);
      if (!$('#about')) return;
      el.innerHTML = aboutHtml('About the album', al.bio || r.overview, { ...al, source: al.bio ? al.source : r.overview ? 'Jellyfin' : '', tags: al.tags?.length ? al.tags : r.genres, stats: stats(al) })
        + aboutHtml(`About ${artist}`, ar.bio, { ...ar, stats: stats(ar) });
    } else {
      const ar = await cached(`info-ar:${r.title}`, () => api(`/api/info/artist?artist=${encodeURIComponent(r.title)}`)).catch(() => ({}));
      if (!$('#about')) return;
      el.innerHTML = aboutHtml('About', ar.bio || r.overview, { ...ar, source: ar.bio ? ar.source : r.overview ? 'Jellyfin' : '', stats: stats(ar) })
        + (ar.similar?.length ? `<div class="section-head">Similar artists</div><div class="tags">${ar.similar.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : '');
    }
  } catch { /* info is a nice-to-have */ }
}

async function collectionPicker(album) {
  const [list, mine] = await Promise.all([api('/api/collections'), api(`/api/collections-for?source=${encodeURIComponent(album.source)}&id=${encodeURIComponent(album.id)}`)]);
  const inSet = new Set(mine.ids);
  openSheet(`<div class="menu">
    <div class="menu-title">Add “${esc(album.title)}” to a collection<button type="button" class="icon-btn" data-close="1">${ic('close')}</button></div>
    ${list.items.map((c) => `<button data-coll="${c.id}" class="${inSet.has(c.id) ? 'on' : ''}"><span class="tick">${inSet.has(c.id) ? ic('check') : ''}</span>${esc(c.title)}<span class="muted small" style="margin-left:auto">${c.count}</span></button>`).join('')}
    <form class="newcoll" id="newcoll"><input name="name" placeholder="New collection name" autocomplete="off"><button class="btn" type="submit">Create</button></form>
  </div>`);
  const body = $('#sheet-body');
  body.onclick = async (e) => {
    const b = e.target.closest('[data-coll]');
    if (!b) return;
    const on = b.classList.toggle('on');
    b.querySelector('.tick').innerHTML = on ? ic('check') : '';
    await guard(api(`/api/collections/${b.dataset.coll}/${on ? 'add' : 'remove'}`, on ? { album } : { id: album.id, source: album.source }));
    toast(on ? 'Added to collection' : 'Removed from collection');
  };
  $('#newcoll').onsubmit = async (e) => {
    e.preventDefault();
    const name = new FormData(e.target).get('name');
    try {
      const c = await api('/api/collections', { name });
      await api(`/api/collections/${c.id}/add`, { album });
      toast(`Added to ${c.title}`);
      collectionPicker(album);
    } catch (err) { toast(err.message, true); }
  };
}

function namePrompt(title, value, done) {
  openSheet(`<form class="menu" id="nameform"><div class="menu-title">${esc(title)}<button type="button" class="icon-btn" data-close="1">${ic('close')}</button></div>
    <div class="newcoll"><input name="name" value="${esc(value)}" autocomplete="off"><button class="btn" type="submit">Save</button></div></form>`);
  const f = $('#nameform');
  f.onsubmit = (e) => { e.preventDefault(); const v = new FormData(f).get('name'); closeSheet(); done(v); };
  setTimeout(() => f.querySelector('input').focus(), 50);
}

// Play something on the active group.
async function play(item, { mode = 'now', shuffle = false, start = 0, list = null, track = null } = {}) {
  const g = activeGroup();
  if (!g) return toast('No speakers found', true);
  const label = { now: `Playing on ${g.name}`, next: 'Playing next', add: 'Added to queue' }[mode];
  if (item.type === 'flow') return guard(api('/api/flow/play', { group: g.id, id: item.id, mode, shuffle, start }).then(() => toast(label)));
  if (item.type === 'quick') return guard(api('/api/quickplay/play', { group: g.id, id: item.id }).then(() => toast(`Playing ${item.title} on ${g.name}`)));
  if (item.type === 'collection') return guard(api(`/api/collections/${item.id}/play`, { group: g.id, shuffle }).then(() => toast(label)));
  if (item.type === 'favourite') return guard(api('/api/favourites/play', { group: g.id, id: item.id, mode }).then(() => toast(label)));
  if (item.type === 'sonosplaylist') return guard(api('/api/sonos-playlists/play', { group: g.id, id: item.id, mode }).then(() => toast(label)));
  if (item.type === 'artist' && item.source === 'apple') {
    // Apple's catalogue API can't list an artist's top songs; open the artist instead.
    return openDetail(item);
  }
  const path = { apple: '/api/apple/play', applelib: '/api/applelib/play', spotify: '/api/spotify/play' }[item.source] || '/api/jellyfin/play';
  const body = { group: g.id, type: item.type, id: item.id, title: item.title, artist: item.artist || item.data?.artist || '', mode, shuffle, start };
  if (list) body.ids = list.map((t) => ({ id: t.id, title: t.title, artist: t.artist }));
  if (track) body.track = { title: track.title, artist: track.artist };
  return guard(api(path, body).then(() => toast(label)));
}

function openDetail(item) {
  S.stack.push({ source: item.source, type: item.type, id: item.id, title: item.title });
  renderBrowse();
  $('#view').scrollTop = 0;
}

function trackMenu(t, ctx, i) {
  openSheet(`<div class="menu">
    <div class="menu-title">${esc(t.title)}<div class="t2">${esc(t.artist || '')}</div></div>
    <button data-m="now">${ic('play')} Play now</button>
    <button data-m="next">${ic('next2')} Play next</button>
    <button data-m="add">${ic('add')} Add to queue</button>
    ${t.albumId && !ctx ? `<button data-m="album">Go to album</button>` : ''}
  </div>`, (m) => {
    if (m === 'album') return openDetail({ source: t.source, type: 'album', id: t.albumId, title: t.album });
    play(t, { mode: m });
  });
}

function bindBrowse() {
  const view = $('#view');
  view.addEventListener('click', (e) => {
    if (S.view !== 'browse') return;
    const src = e.target.closest('[data-src]');
    if (src) { S.editColl = false; S.source = src.dataset.src; localStorage.setItem('mb.source', S.source); S.stack = []; return renderBrowse(); }
    if (e.target.closest('[data-back]')) { S.stack.pop(); S.editColl = false; return renderBrowse(); }
    const jf = e.target.closest('[data-jf]');
    if (jf) { S.jfTab = jf.dataset.jf; return renderBrowse(); }
    if (e.target.closest('[data-more-text]')) {
      const b = e.target.closest('[data-more-text]');
      const bio = b.previousElementSibling;
      bio.classList.toggle('clamp');
      b.textContent = bio.classList.contains('clamp') ? 'Read more' : 'Show less';
      return;
    }
    if (e.target.closest('[data-qedit]')) { S.editQuick = !S.editQuick; return renderBrowse(); }
    const qm = e.target.closest('[data-qmove]');
    if (qm) { e.stopPropagation(); return guard(api('/api/quickplay/move', { id: qm.dataset.qid, dir: Number(qm.dataset.qmove) }).then(renderBrowse)); }
    const qr = e.target.closest('[data-qremove]');
    if (qr) { e.stopPropagation(); return guard(api('/api/quickplay/remove', { id: qr.dataset.qremove }).then(renderBrowse)); }
    const qp = e.target.closest('[data-qp]');
    if (qp) { if (S.editQuick) return; const q = S.quick.find((x) => x.id === qp.dataset.qp); return play({ type: 'quick', id: q.id, title: q.title }); }
    const pn = e.target.closest('[data-pin]');
    if (pn) { e.stopPropagation(); return pin(JSON.parse(pn.dataset.pin)); }
    if (e.target.closest('[data-pintop]')) {
      const top = S.stack[S.stack.length - 1];
      const r = top.data || {};
      const art = top.type === 'flow' || top.type === 'collection' ? (r.items || []).map((x) => x.art).find(Boolean) : r.art;
      return pin({ source: top.source, type: top.type, id: top.id, title: r.title || top.title, artist: r.artist || r.subtitle || '', art });
    }
    const cp = e.target.closest('[data-collplay]');
    if (cp) { const top = S.stack[S.stack.length - 1]; return play({ type: 'collection', id: top.id, title: top.title }, { shuffle: cp.dataset.collplay === '1' }); }
    if (e.target.closest('[data-newcoll]')) {
      return namePrompt('New collection', '', (name) => guard(api('/api/collections', { name }).then(() => renderBrowse())));
    }
    if (e.target.closest('[data-addcoll]')) {
      const top = S.stack[S.stack.length - 1];
      const r = top.data;
      return guard(collectionPicker({ source: top.source, id: top.id, title: r.title, artist: r.artist, art: r.art, year: r.year, released: r.released }));
    }
    if (e.target.closest('[data-big]')) {
      const top = S.stack[S.stack.length - 1];
      return openArtViewer(top.data);
    }
    if (e.target.closest('[data-colledit]')) { S.editColl = !S.editColl; return renderBrowse(); }
    if (e.target.closest('[data-collrename]')) {
      const top = S.stack[S.stack.length - 1];
      return namePrompt('Rename collection', top.title, (name) => guard(api(`/api/collections/${top.id}/rename`, { name }).then(() => { top.title = name; renderBrowse(); })));
    }
    if (e.target.closest('[data-colldelete]')) {
      const top = S.stack[S.stack.length - 1];
      return openSheet(`<div class="menu"><div class="menu-title">Delete “${esc(top.title)}”?<div class="t2">The albums themselves aren't affected.</div></div>
        <button data-m="yes" class="danger">${ic('close')} Delete collection</button><button data-m="no">Cancel</button></div>`, (m) => {
        if (m !== 'yes') return;
        guard(api(`/api/collections/${top.id}/delete`, {}).then(() => { S.stack.pop(); S.editColl = false; renderBrowse(); }));
      });
    }
    const cr = e.target.closest('[data-collremove]');
    if (cr) {
      e.stopPropagation();
      const top = S.stack[S.stack.length - 1];
      const x = JSON.parse(cr.dataset.collremove);
      return guard(api(`/api/collections/${top.id}/remove`, { id: x.id, source: x.source }).then(() => renderBrowse()));
    }
    const pb = e.target.closest('[data-play]');
    if (pb) {
      const top = S.stack[S.stack.length - 1];
      const m = pb.dataset.play;
      if (top.type === 'artist') {
        // Artist: play every album track (Jellyfin) or the first album (Apple).
        if (top.source === 'jellyfin') return play(top, { mode: m === 'shuffle' ? 'now' : m, shuffle: m === 'shuffle' });
        const first = top.data?.items?.[0];
        return first ? play(first, { mode: m === 'shuffle' ? 'now' : m, shuffle: m === 'shuffle' }) : null;
      }
      return play(top, { mode: m === 'shuffle' ? 'now' : m, shuffle: m === 'shuffle' });
    }
    const more = e.target.closest('[data-more]');
    if (more) {
      e.stopPropagation();
      const row = more.closest('[data-item]');
      const t = { ...JSON.parse(row.dataset.item) };
      const top = S.stack[S.stack.length - 1];
      if (top?.type === 'flow') return play(top, { start: Number(more.dataset.more) });
      const full = top?.data?.items?.[Number(more.dataset.more)] || S.lastSongs?.[Number(more.dataset.more)] || t;
      return trackMenu(full, row.dataset.ctx ? JSON.parse(row.dataset.ctx) : null, Number(more.dataset.more));
    }
    if (e.target.closest('[data-liball]')) { S.allLibAlbums = true; return renderBrowse(); }
    if (e.target.closest('[data-spall]')) { S.allSpAlbums = true; return renderBrowse(); }
    const quick = e.target.closest('[data-quick]');
    if (quick) { e.stopPropagation(); return play(JSON.parse(quick.dataset.quick)); }
    const row = e.target.closest('[data-track]');
    if (row) {
      const i = Number(row.dataset.track);
      if (row.dataset.ctx) return play(JSON.parse(row.dataset.ctx), { start: i, track: S.stack[S.stack.length - 1]?.data?.items?.[i] });
      // A song in search results: play it and keep the rest of the results queued after it.
      const songs = S.lastSongs || [];
      const t = songs[i];
      if (t && (t.source === 'apple' || t.source === 'spotify')) return play(t, { list: songs.slice(i, i + 50) });
      return play(t || JSON.parse(row.dataset.item));
    }
    const card = e.target.closest('[data-item]');
    if (card) {
      const it = JSON.parse(card.dataset.item);
      if (it.type === 'favourite' || it.type === 'sonosplaylist') return play(it);
      if (S.editColl && S.stack[S.stack.length - 1]?.type === 'collection') return;
      return openDetail(it);
    }
  });
  let qt;
  view.addEventListener('input', (e) => {
    if (e.target.id !== 'q') return;
    clearTimeout(qt);
    const v = e.target.value;
    qt = setTimeout(() => {
      S.search[S.source] = v;
      const pos = e.target.selectionStart;
      renderBrowse().then(() => {});
      const q = $('#q'); if (q) { q.focus(); q.setSelectionRange(pos, pos); }
    }, S.source === 'favourites' ? 100 : 450);
  });
  view.addEventListener('change', (e) => {
    if (e.target.id === 'jfsort') { S.jfSort = e.target.value; localStorage.setItem('mb.jfsort', S.jfSort); renderBrowse(); }
    if (e.target.id === 'collsort') { S.collSort = e.target.value; localStorage.setItem('mb.collsort', S.collSort); S.cache.forEach((_, k) => { if (k.startsWith('collections:')) S.cache.delete(k); }); renderBrowse(); }
  });
}

// ---------------- Immersive View ----------------
const hires = new Map();
async function bigArt(n) {
  if (!n || !n.artist || !n.album) return '';
  const key = `${n.artist}|${n.album}`;
  if (hires.has(key)) return hires.get(key);
  hires.set(key, '');
  try {
    const r = await api(`/api/info/album?artist=${encodeURIComponent(n.artist)}&album=${encodeURIComponent(n.album)}`);
    hires.set(key, r.art || '');
  } catch {}
  return hires.get(key);
}

function openImmersive() {
  let el = $('#immersive');
  if (!el) {
    el = document.createElement('div');
    el.id = 'immersive';
    el.className = 'immersive';
    el.innerHTML = `<div class="im-bg"></div><canvas class="im-canvas"></canvas>
      <div class="im-top"><button class="icon-btn" data-im="close" aria-label="Close">${ic('close')}</button>
        <div class="im-modes">${[['cover', 'Cover'], ['ambient', 'Ambient'], ['milkdrop', 'Visualiser']].map(([v, l]) => `<button data-immode="${v}">${l}</button>`).join('')}</div>
        <span class="im-clock"></span></div>
      <div class="im-main">
        <div class="im-art" data-im="close"><img alt=""></div>
        <div class="im-meta">
          <div class="im-title"></div><div class="im-artist"></div><div class="im-album"></div>
          <div class="im-prog"><div></div></div>
          <div class="im-ctl">
            <button class="ctl" data-im="previous">${ic('prev')}</button>
            <button class="ctl big" data-im="toggle"></button>
            <button class="ctl" data-im="next">${ic('next')}</button>
          </div>
          <div class="im-room"></div>
        </div>
      </div>`;
    document.body.appendChild(el);
    el.addEventListener('click', (e) => {
      const m = e.target.closest('[data-immode]');
      if (m) return setVisual(m.dataset.immode);
      const b = e.target.closest('[data-im]');
      if (!b) return;
      if (b.dataset.im === 'close') return closeImmersive();
      const g = activeGroup();
      if (b.dataset.im === 'toggle' && g.now) { g.now.state = g.now.state === 'PLAYING' ? 'PAUSED_PLAYBACK' : 'PLAYING'; renderImmersive(); }
      guard(api('/api/transport', { group: g.id, action: b.dataset.im }));
    });
  }
  el.hidden = false;
  document.body.classList.add('im-on');
  renderImmersive();
  setVisual(localStorage.getItem('mb.visual') || 'cover');
}
function closeImmersive() { stopVisual(); const el = $('#immersive'); if (el) el.hidden = true; document.body.classList.remove('im-on'); idleReset(); }
const immersiveOpen = () => { const el = $('#immersive'); return el && !el.hidden; };

let imKey = '';
function renderImmersive() {
  if (!immersiveOpen()) return;
  const el = $('#immersive');
  const g = activeGroup();
  const n = g?.now || {};
  const i = nowInfo(g);
  $('.im-title', el).textContent = i.title;
  $('.im-artist', el).textContent = n.artist || '';
  $('.im-album', el).textContent = n.album || '';
  $('.im-room', el).textContent = g ? g.name : '';
  $('.im-clock', el).textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  $('[data-im=toggle]', el).innerHTML = ic(i.playing ? 'pause' : 'play');
  const pr = $('.im-prog', el);
  pr.hidden = !n.duration;
  pr.firstElementChild.style.width = `${n.duration ? (position(n) / n.duration) * 100 : 0}%`;
  const key = `${i.art}|${n.artist}|${n.album}`;
  if (key !== imKey) {
    imKey = key;
    const set = (u) => {
      const src = u ? artUrl(u) : PLACEHOLDER;
      loadPalette(src);
      const im = $('.im-art img', el);
      if (im.getAttribute('src') !== src) im.src = src;
      $('.im-bg', el).style.backgroundImage = u ? `url("${artUrl(u)}")` : '';
    };
    set(i.art);
    bigArt(n).then((u) => { if (u && imKey === key) set(u); });
  }
}
setInterval(renderImmersive, 1000);

// ---- Ambient and MilkDrop-style visuals ----
// The music streams straight from the internet/Jellyfin to the speakers, so
// the browser never hears it. Visuals follow the track instead: colours from
// the album art, motion that pulses while playing and settles when paused.
const V = { mode: 'cover', raf: 0, palette: ['#3a6df0', '#e0457b', '#f3a712', '#1db954'], t: 0, energy: 0, last: 0, blobs: [] };

function loadPalette(src) {
  const im = new Image();
  im.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 24;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(im, 0, 0, 24, 24);
      const d = x.getImageData(0, 0, 24, 24).data;
      const buckets = new Map();
      for (let i = 0; i < d.length; i += 4) {
        const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
        const max = Math.max(r, g, b); const min = Math.min(r, g, b);
        const sat = max ? (max - min) / max : 0;
        if (max < 40) continue;
        const k = `${r >> 5},${g >> 5},${b >> 5}`;
        const v = buckets.get(k) || { r: 0, g: 0, b: 0, n: 0, w: 0 };
        v.r += r; v.g += g; v.b += b; v.n++; v.w += 0.3 + sat * 2;
        buckets.set(k, v);
      }
      const cols = [...buckets.values()].sort((a, b) => b.w - a.w).slice(0, 5)
        .map((v) => `rgb(${Math.round(v.r / v.n)},${Math.round(v.g / v.n)},${Math.round(v.b / v.n)})`);
      if (cols.length >= 2) V.palette = cols;
    } catch { /* keep the previous colours */ }
  };
  im.src = src;
}

function setVisual(mode) {
  V.mode = mode;
  localStorage.setItem('mb.visual', mode);
  const el = $('#immersive');
  if (!el) return;
  el.dataset.visual = mode;
  el.querySelectorAll('[data-immode]').forEach((b) => b.classList.toggle('on', b.dataset.immode === mode));
  stopVisual();
  if (mode !== 'cover') V.raf = requestAnimationFrame(frame);
}
function stopVisual() { cancelAnimationFrame(V.raf); V.raf = 0; }

function frame(ts) {
  V.raf = requestAnimationFrame(frame);
  if (ts - V.last < 33) return; // ~30 fps keeps the Echo Show cool
  const dt = Math.min(0.1, (ts - (V.last || ts)) / 1000);
  V.last = ts;
  const cv = $('#immersive .im-canvas');
  if (!cv) return;
  const scale = V.mode === 'milkdrop' ? 0.5 : 0.25;
  const w = Math.round(cv.clientWidth * scale); const h = Math.round(cv.clientHeight * scale);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const x = cv.getContext('2d');
  const playing = activeGroup()?.now?.state === 'PLAYING';
  V.energy += ((playing ? 1 : 0.15) - V.energy) * Math.min(1, dt * 1.5);
  V.t += dt * (0.25 + V.energy);
  const beat = Math.pow(Math.max(0, Math.sin(V.t * Math.PI * 2 * 1.0)), 8) * V.energy; // ~one pulse a second while playing
  if (V.mode === 'ambient') ambient(x, w, h, beat);
  else milkdrop(x, w, h, beat);
}

function ambient(x, w, h, beat) {
  x.globalCompositeOperation = 'source-over';
  x.fillStyle = '#05060a';
  x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = 'lighter';
  const n = V.palette.length;
  for (let i = 0; i < n + 2; i++) {
    const c = V.palette[i % n];
    const t = V.t * 0.12 + i * 1.7;
    const cx = w * (0.5 + 0.38 * Math.sin(t * (0.9 + i * 0.13)));
    const cy = h * (0.5 + 0.38 * Math.cos(t * (0.7 + i * 0.11)));
    const r = Math.max(w, h) * (0.35 + 0.08 * Math.sin(t * 1.3) + beat * 0.03);
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, c.replace('rgb', 'rgba').replace(')', ',0.55)'));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  }
}

function milkdrop(x, w, h, beat) {
  // Feedback: redraw the last frame slightly zoomed and rotated so trails swirl outward.
  x.globalCompositeOperation = 'source-over';
  x.save();
  x.globalAlpha = 0.93;
  x.translate(w / 2, h / 2);
  x.rotate(0.004 + 0.01 * Math.sin(V.t * 0.21));
  const z = 1.018 + beat * 0.025;
  x.scale(z, z);
  x.drawImage(x.canvas, -w / 2, -h / 2, w, h);
  x.restore();
  x.fillStyle = 'rgba(0,0,0,0.06)';
  x.fillRect(0, 0, w, h);
  // A glowing "waveform" made of layered sines, in the album's colours.
  x.globalCompositeOperation = 'lighter';
  const n = V.palette.length;
  for (let k = 0; k < 2; k++) {
    x.strokeStyle = V.palette[(Math.floor(V.t * 0.15) + k) % n];
    x.lineWidth = 1.5 + beat * 2;
    x.beginPath();
    const cy = h / 2;
    const amp = h * (0.08 + 0.12 * V.energy + beat * 0.12);
    for (let i = 0; i <= 120; i++) {
      const px = (i / 120) * w;
      const a = Math.sin(i * 0.11 + V.t * 3.1 + k) * 0.6 + Math.sin(i * 0.037 - V.t * 1.7) * 0.4 + Math.sin(i * 0.31 + V.t * 5.3) * 0.15 * V.energy;
      const py = cy + a * amp * Math.sin((i / 120) * Math.PI);
      if (i) x.lineTo(px, py); else x.moveTo(px, py);
    }
    x.stroke();
  }
  // Rings on the pulse.
  if (beat > 0.6) {
    x.strokeStyle = V.palette[Math.floor(V.t) % n];
    x.lineWidth = 2;
    x.beginPath();
    x.arc(w / 2, h / 2, Math.min(w, h) * (0.1 + Math.random() * 0.25), 0, Math.PI * 2);
    x.stroke();
  }
}

function openArtViewer(r) {
  openSheet(`<div class="artview" data-close="1"><img src="${artUrl(r.art) || PLACEHOLDER}" alt=""></div>`);
  $('#sheet').classList.add('full');
  bigArt({ artist: r.artist, album: r.title }).then((u) => { const im = $('.artview img'); if (u && im) im.src = artUrl(u); });
}

// Echo Show style: drift into Immersive View when nobody has touched the screen for a while.
let idleTimer;
function idleReset() {
  clearTimeout(idleTimer);
  const mins = Number(localStorage.getItem('mb.idle') || 0);
  if (!mins) return;
  idleTimer = setTimeout(() => {
    const g = activeGroup();
    if (g?.now?.state === 'PLAYING' && $('#sheet').hidden) openImmersive();
    else idleReset();
  }, mins * 60000);
}
['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => { if (!immersiveOpen()) idleReset(); }, { passive: true }));

async function openNowInfo() {
  const g = activeGroup();
  const n = g?.now || {};
  if (!n.artist) return toast('Nothing with artist details is playing');
  openSheet(`<div class="menu"><div class="menu-title">${esc(n.title)}<button type="button" class="icon-btn" data-close="1">${ic('close')}</button><div class="t2">${esc([n.artist, n.album].filter(Boolean).join(' · '))}</div></div><div id="nowinfo"><div class="hint">Loading…</div></div></div>`);
  const [al, ar] = await Promise.all([
    n.album ? api(`/api/info/album?artist=${encodeURIComponent(n.artist)}&album=${encodeURIComponent(n.album)}`).catch(() => ({})) : {},
    api(`/api/info/artist?artist=${encodeURIComponent(n.artist)}`).catch(() => ({})),
  ]);
  const box = $('#nowinfo');
  if (!box) return;
  box.innerHTML = (n.album ? aboutHtml(`About ${n.album}`, al.bio, { ...al, stats: stats(al) }) : '')
    + aboutHtml(`About ${n.artist}`, ar.bio, { ...ar, stats: stats(ar) })
    + (ar.similar?.length ? `<div class="section-head">Similar artists</div><div class="tags">${ar.similar.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : '')
    || '<div class="hint">No information found for this artist.</div>';
}

// ---------------- sheet & settings ----------------
let sheetHandler = null;
function openSheet(html, onPick) {
  $('#sheet-body').innerHTML = html;
  $('#sheet').hidden = false;
  sheetHandler = onPick;
}
function closeSheet() { $('#sheet').hidden = true; $('#sheet').classList.remove('full'); $('#sheet-body').onclick = null; sheetHandler = null; }
$('#sheet').addEventListener('click', (e) => {
  if (e.target.classList.contains('sheet-backdrop') || e.target.closest('[data-close]')) return closeSheet();
  const more = e.target.closest('[data-more-text]');
  if (more) { const bio = more.previousElementSibling; bio.classList.toggle('clamp'); more.textContent = bio.classList.contains('clamp') ? 'Read more' : 'Show less'; return; }
  const m = e.target.closest('[data-m]');
  if (m && sheetHandler) { const h = sheetHandler; closeSheet(); h(m.dataset.m); }
});

// Apple's MusicKit JS does the sign-in in Apple's own window; MusicBox only
// receives the resulting Music User Token and keeps it on the server.
function loadMusicKit() {
  if (window.MusicKit) return Promise.resolve(window.MusicKit);
  return new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
    sc.async = true;
    sc.onerror = () => reject(new Error("Couldn't load Apple's sign-in. Check this screen is online."));
    document.addEventListener('musickitloaded', () => resolve(window.MusicKit), { once: true });
    document.head.appendChild(sc);
    setTimeout(() => (window.MusicKit ? resolve(window.MusicKit) : reject(new Error("Apple's sign-in didn't load"))), 20000);
  });
}
async function appleSignIn() {
  const { token } = await api('/api/applelib/devtoken');
  const MK = await loadMusicKit();
  await MK.configure({ developerToken: token, app: { name: 'MusicBox', build: '1.0' } });
  const userToken = await MK.getInstance().authorize();
  if (!userToken) throw new Error('Apple Music sign-in was cancelled');
  await api('/api/applelib/token', { token: userToken });
}

async function openSettings() {
  const s = await api('/api/settings').catch((e) => ({ error: e.message }));
  openSheet(`<form class="settings" id="settings">
    <div class="menu-title">Settings<button type="button" class="icon-btn" data-close="1">${ic('close')}</button></div>
    <h4>Jellyfin</h4>
    <label>Server address<input name="jellyfinUrl" placeholder="http://192.168.0.50:8096" value="${esc(s.jellyfinUrl)}"></label>
    <p class="small muted">Use the LAN address. The speakers stream from it directly, so not localhost.</p>
    <label>API key<input name="jellyfinApiKey" placeholder="Dashboard › API Keys › +" value="${esc(s.jellyfinApiKey)}"></label>
    <label>User (optional)<input name="jellyfinUser" placeholder="Your Jellyfin user name" value="${esc(s.jellyfinUser)}"></label>
    <label>Quality<select name="jellyfinQuality">
      ${[['auto', 'Original when the speakers can play it, otherwise CD-quality FLAC/MP3'], ['flac', 'Always lossless (FLAC, CD quality)'], ['mp3', 'Always MP3 320k (lightest on Wi-Fi)']].map(([v, l]) => `<option value="${v}" ${s.jellyfinQuality === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select></label>
    <button type="button" class="btn ghost" id="jftest">Test Jellyfin</button> <span id="jfres" class="small"></span>
    <h4>Apple Music</h4>
    <label>Store country<input name="appleCountry" maxlength="2" value="${esc(s.appleCountry)}"></label>
    <label>Sonos account number (sn)<input name="appleSn" placeholder="${s.appleAccount?.sn ? `Detected: ${esc(s.appleAccount.sn)}` : 'Auto-detect'}" value="${esc(s.appleSn)}"></label>
    <p class="small muted">${s.appleAccount?.sn ? `Detected from your Sonos favourites or playlists (sn=${esc(s.appleAccount.sn)}).` : 'Found automatically the first time you play from Apple Music, from your Sonos favourites or saved Sonos playlists.'}</p>
    <h4>Your Apple Music library</h4>
    <div class="small">${s.appleLibrary?.signedIn ? 'Signed in. Your playlists and albums are in the Apple Music tab.' : s.appleLibrary?.configured ? 'MusicKit key saved. Now sign in with your Apple ID.' : 'Add your MusicKit key from developer.apple.com, then sign in.'}</div>
    <label>Team ID<input name="appleTeamId" placeholder="10 characters, from Membership details" value="${esc(s.appleTeamId)}"></label>
    <label>Key ID<input name="appleKeyId" placeholder="10 characters, from Keys" value="${esc(s.appleKeyId)}"></label>
    <label>MusicKit key (.p8 file contents)<textarea name="appleKey" rows="3" placeholder="${s.appleKey ? 'Key saved. Paste a new one to replace it.' : '-----BEGIN PRIVATE KEY----- …'}"></textarea></label>
    <div class="row-btns">
      ${s.appleLibrary?.signedIn ? '<button type="button" class="btn ghost" id="am-signout">Sign out of Apple Music</button>' : `<button type="button" class="btn ghost" id="am-signin" ${s.appleLibrary?.configured ? '' : 'disabled'}>Sign in with Apple Music</button>`}
    </div>
    <p class="small muted">The key stays on your MusicBox server. Sonos still plays through the Apple Music account linked in the Sonos app; songs you uploaded yourself that aren't in Apple's catalogue are skipped. MusicBox has no login of its own, so anyone on your home network can browse and play your library.</p>
    <h4>Spotify</h4>
    <div class="small">${s.spotify?.signedIn ? `Signed in${s.spotify.user ? ` as <b>${esc(s.spotify.user)}</b>` : ''}${s.spotify.product && s.spotify.product !== 'premium' ? ` (Spotify ${esc(s.spotify.product)}: Spotify needs Premium for this)` : ''}. Your playlists and albums are in the Spotify tab.` : s.spotify?.configured ? 'Client ID saved. Now sign in with Spotify.' : 'Create a free app at developer.spotify.com, then paste its Client ID here.'}</div>
    <label>Spotify Client ID<input name="spotifyClientId" placeholder="32 characters, from your app's Settings" value="${esc(s.spotifyClientId)}"></label>
    <p class="small muted">In your Spotify app, add this Redirect URI: <b>${esc(`${(s.publicUrl || location.origin).replace(/\/+$/, '')}/api/spotify/callback`)}</b></p>
    <div class="row-btns">
      ${s.spotify?.signedIn ? '<button type="button" class="btn ghost" id="sp-signout">Sign out of Spotify</button>' : '<button type="button" class="btn ghost" id="sp-signin">Sign in with Spotify</button>'}
    </div>
    <p class="small muted">${s.spotifyAccount?.sn ? `Sonos plays it through the Spotify account linked in the Sonos app (sn=${esc(s.spotifyAccount.sn)}).` : 'Sonos plays it through the Spotify account linked in the Sonos app. MusicBox finds that link from a Spotify favourite, saved Sonos playlist or queue.'}</p>
    <h4>Alexa</h4>
    <div class="small">${s.alexa?.configured ? `Alexa skill connected. Say "Alexa, ask MusicBox to play Rumours".` : 'Play your Jellyfin music on Echo and Alexa devices by voice.'}</div>
    <label>Public address<input name="publicUrl" placeholder="https://music.russellbridge.co.uk" value="${esc(s.publicUrl)}"></label>
    <label>Alexa skill ID<input name="alexaSkillId" placeholder="amzn1.ask.skill.…" value="${esc(s.alexaSkillId)}"></label>
    ${s.alexa?.endpoint ? `<p class="small muted">Skill endpoint: <b>${esc(s.alexa.endpoint)}</b> (certificate: "My development endpoint is a sub-domain of a domain that has a wildcard certificate from a certificate authority").</p>` : ''}
    <h4>Alexa speakers in Rooms</h4>
    <div id="echo-status">${echoStatus(s.echo)}</div>
    <p class="small muted">Signing in lists your Echos next to the Sonos rooms. Amazon has no official way to do this, so MusicBox signs in the way the Alexa app does; Amazon may ask you to sign in again now and then. Sign in at home, on a computer without the Alexa app. What you type goes through MusicBox over your home network to Amazon; MusicBox keeps the sign-in, not your password.</p>
    <h4>Last.fm scrobbling</h4>
    <div id="lfm-status" class="small">${lfmStatus(s.lastfm)}</div>
    <label>API key<input name="lastfmApiKey" placeholder="From last.fm/api/account/create" value="${esc(s.lastfmApiKey)}"></label>
    <label>Shared secret<input name="lastfmSecret" value="${esc(s.lastfmSecret)}"></label>
    <div class="row-btns">
      ${s.lastfm?.connected ? '<button type="button" class="btn ghost" id="lfm-disconnect">Disconnect</button>' : '<button type="button" class="btn ghost" id="lfm-connect">Connect Last.fm account</button>'}
      ${s.lastfm?.queued ? '<button type="button" class="btn ghost" id="lfm-flush">Send waiting scrobbles now</button>' : ''}
    </div>
    <label class="check"><input type="checkbox" name="lastfmEnabled" value="true" ${s.lastfmEnabled !== 'false' ? 'checked' : ''}> Scrobble everything played on any room</label>
    <label class="check"><input type="checkbox" name="lastfmRadio" value="true" ${s.lastfmRadio === 'true' ? 'checked' : ''}> Also scrobble radio stations</label>
    <p class="small muted">Scrobbling runs on the server, so it carries on with every screen closed. If Last.fm can't be reached, scrobbles wait on the server and are sent later (up to 2 weeks).</p>
    <h4>This screen</h4>
    <label>Immersive View when idle<select id="idle">${[[0, 'Off'], [1, 'After 1 minute'], [2, 'After 2 minutes'], [5, 'After 5 minutes'], [10, 'After 10 minutes']].map(([v, l]) => `<option value="${v}" ${Number(localStorage.getItem('mb.idle') || 0) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <p class="small muted">Shows big album art while music plays and nobody touches the screen. Good for the Echo Show.</p>
    <h4>Sonos</h4>
    <label>Speaker IPs (optional, comma separated)<input name="sonosHosts" placeholder="192.168.0.201, 192.168.0.4" value="${esc(s.sonosHosts)}"></label>
    <p class="small muted">Found ${(s.speakers || []).length} speakers: ${(s.speakers || []).map((p) => `${esc(p.name)} (${esc(p.host)})`).join(', ') || 'none yet'}</p>
    <label>App title<input name="title" value="${esc(s.title)}"></label>
    <div class="row-btns"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" id="rediscover">Search for speakers</button></div>
  </form>`);
  const formData = () => {
    const data = Object.fromEntries(new FormData($('#settings')));
    data.lastfmEnabled = data.lastfmEnabled ? 'true' : 'false';
    data.lastfmRadio = data.lastfmRadio ? 'true' : 'false';
    return data;
  };
  $('#idle').addEventListener('change', (e) => { localStorage.setItem('mb.idle', e.target.value); idleReset(); });
  $('#lfm-connect')?.addEventListener('click', async () => {
    try {
      await api('/api/settings', formData());
      const r = await api('/api/lastfm/connect', {});
      window.open(r.url, '_blank');
      $('#lfm-status').innerHTML = `<p>1. Approve MusicBox on the Last.fm page that just opened (<a href="${esc(r.url)}" target="_blank" rel="noopener">open it again</a>).</p><p>2. Then come back and tap <button type="button" class="btn" id="lfm-finish">I've approved it</button></p>`;
      $('#lfm-finish').addEventListener('click', async () => {
        try { const f = await api('/api/lastfm/finish', {}); toast(`Scrobbling as ${f.user}`); openSettings(); } catch (err) { toast(err.message, true); }
      });
    } catch (err) { toast(err.message, true); }
  });
  $('#am-signin')?.addEventListener('click', () => guard(appleSignIn().then(() => { S.cache.clear(); toast('Signed in to Apple Music'); openSettings(); })));
  $('#am-signout')?.addEventListener('click', () => guard(api('/api/applelib/signout', {}).then(() => { S.cache.clear(); openSettings(); })));
  $('#sp-signin')?.addEventListener('click', () => guard((async () => {
    await api('/api/settings', formData());
    const r = await api('/api/spotify/login', { origin: location.origin });
    location.href = r.url;
  })()));
  $('#sp-signout')?.addEventListener('click', () => guard(api('/api/spotify/signout', {}).then(() => { S.cache.clear(); openSettings(); })));
  $('#echo-status').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-echo]');
    if (!b) return;
    b.disabled = true;
    try {
      const st = await api(`/api/echo/${b.dataset.echo}`, {});
      if (st.loginUrl) window.open(st.loginUrl, '_blank');
      showEcho(st);
    } catch (err) { toast(err.message, true); showEcho(await api('/api/echo').catch(() => null)); }
  });
  showEcho(s.echo);
  $('#lfm-disconnect')?.addEventListener('click', () => guard(api('/api/lastfm/disconnect', {}).then(openSettings)));
  $('#lfm-flush')?.addEventListener('click', () => guard(api('/api/lastfm/flush', {}).then((st) => { $('#lfm-status').innerHTML = lfmStatus(st); })));
  $('#settings').addEventListener('submit', (e) => {
    e.preventDefault();
    const data = formData();
    guard(api('/api/settings', data).then(() => { S.cache.clear(); closeSheet(); toast('Saved'); if (S.view === 'browse') renderBrowse(); }));
  });
  $('#jftest').addEventListener('click', async () => {
    const data = Object.fromEntries(new FormData($('#settings')));
    $('#jfres').textContent = 'Testing…';
    try {
      await api('/api/settings', data);
      const r = await api('/api/jellyfin/test', {});
      $('#jfres').textContent = `✓ Connected to ${r.server} (${r.version})`;
      S.cache.clear();
    } catch (err) { $('#jfres').textContent = `✗ ${err.message}`; }
  });
  $('#rediscover').addEventListener('click', () => guard(api('/api/rediscover', {}).then(() => toast('Speaker search done'))));
}
window.openSettings = openSettings;

// While a sign-in is under way, keep asking until it has finished.
function showEcho(st) {
  const el = $('#echo-status');
  if (!el || !st) return;
  const html = echoStatus(st);
  if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
  if (st.state === 'signing-in' || st.state === 'connecting' || (st.signedIn && !st.speakers.length)) {
    setTimeout(async () => { if ($('#echo-status') === el) showEcho(await api('/api/echo').catch(() => st)); }, 3000);
  }
}
function echoStatus(st) {
  if (!st) return '';
  if (st.signedIn) return `<div class="small">✓ Signed in to Amazon. ${st.speakers.length ? `Speakers: ${st.speakers.map((x) => `${esc(x.name)}${x.online ? '' : ' (offline)'}`).join(', ')}` : 'Looking for speakers…'}</div><div class="row-btns"><button type="button" class="btn ghost" data-echo="signout">Sign out of Amazon</button></div>`;
  if (st.state === 'connecting') return '<div class="small">Connecting to Amazon…</div>';
  if (st.state === 'signing-in') return `<div class="small">Sign in on the page that just opened, or <a href="${esc(st.loginUrl)}" target="_blank" rel="noopener">open it here</a>. It only works on your home network, for 10 minutes.</div><div class="row-btns"><button type="button" class="btn ghost" data-echo="signout">Cancel</button></div>`;
  return `${st.error ? `<div class="small err-text">${esc(st.error)}</div>` : ''}<div class="row-btns"><button type="button" class="btn ghost" data-echo="signin">Sign in to Amazon</button></div>`;
}

function lfmStatus(l) {
  if (!l) return '';
  if (!l.connected) return '<span class="muted">Not connected.</span>';
  const parts = [`✓ Connected as <b>${esc(l.user)}</b>${l.enabled ? '' : ' (paused)'}`];
  if (l.lastScrobble) parts.push(`Last scrobble: ${esc(l.lastScrobble.artist)} – ${esc(l.lastScrobble.track)}`);
  if (l.queued) parts.push(`${l.queued} waiting to send`);
  if (l.lastError) parts.push(`<span class="err-text">${esc(l.lastError)}</span>`);
  return parts.join('<br>');
}

// ---------------- boot ----------------
function tickClock() {
  $('#clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function init() {
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  $('#btn-settings').addEventListener('click', openSettings);
  $('#mini').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const g = activeGroup();
    if (b.dataset.act === 'open') return setView('now');
    guard(api('/api/transport', { group: g.id, action: b.dataset.act }));
  });
  bindNow(); bindRooms(); bindQueue(); bindBrowse(); bindStats();
  window.matchMedia('(min-width: 900px)').addEventListener('change', () => { if (S.view === 'now' && wide()) setView('browse'); renderMini(); });
  // Back from Spotify's sign-in page.
  const back = new URLSearchParams(location.search);
  if (back.has('spotify') || back.has('spotify_error')) {
    history.replaceState(null, '', '/');
    S.source = 'spotify'; localStorage.setItem('mb.source', 'spotify');
    setTimeout(() => (back.has('spotify_error') ? toast(back.get('spotify_error'), true) : toast('Signed in to Spotify')), 300);
    setView('browse');
  } else setView(wide() ? 'browse' : 'now');
  tickClock(); setInterval(tickClock, 10000);
  connect();
  idleReset();
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
init();
