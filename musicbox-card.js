/*
 * MusicBox card for Home Assistant
 * Browse Apple Music / Jellyfin / your library through Music Assistant,
 * pick Sonos speakers, and see what's playing with full album art.
 *
 * Works in any Lovelace dashboard: Echo Show 15, iPad, iPhone (Companion app).
 * No build step, no dependencies. Drop into /config/www and add as a resource.
 */

const MB_VERSION = "1.1.0";
const FEATURE_GROUPING = 524288; // MediaPlayerEntityFeature.GROUPING

const DEFAULT_SOURCES = [
  { name: "All" },
  { name: "Apple Music", prefix: "apple_music" },
  { name: "Jellyfin", prefix: "jellyfin" },
  { name: "Library", prefix: "library" },
];

const LIBRARY_TYPES = [
  { id: "album", label: "Albums" },
  { id: "playlist", label: "Playlists" },
  { id: "artist", label: "Artists" },
  { id: "track", label: "Tracks" },
  { id: "radio", label: "Radio" },
];

const LIBRARY_ORDER = [
  { id: "timestamp_added_desc", label: "Recently added" },
  { id: "last_played_desc", label: "Recently played" },
  { id: "play_count_desc", label: "Most played" },
  { id: "sort_name", label: "A to Z" },
  { id: "random", label: "Shuffle" },
];

const PROVIDER_LABELS = {
  library: "Library",
  apple_music: "Apple Music",
  jellyfin: "Jellyfin",
  spotify: "Spotify",
  tidal: "Tidal",
  qobuz: "Qobuz",
  deezer: "Deezer",
  ytmusic: "YouTube Music",
  bbc_sounds: "BBC Sounds",
  tunein: "TuneIn",
  radiobrowser: "Radio",
  filesystem_local: "Files",
  filesystem_smb: "Files",
  plex: "Plex",
  subsonic: "Subsonic",
};

const ICONS = {
  play: "M8 5v14l11-7z",
  pause: "M6 19h4V5H6v14zm8-14v14h4V5h-4z",
  next: "M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z",
  prev: "M6 6h2v12H6zm3.5 6l8.5 6V6z",
  shuffle:
    "M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z",
  repeat: "M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z",
  repeatOne:
    "M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4zm-4-2V9h-1l-2 1v1h1.5v4H13z",
  speaker:
    "M17 2H7c-1.1 0-2 .9-2 2v16c0 1.1.9 1.99 2 1.99L17 22c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-5 2c1.1 0 2 .9 2 2s-.9 2-2 2a2 2 0 1 1 0-4zm0 16c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  volume:
    "M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z",
  mute: "M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z",
  search:
    "M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z",
  library:
    "M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-2 5h-3v5.5a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1 2.5-2.5c.57 0 1.08.19 1.5.51V5h4v2z",
  queue:
    "M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18A3 3 0 0 0 16 14a3 3 0 1 0 3 3V8h3V6h-5z",
  nowPlaying:
    "M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z",
  back: "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
  close: "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
  check: "M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z",
  radio:
    "M3.24 6.15C2.51 6.43 2 7.17 2 8v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8c0-1.11-.89-2-2-2H8.3l8.26-3.34L15.88 1 3.24 6.15zM7 20a3 3 0 1 1 0-6 3 3 0 0 1 0 6zm13-8h-2v-2h-2v2H4V8h16v4z",
};

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function icon(name, cls = "") {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
}

function fmtTime(seconds) {
  if (seconds == null || isNaN(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

function providerOf(uri) {
  if (!uri) return "";
  const scheme = String(uri).split("://")[0];
  return scheme.split("--")[0];
}

function providerLabel(uri) {
  const p = providerOf(uri);
  return PROVIDER_LABELS[p] || p.replace(/_/g, " ");
}

function safeImageUrl(url) {
  if (!url) return "";
  const u = String(url);
  if (u.startsWith("https://") || u.startsWith("http://") || u.startsWith("/") || u.startsWith("data:image/")) return u;
  return "";
}

const PLACEHOLDER_ART =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b2f3a"/><stop offset="1" stop-color="#14161c"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><path d="M50 22v32.6A10 10 0 1 0 56 64V36h12V22H50z" fill="#4a5060"/></svg>`
  );

class MusicBoxCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._built = false;
    this._tab = "library";
    this._mobileTab = "now";
    this._source = 0;
    this._libType = "album";
    this._libOrder = "timestamp_added_desc";
    this._libItems = [];
    this._libOffset = 0;
    this._libDone = false;
    this._libLoading = false;
    this._searchTerm = "";
    this._searchResults = null;
    this._searchType = "all";
    this._queue = null;
    this._sheetItem = null;
    this._dragging = new Set();
    this._lastSig = "";
    this._focus = null;
  }

  static getStubConfig() {
    return { type: "custom:musicbox-card" };
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    this._config = {
      title: "MusicBox",
      sources: DEFAULT_SOURCES,
      height: null,
      ...config,
    };
    this._storeKey = `musicbox.selected.${this._config.id || "default"}`;
    try {
      this._selected = JSON.parse(localStorage.getItem(this._storeKey) || "[]");
    } catch (e) {
      this._selected = [];
    }
    if (!Array.isArray(this._selected)) this._selected = [];
    if (this._built) this._applyHeight();
  }

  getCardSize() {
    return 12;
  }

  getGridOptions() {
    return { columns: "full", rows: "auto" };
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._built) {
      this._build();
      this._built = true;
      this._resolveEntry().then(() => this._loadLibrary(true));
    }
    this._applyTheme();
    const sig = this._stateSignature();
    if (sig !== this._lastSig) {
      this._lastSig = sig;
      this._renderSpeakers();
      this._renderNowPlaying();
    }
  }

  connectedCallback() {
    this._tick = setInterval(() => this._updateProgress(), 1000);
    if (this._built) this._renderNowPlaying();
  }

  disconnectedCallback() {
    clearInterval(this._tick);
    if (this._ro) this._ro.disconnect();
  }

  /* ---------------------------------------------------------------- data */

  async _resolveEntry() {
    if (this._config.config_entry_id) {
      this._entryId = this._config.config_entry_id;
      return;
    }
    try {
      const entries = await this._hass.callWS({ type: "config_entries/get", domain: "music_assistant" });
      const loaded = entries.find((e) => e.state === "loaded") || entries[0];
      if (loaded) this._entryId = loaded.entry_id;
    } catch (e) {
      /* non-admin users can't list config entries; config_entry_id must then be set */
    }
    if (!this._entryId) this._toast("Set config_entry_id in the card config (Music Assistant not found)");
  }

  async _service(domain, service, data = {}, target = undefined, returnResponse = false) {
    const msg = { type: "call_service", domain, service, service_data: data };
    if (target) msg.target = target;
    if (returnResponse) msg.return_response = true;
    const res = await this._hass.callWS(msg);
    return returnResponse ? res.response : res;
  }

  _speakerList() {
    const states = this._hass.states;
    let list;
    if (Array.isArray(this._config.speakers) && this._config.speakers.length) {
      list = this._config.speakers.map((s) => (typeof s === "string" ? { entity: s } : s));
    } else {
      list = Object.keys(states)
        .filter((id) => id.startsWith("media_player.") && states[id].attributes.mass_player_type)
        .map((id) => ({ entity: id }));
    }
    // `entity` may be a list: the first one that is online is used (e.g. AirPlay first, DLNA as fallback).
    list = list.map((s) => {
      if (!Array.isArray(s.entity)) return s;
      const ok = (e) => states[e] && !["unavailable", "unknown"].includes(states[e].state);
      return { ...s, entity: s.entity.find(ok) || s.entity.find((e) => states[e]) || s.entity[0] };
    });
    return list
      .filter((s) => states[s.entity])
      .map((s) => {
        const st = states[s.entity];
        return {
          entity: s.entity,
          name: s.name || st.attributes.friendly_name || s.entity,
          state: st.state,
          st,
          available: st.state !== "unavailable" && st.state !== "unknown",
        };
      })
      .filter((s) => s.available || (this._config.speakers && this._config.show_unavailable));
  }

  _stateSignature() {
    if (!this._hass) return "";
    return this._speakerList()
      .map((s) => {
        const a = s.st.attributes;
        return [
          s.entity, s.state, a.media_title, a.media_artist, a.entity_picture, a.volume_level,
          a.is_volume_muted, a.media_position, a.shuffle, a.repeat, (a.group_members || []).join(","),
        ].join("|");
      })
      .join("~") + "#" + this._selected.join(",") + "#" + this._focus;
  }

  _selectedAvailable() {
    const avail = new Set(this._speakerList().filter((s) => s.available).map((s) => s.entity));
    return this._selected.filter((e) => avail.has(e));
  }

  /** The speaker whose state drives the Now Playing panel. */
  _activeEntity() {
    const speakers = this._speakerList();
    const ids = speakers.map((s) => s.entity);
    if (this._focus && ids.includes(this._focus)) return this._focus;
    const sel = this._selectedAvailable();
    const playing = (list) => list.find((e) => this._hass.states[e]?.state === "playing");
    return playing(sel) || sel[0] || playing(ids) || speakers.find((s) => s.state === "paused")?.entity || null;
  }

  /* --------------------------------------------------------------- build */

  _build() {
    this.shadowRoot.innerHTML = `
      <style>${STYLES}</style>
      <ha-card>
        <div class="bg"><div class="bg-img"></div></div>
        ${this._config.header === false ? "" : `<header class="mb-head">
          ${this._config.back_path ? `<button class="back" data-act="back" title="Back">${icon("back")}</button>` : ""}
          <div class="mb-title">${esc(this._config.title)}</div>
          <div class="mb-clock"></div>
        </header>`}
        <div class="shell">
          <section class="pane now" data-pane="now">
            <div class="np"></div>
            <div class="speakers-wrap">
              <div class="section-head">
                <span>Speakers</span>
                <span class="actions">
                  <button class="link" data-act="sel-none">Clear</button>
                </span>
              </div>
              <div class="speakers"></div>
            </div>
          </section>
          <section class="pane browse" data-pane="browse">
            <div class="tabs">
              <button data-tab="library">${icon("library")}<span>Library</span></button>
              ${this._config.sources
                .map((src, i) => (src.prefix && src.prefix !== "library" && src.tab !== false
                  ? `<button data-tab="src-${i}">${icon("nowPlaying")}<span>${esc(src.name)}</span></button>` : ""))
                .join("")}
              <button data-tab="search">${icon("search")}<span>Search</span></button>
              <button data-tab="queue">${icon("queue")}<span>Queue</span></button>
              <button data-tab="speakers">${icon("speaker")}<span>Speakers</span></button>
            </div>
            <div class="tab-body"></div>
          </section>
        </div>
        <nav class="mobile-nav">
          <button data-mtab="now">${icon("nowPlaying")}<span>Playing</span></button>
          <button data-mtab="browse">${icon("library")}<span>Browse</span></button>
          <button data-mtab="speakers">${icon("speaker")}<span>Speakers</span></button>
        </nav>
        <div class="sheet-backdrop"></div>
        <div class="sheet"></div>
        <div class="toast"></div>
      </ha-card>`;

    const root = this.shadowRoot;
    this._card = root.querySelector("ha-card");
    root.addEventListener("click", (ev) => this._onClick(ev));
    root.addEventListener("input", (ev) => this._onInput(ev));
    root.addEventListener("change", (ev) => this._onChange(ev));
    root.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && ev.target.classList?.contains("search-input")) this._runSearch();
    });
    root.addEventListener("pointerdown", (ev) => {
      if (ev.target.matches?.("input[type=range]")) this._dragging.add(ev.target.dataset.entity || "seek");
    });
    root.addEventListener("pointerup", (ev) => {
      if (ev.target.matches?.("input[type=range]")) this._dragging.delete(ev.target.dataset.entity || "seek");
    });

    this._ro = new ResizeObserver((entries) => {
      const w = entries[0].contentRect.width;
      this._card.classList.toggle("wide", w >= 820);
      this._card.classList.toggle("xwide", w >= 1200);
    });
    this._ro.observe(this);
    this._applyHeight();
    this._setMobileTab(this._mobileTab);
    this._renderTab();
  }

  /** style: aura matches the Aura domu dashboard (neumorphic, light/dark like Aura). */
  _applyTheme() {
    if (!this._card) return;
    const aura = this._config.style === "aura";
    this._card.classList.toggle("aura", aura);
    if (!aura) return;
    const mode = this._config.theme || "auto";
    let dark;
    if (mode === "dark") dark = true;
    else if (mode === "light") dark = false;
    else if (mode === "ha") dark = !!this._hass.themes?.darkMode;
    else {
      // Aura's automatic theme: light from sunrise, dark after sunset.
      const sun = this._hass.states["sun.sun"];
      dark = sun ? sun.state === "below_horizon" : !!this._hass.themes?.darkMode;
    }
    this._card.dataset.theme = dark ? "dark" : "light";
  }

  _applyHeight() {
    const h = this._config.height;
    if (h) this.style.setProperty("--mb-height", typeof h === "number" ? `${h}px` : h);
    else this.style.removeProperty("--mb-height");
  }

  _setMobileTab(tab) {
    this._mobileTab = tab;
    this._card.dataset.view = tab;
    this.shadowRoot.querySelectorAll("[data-mtab]").forEach((b) => b.classList.toggle("on", b.dataset.mtab === tab));
  }

  /* -------------------------------------------------------- now playing */

  _renderNowPlaying() {
    const el = this.shadowRoot.querySelector(".np");
    if (!el) return;
    const entity = this._activeEntity();
    const st = entity && this._hass.states[entity];
    const bg = this.shadowRoot.querySelector(".bg-img");

    if (!st) {
      el.innerHTML = `
        <div class="np-art"><img src="${PLACEHOLDER_ART}" alt=""></div>
        <div class="np-meta"><div class="np-title">Nothing playing</div>
        <div class="np-sub">Pick a speaker, then choose some music.</div></div>`;
      bg.style.backgroundImage = "";
      return;
    }

    const a = st.attributes;
    const art = this._artUrl(a);
    const playing = st.state === "playing";
    const sel = this._selectedAvailable();
    const targetNames = (sel.length ? sel : [entity])
      .map((e) => this._nameOf(e))
      .join(", ");

    el.innerHTML = `
      <div class="np-art"><img src="${esc(art || PLACEHOLDER_ART)}" alt="Album art"></div>
      <div class="np-meta">
        <div class="np-title">${esc(a.media_title || (playing ? "Playing" : "Nothing playing"))}</div>
        <div class="np-sub">${esc(a.media_artist || "")}</div>
        <div class="np-album">${esc(a.media_album_name || "")}</div>
      </div>
      <div class="np-progress">
        <span class="t-pos">0:00</span>
        <input type="range" class="seek" min="0" max="${Math.max(1, Math.floor(a.media_duration || 0))}" step="1" value="0" ${a.media_duration ? "" : "disabled"}>
        <span class="t-dur">${a.media_duration ? fmtTime(a.media_duration) : ""}</span>
      </div>
      <div class="np-controls">
        <button class="ctl small ${a.shuffle ? "on" : ""}" data-act="shuffle" title="Shuffle">${icon("shuffle")}</button>
        <button class="ctl" data-act="prev" title="Previous">${icon("prev")}</button>
        <button class="ctl big" data-act="playpause" title="Play/Pause">${icon(playing ? "pause" : "play")}</button>
        <button class="ctl" data-act="next" title="Next">${icon("next")}</button>
        <button class="ctl small ${a.repeat && a.repeat !== "off" ? "on" : ""}" data-act="repeat" title="Repeat">${icon(a.repeat === "one" ? "repeatOne" : "repeat")}</button>
      </div>
      <button class="np-target" data-act="goto-speakers" title="Choose speakers">${icon("speaker", "tiny")}<span>${esc(targetNames)}</span></button>`;

    bg.style.backgroundImage = art ? `url("${encodeURI(art)}")` : "";
    this._updateProgress();
  }

  _artUrl(attrs) {
    const pic = attrs.entity_picture_local || attrs.entity_picture;
    if (!pic) return "";
    if (pic.startsWith("/")) return this._hass.hassUrl ? this._hass.hassUrl(pic) : pic;
    return safeImageUrl(pic);
  }

  _nameOf(entity) {
    const cfg = (this._config.speakers || []).find((s) => {
      const e = typeof s === "string" ? s : s.entity;
      return Array.isArray(e) ? e.includes(entity) : e === entity;
    });
    return (cfg && cfg.name) || this._hass.states[entity]?.attributes.friendly_name || entity;
  }

  _updateProgress() {
    const clock = this.shadowRoot.querySelector(".mb-clock");
    if (clock) {
      const now = new Date();
      clock.textContent = now.toLocaleTimeString(this._hass?.locale?.language || undefined, { hour: "2-digit", minute: "2-digit" });
    }
    if (!this._hass || this._dragging.has("seek")) return;
    const entity = this._activeEntity();
    const st = entity && this._hass.states[entity];
    const root = this.shadowRoot;
    const seek = root.querySelector(".seek");
    const pos = root.querySelector(".t-pos");
    if (!st || !seek || !pos) return;
    const a = st.attributes;
    let p = a.media_position || 0;
    if (st.state === "playing" && a.media_position_updated_at) {
      p += (Date.now() - new Date(a.media_position_updated_at).getTime()) / 1000;
    }
    if (a.media_duration) p = Math.min(p, a.media_duration);
    seek.value = String(Math.floor(p));
    pos.textContent = fmtTime(p);
    const pct = a.media_duration ? (p / a.media_duration) * 100 : 0;
    seek.style.setProperty("--pct", `${pct}%`);
  }

  /* ------------------------------------------------------------ speakers */

  _renderSpeakers() {
    const els = this.shadowRoot.querySelectorAll(".speakers");
    if (!els.length) return;
    const el = { set innerHTML(v) { els.forEach((e) => (e.innerHTML = v)); } };
    const speakers = this._speakerList();
    if (!speakers.length) {
      el.innerHTML = `<div class="empty">No Music Assistant players found. Add speakers in the card config.</div>`;
      return;
    }
    const active = this._activeEntity();
    el.innerHTML = speakers
      .map((s) => {
        const a = s.st.attributes;
        const on = this._selected.includes(s.entity);
        const vol = Math.round((a.volume_level || 0) * 100);
        const sub = !s.available
          ? "Unavailable"
          : s.state === "playing"
          ? `\u25b6 ${a.media_title || "Playing"}`
          : s.state === "paused"
          ? `Paused${a.media_title ? ` \u00b7 ${a.media_title}` : ""}`
          : "Idle";
        const dragging = this._dragging.has(s.entity);
        return `
        <div class="spk ${on ? "on" : ""} ${s.available ? "" : "off"} ${active === s.entity ? "focus" : ""}">
          <button class="spk-toggle" data-act="toggle-spk" data-entity="${esc(s.entity)}" ${s.available ? "" : "disabled"}>
            <span class="tick">${on ? icon("check") : icon("speaker")}</span>
            <span class="spk-text">
              <span class="spk-name">${esc(s.name)}</span>
              <span class="spk-sub">${esc(sub)}</span>
            </span>
          </button>
          <div class="spk-vol">
            <button class="ctl tiny-btn" data-act="mute" data-entity="${esc(s.entity)}" title="Mute">${icon(a.is_volume_muted ? "mute" : "volume")}</button>
            <input type="range" min="0" max="100" step="1" value="${dragging ? "" : vol}" data-entity="${esc(s.entity)}" class="vol" style="--pct:${vol}%" ${s.available ? "" : "disabled"}>
            <span class="vol-n">${vol}</span>
          </div>
        </div>`;
      })
      .join("");
  }

  _toggleSpeaker(entity) {
    const i = this._selected.indexOf(entity);
    if (i >= 0) {
      this._selected.splice(i, 1);
      // If this speaker was grouped under the leader, take it out of the group.
      const st = this._hass.states[entity];
      if (st && (st.attributes.group_members || []).length > 1) {
        this._service("media_player", "unjoin", {}, { entity_id: entity }).catch(() => {});
      }
    } else {
      this._selected.push(entity);
    }
    this._focus = null;
    localStorage.setItem(this._storeKey, JSON.stringify(this._selected));
    this._lastSig = "";
    this._renderSpeakers();
    this._renderNowPlaying();
  }

  /* ---------------------------------------------------------------- tabs */

  _renderTab() {
    const root = this.shadowRoot;
    root.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === this._tab));
    const body = root.querySelector(".tab-body");
    if (this._tab === "library") body.innerHTML = this._libraryHtml();
    else if (this._tab === "search") {
      this._source = 0;
      body.innerHTML = this._searchHtml(false);
    } else if (this._tab.startsWith("src-")) {
      this._source = Number(this._tab.slice(4));
      body.innerHTML = this._searchHtml(true);
      if (!this._playlists) this._loadPlaylists();
    }
    else if (this._tab === "speakers") {
      body.innerHTML = `<div class="speakers-wrap"><div class="section-head"><span>Choose where to play</span>
        <span class="actions"><button class="link" data-act="sel-none">Clear</button></span></div><div class="speakers"></div></div>`;
      this._renderSpeakers();
    } else body.innerHTML = this._queueHtml();
    if (this._tab === "search" || this._tab.startsWith("src-")) {
      const input = root.querySelector(".search-input");
      if (input && !this._searchResults) setTimeout(() => input.focus(), 50);
    }
  }

  _sourceChips() {
    return `<div class="chips">${this._config.sources
      .map((s, i) => `<button class="chip ${i === this._source ? "on" : ""}" data-act="source" data-i="${i}">${esc(s.name)}</button>`)
      .join("")}</div>`;
  }

  _filterBySource(items) {
    const src = this._config.sources[this._source];
    if (!src || !src.prefix) return items;
    return items.filter((it) => providerOf(it.uri) === src.prefix);
  }

  _libraryHtml() {
    const types = LIBRARY_TYPES.map(
      (t) => `<button class="chip ${t.id === this._libType ? "on" : ""}" data-act="libtype" data-type="${t.id}">${t.label}</button>`
    ).join("");
    const orders = LIBRARY_ORDER.map(
      (o) => `<option value="${o.id}" ${o.id === this._libOrder ? "selected" : ""}>${o.label}</option>`
    ).join("");
    const grid = this._gridHtml(this._libItems);
    return `
      <div class="toolbar">
        <div class="chips">${types}</div>
        <select class="order">${orders}</select>
      </div>
      <div class="scroll lib-scroll">
        ${grid || (this._libLoading ? "" : `<div class="empty">Nothing here yet.</div>`)}
        ${this._libLoading ? `<div class="loading">Loading\u2026</div>` : ""}
        ${!this._libDone && !this._libLoading && this._libItems.length ? `<button class="more" data-act="more">Load more</button>` : ""}
      </div>`;
  }

  async _loadPlaylists() {
    if (!this._entryId || this._playlistsLoading) return;
    this._playlistsLoading = true;
    try {
      const res = await this._service(
        "music_assistant", "get_library",
        { config_entry_id: this._entryId, media_type: "playlist", limit: 48, order_by: "last_played_desc" },
        undefined, true
      );
      this._playlists = res?.items || [];
    } catch (e) {
      this._playlists = [];
    } finally {
      this._playlistsLoading = false;
      if (this._tab.startsWith("src-")) this._renderTab();
    }
  }

  _searchHtml(scoped) {
    const srcName = this._config.sources[this._source]?.name || "";
    const kinds = [
      ["all", "Everything"], ["artists", "Artists"], ["albums", "Albums"], ["tracks", "Songs"], ["playlists", "Playlists"], ["radio", "Radio"],
    ];
    let results = "";
    if (this._searchLoading) results = `<div class="loading">Searching\u2026</div>`;
    else if (scoped && !this._searchResults) {
      results = `<div class="hint">Search ${esc(srcName)} for any artist, album, song or playlist.</div>` +
        (this._playlists && this._playlists.length ? `<h3>Your playlists</h3>${this._gridHtml(this._playlists, "pl")}` : "");
    } else if (this._searchResults) {
      const groups = [
        ["artists", "Artists"], ["albums", "Albums"], ["tracks", "Songs"], ["playlists", "Playlists"], ["radio", "Radio"],
      ].filter(([k]) => this._searchType === "all" || this._searchType === k);
      results = groups
        .map(([k, label]) => {
          const items = this._filterBySource(this._searchResults[k] || []);
          if (!items.length) return "";
          return `<h3>${label}</h3>${k === "tracks" ? this._listHtml(items) : this._gridHtml(items, k)}`;
        })
        .join("");
      if (!results) results = `<div class="empty">No results${this._config.sources[this._source]?.prefix ? ` in ${esc(this._config.sources[this._source].name)}` : ""}.</div>`;
    }
    return `
      <div class="toolbar">
        <div class="searchbox">${icon("search")}<input class="search-input" type="search" placeholder="${scoped ? `Search ${esc(srcName)}\u2026` : "Artists, albums, songs\u2026"}" value="${esc(this._searchTerm)}" enterkeyhint="search"></div>
      </div>
      ${scoped ? "" : `<div class="toolbar">${this._sourceChips()}</div>`}
      <div class="toolbar"><div class="chips">${kinds
        .map(([k, l]) => `<button class="chip ${k === this._searchType ? "on" : ""}" data-act="searchtype" data-type="${k}">${l}</button>`)
        .join("")}</div></div>
      <div class="scroll">${results}</div>`;
  }

  _queueHtml() {
    const entity = this._activeEntity();
    if (!entity) return `<div class="empty">Pick a speaker to see its queue.</div>`;
    if (!this._queue || this._queue.entity !== entity) {
      this._loadQueue(entity);
      return `<div class="loading">Loading queue\u2026</div>`;
    }
    const q = this._queue.data || {};
    const items = q.items || [];
    const cur = q.current_index ?? -1;
    if (!items.length) return `<div class="empty">The queue is empty.</div>`;
    return `<div class="toolbar"><span class="muted">${esc(this._nameOf(entity))} \u00b7 ${items.length} items</span>
        <button class="link" data-act="reload-queue">Refresh</button></div>
      <div class="scroll"><div class="list">${items
        .map((it, i) => {
          const mi = it.media_item || {};
          const img = safeImageUrl(it.image?.path || it.image || mi.image) || PLACEHOLDER_ART;
          const artists = (mi.artists || []).map((x) => x.name).join(", ");
          return `<div class="row ${i === cur ? "cur" : ""}">
            <img src="${esc(img)}" alt="" loading="lazy">
            <div class="row-text"><div class="row-title">${esc(mi.name || it.name || "")}</div>
            <div class="row-sub">${esc(artists)}</div></div>
            <span class="row-dur">${it.duration ? fmtTime(it.duration) : ""}</span></div>`;
        })
        .join("")}</div></div>`;
  }

  _gridHtml(items, kind) {
    if (!items || !items.length) return "";
    return `<div class="grid">${items
      .map((it, i) => {
        const img = safeImageUrl(it.image) || PLACEHOLDER_ART;
        const sub =
          (it.artists || []).map((x) => x.name).join(", ") ||
          (it.owner ? it.owner : "") ||
          (it.media_type === "artist" ? "Artist" : "");
        const round = it.media_type === "artist" ? "round" : "";
        return `<button class="tile" data-act="item" data-key="${esc(kind || "lib")}" data-i="${i}" data-uri="${esc(it.uri)}">
          <div class="tile-art ${round}"><img src="${esc(img)}" alt="" loading="lazy"><span class="tile-play">${icon("play")}</span></div>
          <div class="tile-title">${esc(it.name)}${it.version ? ` <span class="ver">(${esc(it.version)})</span>` : ""}</div>
          <div class="tile-sub">${esc(sub)}</div>
          <div class="tile-src">${esc(providerLabel(it.uri))}</div>
        </button>`;
      })
      .join("")}</div>`;
  }

  _listHtml(items) {
    return `<div class="list">${items
      .map((it) => {
        const img = safeImageUrl(it.image || it.album?.image) || PLACEHOLDER_ART;
        const artists = (it.artists || []).map((x) => x.name).join(", ");
        return `<button class="row" data-act="item" data-uri="${esc(it.uri)}">
          <img src="${esc(img)}" alt="" loading="lazy">
          <div class="row-text"><div class="row-title">${esc(it.name)}</div>
          <div class="row-sub">${esc(artists)}${it.album?.name ? ` \u00b7 ${esc(it.album.name)}` : ""}</div></div>
          <span class="row-src">${esc(providerLabel(it.uri))}</span>
        </button>`;
      })
      .join("")}</div>`;
  }

  /* ---------------------------------------------------------- loading */

  async _loadLibrary(reset) {
    if (!this._entryId) return;
    if (reset) {
      this._libItems = [];
      this._libOffset = 0;
      this._libDone = false;
    }
    this._libLoading = true;
    if (this._tab === "library") this._renderTab();
    const limit = 48;
    const reqType = this._libType;
    try {
      const data = {
        config_entry_id: this._entryId,
        media_type: reqType,
        limit,
        offset: this._libOffset,
        order_by: this._libOrder,
      };
      if (reqType === "artist") data.album_artists_only = true;
      const res = await this._service("music_assistant", "get_library", data, undefined, true);
      if (reqType !== this._libType) return; // user switched type meanwhile
      const items = res?.items || [];
      this._libItems = this._libItems.concat(items);
      this._libOffset += items.length;
      this._libDone = items.length < limit;
    } catch (e) {
      this._toast(`Library failed: ${e.message || e}`);
      this._libDone = true;
    } finally {
      this._libLoading = false;
      if (this._tab === "library") {
        const sc = this.shadowRoot.querySelector(".lib-scroll");
        const top = sc ? sc.scrollTop : 0;
        this._renderTab();
        const sc2 = this.shadowRoot.querySelector(".lib-scroll");
        if (sc2 && !reset) sc2.scrollTop = top;
      }
    }
  }

  async _runSearch() {
    const input = this.shadowRoot.querySelector(".search-input");
    const term = (input?.value || "").trim();
    this._searchTerm = term;
    if (!term || !this._entryId) return;
    this._searchLoading = true;
    this._renderTab();
    try {
      const res = await this._service(
        "music_assistant",
        "search",
        { config_entry_id: this._entryId, name: term, limit: this._config.search_limit || 25 },
        undefined,
        true
      );
      this._searchResults = res || {};
    } catch (e) {
      this._toast(`Search failed: ${e.message || e}`);
      this._searchResults = {};
    } finally {
      this._searchLoading = false;
      this._renderTab();
    }
  }

  async _loadQueue(entity) {
    if (this._queueLoading) return;
    this._queueLoading = true;
    try {
      const res = await this._service("music_assistant", "get_queue", { limit: 100 }, { entity_id: entity }, true);
      this._queue = { entity, data: res?.[entity] || Object.values(res || {})[0] || {} };
    } catch (e) {
      this._queue = { entity, data: {} };
    } finally {
      this._queueLoading = false;
      if (this._tab === "queue") this._renderTab();
    }
  }

  _findItem(uri) {
    const pools = [this._libItems, this._playlists || []];
    if (this._searchResults) Object.values(this._searchResults).forEach((v) => Array.isArray(v) && pools.push(v));
    for (const p of pools) {
      const hit = p.find((x) => x.uri === uri);
      if (hit) return hit;
    }
    return null;
  }

  /* ---------------------------------------------------------- playback */

  async _play(item, enqueue = "play", radio = false) {
    let targets = this._selectedAvailable();
    if (!targets.length) {
      const fallback = this._activeEntity();
      if (!fallback) {
        this._toast("Pick a speaker first");
        if (!this._card.classList.contains("wide")) this._setMobileTab("speakers");
        return;
      }
      targets = [fallback];
    }
    const leader = targets[0];
    const others = targets.slice(1);
    const data = { media_id: item.uri, media_type: item.media_type, enqueue };
    if (radio) data.radio_mode = true;

    try {
      if (others.length) {
        const canGroup = targets.every(
          (e) => (this._hass.states[e]?.attributes.supported_features || 0) & FEATURE_GROUPING
        );
        let grouped = false;
        if (canGroup) {
          try {
            await this._service("media_player", "join", { group_members: others }, { entity_id: leader });
            grouped = true;
          } catch (e) {
            grouped = false;
          }
        }
        if (grouped) {
          await this._service("music_assistant", "play_media", data, { entity_id: leader });
        } else {
          // Not groupable: start the same music on each speaker (not sample-synced).
          await this._service("music_assistant", "play_media", data, { entity_id: targets });
        }
      } else {
        await this._service("music_assistant", "play_media", data, { entity_id: leader });
      }
      const verb = { play: "Playing", replace: "Playing", next: "Up next", add: "Added to queue" }[enqueue] || "Playing";
      this._toast(`${verb}: ${item.name} on ${targets.map((e) => this._nameOf(e)).join(", ")}`);
      this._focus = leader;
      this._queue = null;
      if (!this._card.classList.contains("wide") && (enqueue === "play" || enqueue === "replace")) this._setMobileTab("now");
    } catch (e) {
      this._toast(`Couldn't play: ${e.message || e}`);
    }
  }

  async _transport(act) {
    const entity = this._activeEntity();
    if (!entity) return this._toast("Pick a speaker first");
    const st = this._hass.states[entity];
    const target = { entity_id: entity };
    try {
      if (act === "playpause") await this._service("media_player", "media_play_pause", {}, target);
      else if (act === "next") await this._service("media_player", "media_next_track", {}, target);
      else if (act === "prev") await this._service("media_player", "media_previous_track", {}, target);
      else if (act === "shuffle") await this._service("media_player", "shuffle_set", { shuffle: !st.attributes.shuffle }, target);
      else if (act === "repeat") {
        const order = ["off", "all", "one"];
        const next = order[(order.indexOf(st.attributes.repeat || "off") + 1) % 3];
        await this._service("media_player", "repeat_set", { repeat: next }, target);
      }
    } catch (e) {
      this._toast(`${e.message || e}`);
    }
  }

  /* ------------------------------------------------------------- sheet */

  _openSheet(item) {
    this._sheetItem = item;
    const sheet = this.shadowRoot.querySelector(".sheet");
    const img = safeImageUrl(item.image || item.album?.image) || PLACEHOLDER_ART;
    const artists = (item.artists || []).map((x) => x.name).join(", ");
    const targets = this._selectedAvailable();
    const where = targets.length
      ? targets.map((e) => this._nameOf(e)).join(", ")
      : this._activeEntity()
      ? this._nameOf(this._activeEntity())
      : "No speaker selected";
    sheet.innerHTML = `
      <div class="sheet-head">
        <img src="${esc(img)}" alt="">
        <div><div class="sheet-title">${esc(item.name)}</div>
        <div class="sheet-sub">${esc(artists || item.media_type)} \u00b7 ${esc(providerLabel(item.uri))}</div>
        <div class="sheet-where">${icon("speaker", "tiny")} ${esc(where)}</div></div>
        <button class="ctl small" data-act="close-sheet">${icon("close")}</button>
      </div>
      <div class="sheet-actions">
        <button class="primary" data-act="enqueue" data-mode="replace">${icon("play")} Play now</button>
        <button data-act="enqueue" data-mode="next">${icon("queue")} Play next</button>
        <button data-act="enqueue" data-mode="add">${icon("queue")} Add to queue</button>
        <button data-act="enqueue" data-mode="radio">${icon("radio")} Start radio</button>
      </div>`;
    this._card.classList.add("sheet-open");
  }

  _closeSheet() {
    this._card.classList.remove("sheet-open");
    this._sheetItem = null;
  }

  _toast(msg) {
    const t = this.shadowRoot.querySelector(".toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.remove("show"), 3200);
  }

  /* ------------------------------------------------------------ events */

  _onClick(ev) {
    const mt = ev.target.closest("button[data-mtab]");
    if (mt) return this._setMobileTab(mt.dataset.mtab);
    const tab = ev.target.closest("[data-tab]");
    if (tab) {
      this._tab = tab.dataset.tab;
      if (this._tab === "queue") this._queue = null;
      return this._renderTab();
    }
    if (ev.target.classList.contains("sheet-backdrop")) return this._closeSheet();
    const btn = ev.target.closest("[data-act]");
    if (!btn) return;
    const act = btn.dataset.act;
    switch (act) {
      case "goto-speakers":
        if (this._card.classList.contains("wide")) {
          this._tab = "speakers";
          this._renderTab();
        } else this._setMobileTab("speakers");
        return;
      case "toggle-spk":
        return this._toggleSpeaker(btn.dataset.entity);
      case "sel-none":
        this._selected.slice().forEach((e) => this._toggleSpeaker(e));
        return;
      case "mute": {
        const st = this._hass.states[btn.dataset.entity];
        return this._service("media_player", "volume_mute", { is_volume_muted: !st.attributes.is_volume_muted }, { entity_id: btn.dataset.entity }).catch((e) => this._toast(e.message || e));
      }
      case "playpause":
      case "next":
      case "prev":
      case "shuffle":
      case "repeat":
        return this._transport(act);
      case "source":
        this._source = Number(btn.dataset.i);
        return this._renderTab();
      case "libtype":
        this._libType = btn.dataset.type;
        return this._loadLibrary(true);
      case "searchtype":
        this._searchType = btn.dataset.type;
        return this._renderTab();
      case "more":
        return this._loadLibrary(false);
      case "reload-queue":
        this._queue = null;
        return this._renderTab();
      case "item": {
        const item = this._findItem(btn.dataset.uri);
        if (item) this._openSheet(item);
        return;
      }
      case "enqueue": {
        const item = this._sheetItem;
        const mode = btn.dataset.mode;
        this._closeSheet();
        if (!item) return;
        if (mode === "radio") return this._play(item, "replace", true);
        return this._play(item, mode);
      }
      case "close-sheet":
        return this._closeSheet();
      case "back": {
        const path = String(this._config.back_path || "");
        if (!path.startsWith("/")) return;
        history.pushState(null, "", path);
        window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
        return;
      }
    }
  }

  _onInput(ev) {
    const t = ev.target;
    if (t.classList.contains("vol")) {
      t.style.setProperty("--pct", `${t.value}%`);
      const n = t.parentElement.querySelector(".vol-n");
      if (n) n.textContent = t.value;
    } else if (t.classList.contains("seek")) {
      this._dragging.add("seek");
      const max = Number(t.max) || 1;
      t.style.setProperty("--pct", `${(Number(t.value) / max) * 100}%`);
      const pos = this.shadowRoot.querySelector(".t-pos");
      if (pos) pos.textContent = fmtTime(Number(t.value));
    } else if (t.classList.contains("search-input")) {
      this._searchTerm = t.value;
    }
  }

  _onChange(ev) {
    const t = ev.target;
    if (t.classList.contains("vol")) {
      this._dragging.delete(t.dataset.entity);
      this._service("media_player", "volume_set", { volume_level: Number(t.value) / 100 }, { entity_id: t.dataset.entity }).catch((e) => this._toast(e.message || e));
    } else if (t.classList.contains("seek")) {
      this._dragging.delete("seek");
      const entity = this._activeEntity();
      if (entity) this._service("media_player", "media_seek", { seek_position: Number(t.value) }, { entity_id: entity }).catch((e) => this._toast(e.message || e));
    } else if (t.classList.contains("order")) {
      this._libOrder = t.value;
      this._loadLibrary(true);
    }
  }
}

const STYLES = `
:host {
  --mb-accent: var(--primary-color, #1db954);
  --mb-fg: #f5f6f8;
  --mb-muted: rgba(245,246,248,.62);
  --mb-panel: rgba(18,20,26,.55);
  --mb-line: rgba(255,255,255,.08);
  display: block;
}
* { box-sizing: border-box; }
ha-card {
  position: relative; overflow: hidden; color: var(--mb-fg);
  background: #0d0f14; border-radius: var(--ha-card-border-radius, 16px);
  height: var(--mb-height, auto); min-height: 560px;
  font-family: var(--paper-font-body1_-_font-family, system-ui, -apple-system, sans-serif);
  -webkit-tap-highlight-color: transparent;
}
.bg { position: absolute; inset: 0; overflow: hidden; z-index: 0; }
.bg-img { position: absolute; inset: -60px; background-size: cover; background-position: center;
  filter: blur(60px) saturate(1.4) brightness(.45); transform: scale(1.1); transition: background-image .6s; }
.bg::after { content: ""; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(13,15,20,.25), rgba(13,15,20,.85)); }
.shell { position: relative; z-index: 1; height: 100%; display: flex; flex-direction: column; }
button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; padding: 0; }
button:disabled { opacity: .4; cursor: default; }
.ic { width: 24px; height: 24px; fill: currentColor; flex: none; }
.ic.tiny { width: 16px; height: 16px; }

/* header */
.mb-head { position: relative; z-index: 2; display: flex; align-items: center; gap: 12px; padding: 14px 20px 0; }
.mb-title { font-size: 22px; font-weight: 700; flex: 1; letter-spacing: -.01em; }
.mb-clock { font-size: 18px; font-weight: 600; color: var(--mb-muted); font-variant-numeric: tabular-nums; }
.back { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: rgba(255,255,255,.08); }
ha-card { display: flex; flex-direction: column; }
ha-card .shell { flex: 1; min-height: 0; }

/* layout: narrow (phone) */
.pane { display: none; flex-direction: column; min-height: 0; flex: 1; }
ha-card[data-view="now"] .pane.now { display: flex; }
ha-card[data-view="now"] .pane.now .speakers-wrap { display: none; }
ha-card[data-view="speakers"] .pane.now { display: flex; }
ha-card[data-view="speakers"] .pane.now .np { display: none; }
ha-card[data-view="browse"] .pane.browse { display: flex; }
.mobile-nav { position: relative; z-index: 2; display: flex; border-top: 1px solid var(--mb-line); background: rgba(10,11,15,.7); backdrop-filter: blur(20px); }
.mobile-nav button { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 10px 0 12px; font-size: 11px; color: var(--mb-muted); }
.mobile-nav button.on { color: var(--mb-fg); }
.mobile-nav button.on .ic { fill: var(--mb-accent); }
ha-card:not(.wide) { display: flex; flex-direction: column; min-height: 640px; }
ha-card:not(.wide) .shell { flex: 1; min-height: 0; }

/* layout: wide (Echo Show 15, iPad) */
ha-card.wide .mobile-nav { display: none; }
ha-card.wide .shell { flex-direction: row; }
ha-card.wide .pane { display: flex !important; }
ha-card.wide .pane .np, ha-card.wide .pane .speakers-wrap { display: flex !important; }
ha-card.wide .pane.now { flex: 0 0 42%; max-width: 560px; border-right: 1px solid var(--mb-line); overflow-y: auto; }
ha-card.wide .np-art { width: min(100%, 460px, calc(100vh - 360px)) !important; min-width: 200px; }
ha-card.wide .pane.now .speakers-wrap { display: none !important; }
ha-card.wide .pane.now { justify-content: center; }
.tab-body > .speakers-wrap { padding: 6px 14px 14px; overflow-y: auto; }
.tab-body .speakers { grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
.tabs button[data-tab=speakers] { display: none; }
ha-card.wide .tabs button[data-tab=speakers] { display: flex; }
.np-target { cursor: pointer; padding: 6px 12px; border-radius: 999px; }
.np-target:hover { background: rgba(255,255,255,.06); }
ha-card.xwide .pane.now { flex-basis: 38%; max-width: 640px; }
ha-card.wide .pane.browse { flex: 1; }

/* now playing */
.np { display: flex; flex-direction: column; align-items: center; padding: 22px 22px 8px; gap: 14px; flex: none; }
ha-card:not(.wide) .np { flex: 1; justify-content: center; }
.np-art { width: min(100%, 420px); aspect-ratio: 1; border-radius: 14px; overflow: hidden;
  box-shadow: 0 24px 60px rgba(0,0,0,.55); background: #1a1d24; }
ha-card.wide .np-art { width: min(100%, 360px); }
ha-card.xwide .np-art { width: min(100%, 440px); }
.np-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
.np-meta { text-align: center; width: 100%; min-width: 0; }
.np-title { font-size: 22px; font-weight: 700; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.np-sub { font-size: 16px; color: var(--mb-muted); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.np-album { font-size: 13px; color: var(--mb-muted); opacity: .8; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.np-progress { display: flex; align-items: center; gap: 10px; width: 100%; max-width: 460px; font-size: 12px; color: var(--mb-muted); font-variant-numeric: tabular-nums; }
.np-progress input { flex: 1; }
.np-controls { display: flex; align-items: center; justify-content: center; gap: 14px; }
.ctl { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; transition: background .15s, transform .1s; }
.ctl:active { transform: scale(.94); }
.ctl:hover { background: rgba(255,255,255,.08); }
.ctl .ic { width: 32px; height: 32px; }
.ctl.small { width: 44px; height: 44px; color: var(--mb-muted); }
.ctl.small .ic { width: 22px; height: 22px; }
.ctl.small.on { color: var(--mb-accent); }
.ctl.big { width: 72px; height: 72px; background: var(--mb-fg); color: #0d0f14; }
.ctl.big:hover { background: #fff; }
.ctl.big .ic { width: 38px; height: 38px; }
.np-target { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--mb-muted); max-width: 100%; }
.np-target span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* sliders */
input[type=range] { -webkit-appearance: none; appearance: none; height: 28px; background: transparent; --pct: 0%; margin: 0; touch-action: none; }
input[type=range]::-webkit-slider-runnable-track { height: 6px; border-radius: 3px;
  background: linear-gradient(90deg, var(--mb-fg) var(--pct), rgba(255,255,255,.18) var(--pct)); }
input[type=range]::-moz-range-track { height: 6px; border-radius: 3px; background: rgba(255,255,255,.18); }
input[type=range]::-moz-range-progress { height: 6px; border-radius: 3px; background: var(--mb-fg); }
input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; border-radius: 50%; background: #fff; margin-top: -6px; box-shadow: 0 1px 4px rgba(0,0,0,.4); }
input[type=range]::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; background: #fff; border: 0; }

/* speakers */
.speakers-wrap { display: flex; flex-direction: column; min-height: 0; flex: 1; padding: 6px 14px 14px; }
.section-head { display: flex; justify-content: space-between; align-items: center; padding: 8px 6px; font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--mb-muted); }
.link { color: var(--mb-accent); font-size: 13px; text-transform: none; letter-spacing: 0; padding: 6px; }
.speakers { overflow-y: auto; display: grid; gap: 8px; align-content: start; -webkit-overflow-scrolling: touch; }
.spk { background: var(--mb-panel); border: 1px solid var(--mb-line); border-radius: 14px; padding: 8px 10px 4px; transition: border-color .15s, background .15s; }
.spk.on { border-color: var(--mb-accent); background: rgba(255,255,255,.07); }
.spk.off { opacity: .5; }
.spk-toggle { display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; min-height: 44px; }
.tick { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: rgba(255,255,255,.08); flex: none; }
.tick .ic { width: 20px; height: 20px; }
.spk.on .tick { background: var(--mb-accent); color: #fff; }
.spk-text { display: flex; flex-direction: column; min-width: 0; }
.spk-name { font-weight: 600; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.spk-sub { font-size: 12px; color: var(--mb-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.spk-vol { display: flex; align-items: center; gap: 8px; }
.spk-vol input { flex: 1; }
.tiny-btn { width: 36px; height: 36px; color: var(--mb-muted); }
.tiny-btn .ic { width: 20px; height: 20px; }
.vol-n { width: 28px; text-align: right; font-size: 12px; color: var(--mb-muted); font-variant-numeric: tabular-nums; }

/* browse */
.pane.browse { padding: 0; }
.tabs { display: flex; gap: 6px; padding: 14px 14px 6px; overflow-x: auto; scrollbar-width: none; flex: none; }
.tabs::-webkit-scrollbar { display: none; }
.tabs button { white-space: nowrap; flex: none; }
.hint { padding: 18px 6px 4px; color: var(--mb-muted); font-size: 14px; }
.tabs button { display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-radius: 999px; color: var(--mb-muted); font-weight: 600; font-size: 14px; }
.tabs button .ic { width: 20px; height: 20px; }
.tabs button.on { background: rgba(255,255,255,.12); color: var(--mb-fg); }
.tab-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.toolbar { display: flex; align-items: center; gap: 10px; padding: 6px 14px; flex-wrap: wrap; justify-content: space-between; }
.chips { display: flex; gap: 8px; overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: none; flex: 1; min-width: 0; }
.chips::-webkit-scrollbar { display: none; }
.chip { padding: 8px 14px; border-radius: 999px; background: rgba(255,255,255,.07); border: 1px solid var(--mb-line); font-size: 13px; white-space: nowrap; min-height: 36px; }
.chip.on { background: var(--mb-fg); color: #0d0f14; border-color: transparent; font-weight: 600; }
select.order { background: rgba(255,255,255,.07); color: var(--mb-fg); border: 1px solid var(--mb-line); border-radius: 10px; padding: 8px 10px; font: inherit; font-size: 13px; }
select.order option { color: #000; }
.searchbox { display: flex; align-items: center; gap: 8px; flex: 1; background: rgba(255,255,255,.09); border-radius: 12px; padding: 0 12px; border: 1px solid var(--mb-line); }
.searchbox .ic { width: 20px; height: 20px; color: var(--mb-muted); }
.search-input { flex: 1; background: none; border: 0; color: var(--mb-fg); font: inherit; font-size: 16px; padding: 12px 0; outline: none; min-width: 0; }
.scroll { flex: 1; overflow-y: auto; padding: 6px 14px 20px; -webkit-overflow-scrolling: touch; }
.scroll h3 { font-size: 15px; margin: 16px 4px 10px; color: var(--mb-fg); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 16px 14px; }
ha-card.xwide .grid { grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); }
.tile { text-align: left; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.tile-art { position: relative; aspect-ratio: 1; border-radius: 10px; overflow: hidden; background: #1a1d24; box-shadow: 0 8px 22px rgba(0,0,0,.35); }
.tile-art.round { border-radius: 50%; }
.tile-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
.tile-play { position: absolute; right: 8px; bottom: 8px; width: 40px; height: 40px; border-radius: 50%; background: var(--mb-accent); color: #fff; display: grid; place-items: center; opacity: 0; transform: translateY(6px); transition: .15s; }
.tile:hover .tile-play, .tile:focus-visible .tile-play { opacity: 1; transform: none; }
.tile-title { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 4px; }
.ver { color: var(--mb-muted); font-weight: 400; }
.tile-sub, .tile-src { font-size: 12px; color: var(--mb-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tile-src { opacity: .7; font-size: 11px; }
.list { display: flex; flex-direction: column; gap: 2px; }
.row { display: flex; align-items: center; gap: 12px; padding: 8px; border-radius: 10px; text-align: left; width: 100%; min-height: 56px; }
.row:hover { background: rgba(255,255,255,.06); }
.row.cur { background: rgba(255,255,255,.1); }
.row.cur .row-title { color: var(--mb-accent); }
.row img { width: 46px; height: 46px; border-radius: 6px; object-fit: cover; flex: none; background: #1a1d24; }
.row-text { flex: 1; min-width: 0; }
.row-title { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row-sub { font-size: 12px; color: var(--mb-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row-src, .row-dur { font-size: 11px; color: var(--mb-muted); flex: none; }
.empty, .loading { padding: 30px 10px; text-align: center; color: var(--mb-muted); }
.muted { color: var(--mb-muted); font-size: 13px; }
.more { display: block; margin: 20px auto 0; padding: 12px 22px; border-radius: 999px; background: rgba(255,255,255,.1); font-weight: 600; }

/* sheet */
.sheet-backdrop { position: absolute; inset: 0; background: rgba(0,0,0,.5); opacity: 0; pointer-events: none; transition: opacity .2s; z-index: 5; }
.sheet { position: absolute; left: 50%; bottom: 0; transform: translate(-50%, 105%); width: min(560px, 100%); z-index: 6;
  background: rgba(28,30,38,.97); backdrop-filter: blur(24px); border-radius: 20px 20px 0 0; padding: 18px 18px 22px; transition: transform .25s ease; box-shadow: 0 -20px 50px rgba(0,0,0,.5); }
ha-card.sheet-open .sheet-backdrop { opacity: 1; pointer-events: auto; }
ha-card.sheet-open .sheet { transform: translate(-50%, 0); }
.sheet-head { display: flex; gap: 14px; align-items: center; }
.sheet-head img { width: 76px; height: 76px; border-radius: 10px; object-fit: cover; flex: none; }
.sheet-head > div { flex: 1; min-width: 0; }
.sheet-title { font-size: 17px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sheet-sub, .sheet-where { font-size: 13px; color: var(--mb-muted); margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sheet-where { display: flex; align-items: center; gap: 4px; }
.sheet-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 18px; }
.sheet-actions button { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 14px; border-radius: 12px; background: rgba(255,255,255,.08); font-weight: 600; min-height: 52px; }
.sheet-actions button .ic { width: 20px; height: 20px; }
.sheet-actions .primary { background: var(--mb-accent); color: #fff; grid-column: 1 / -1; }

/* toast */
.toast { position: absolute; left: 50%; top: 16px; transform: translate(-50%, -220%); visibility: hidden; z-index: 8; background: rgba(30,32,40,.96); padding: 12px 18px; border-radius: 12px; font-size: 14px; max-width: 90%; box-shadow: 0 10px 30px rgba(0,0,0,.4); transition: transform .25s; pointer-events: none; }
.toast.show { transform: translate(-50%, 0); visibility: visible; }

/* ------------------------------------------------------------------
 * style: aura  - matches the Aura domu dashboard (soft neumorphic)
 * Palette copied from Aura domu's light and dark materials.
 * ------------------------------------------------------------------ */
ha-card.aura {
  --base:#e8ebef; --high:#f6f8fa; --low:#e2e6eb; --edge:#ffffffb2; --lift:#ffffffd9; --drop:#21314935; --inset:#26384e24;
  --ink:#20252a; --muted:#59636b; --symbol:#8e989b; --accent:#9d4935; --hot:#e68768; --wash:#fbe6dc;
  --convex:linear-gradient(145deg,var(--high),var(--low)); --concave:linear-gradient(145deg,var(--low),var(--high));
  --raised:-7px -7px 15px var(--lift),8px 10px 18px var(--drop),inset 0 1px 0 var(--edge);
  --raised-sm:-4px -4px 9px var(--lift),5px 6px 12px var(--drop),inset 0 1px 0 var(--edge);
  --raised-xs:-2px -2px 5px var(--lift),3px 3px 6px var(--drop);
  --sunken:inset 6px 7px 14px var(--inset),inset -5px -5px 12px var(--lift);
  --sunken-sm:inset 3px 4px 8px var(--inset),inset -3px -3px 7px var(--lift);
  --mb-fg: var(--ink); --mb-muted: var(--muted); --mb-accent: var(--accent); --mb-line: var(--edge);
  color-scheme: light; background: var(--base); color: var(--ink); border-radius: 0; box-shadow: none; border: 0;
  transition: background .4s, color .4s;
}
ha-card.aura[data-theme=dark] {
  color-scheme: dark;
  --base:#15181e; --high:#242932; --low:#191d24; --edge:#ffffff13; --lift:#ffffff0c; --drop:#0009; --inset:#0008;
  --ink:#eef0f2; --muted:#a8b1b5; --symbol:#7b878d; --accent:#f6ab8e; --hot:#f29a7c; --wash:#412e2c;
}
ha-card.aura .bg { display: none; }
ha-card.aura .shell, ha-card.aura .mb-head { width: 100%; max-width: 1240px; margin: 0 auto; }
ha-card.aura .mb-head { padding: 22px 24px 4px; }
ha-card.aura .mb-title { font-size: 28px; }
ha-card.aura.wide .pane.now { border-right: 0; }
ha-card.aura .pane.now, ha-card.aura .pane.browse { padding: 8px; }
ha-card.aura .back, ha-card.aura .ctl, ha-card.aura .chip, ha-card.aura .tabs button, ha-card.aura .more,
ha-card.aura .sheet-actions button, ha-card.aura .tick, ha-card.aura select.order {
  background: var(--convex); border: 1px solid var(--edge); box-shadow: var(--raised-xs); color: var(--ink);
}
ha-card.aura .ctl.small { color: var(--symbol); }
ha-card.aura .ctl.small.on { color: var(--accent); box-shadow: var(--sunken-sm); }
ha-card.aura .ctl:hover { background: var(--convex); }
ha-card.aura .ctl:active, ha-card.aura .chip:active, ha-card.aura .tabs button:active, ha-card.aura .sheet-actions button:active { box-shadow: var(--sunken-sm); }
ha-card.aura .ctl.big { background: var(--accent); color: var(--base); box-shadow: var(--raised-sm); }
ha-card.aura .chip.on, ha-card.aura .tabs button.on { background: var(--concave); box-shadow: var(--sunken-sm); color: var(--accent); font-weight: 700; }
ha-card.aura .np-art { border: 6px solid var(--base); box-shadow: var(--raised); background: var(--base); border-radius: 22px; }
ha-card.aura .np, ha-card.aura .speakers-wrap {
  background: var(--convex); border: 1px solid var(--edge); box-shadow: var(--raised); border-radius: 24px; margin: 10px;
}
ha-card.aura .np { padding: 24px; }
ha-card.aura .speakers-wrap { padding: 10px 14px 14px; }
ha-card.aura .pane.browse { background: var(--convex); border: 1px solid var(--edge); box-shadow: var(--raised); border-radius: 24px; margin: 18px 18px 18px 10px; padding: 0; }
ha-card.aura:not(.wide) .pane.browse { margin: 10px; }
ha-card.aura .spk { background: var(--base); border: 1px solid var(--edge); box-shadow: var(--raised-sm); border-radius: 18px; }
ha-card.aura .spk.on { background: var(--base); box-shadow: var(--sunken-sm); border-color: var(--edge); }
ha-card.aura .spk.on .tick { background: var(--accent); color: var(--base); box-shadow: none; }
ha-card.aura .spk.on .spk-name { color: var(--accent); }
ha-card.aura .searchbox { background: var(--concave); box-shadow: var(--sunken-sm); border: 1px solid var(--edge); border-radius: 999px; }
ha-card.aura input[type=range]::-webkit-slider-runnable-track { height: 8px; border-radius: 4px; box-shadow: var(--sunken-sm);
  background: linear-gradient(90deg, var(--accent) var(--pct), var(--low) var(--pct)); }
ha-card.aura input[type=range]::-moz-range-track { height: 8px; border-radius: 4px; background: var(--low); }
ha-card.aura input[type=range]::-moz-range-progress { height: 8px; border-radius: 4px; background: var(--accent); }
ha-card.aura input[type=range]::-webkit-slider-thumb { background: var(--high); box-shadow: var(--raised-xs); margin-top: -5px; border: 1px solid var(--edge); }
ha-card.aura input[type=range]::-moz-range-thumb { background: var(--high); }
ha-card.aura .tile-art { background: var(--base); box-shadow: var(--raised-sm); border-radius: 16px; }
ha-card.aura .tile-art.round { border-radius: 50%; }
ha-card.aura .tile-play { background: var(--accent); color: var(--base); }
ha-card.aura .row:hover { background: var(--concave); }
ha-card.aura .row.cur { background: var(--concave); box-shadow: var(--sunken-sm); }
ha-card.aura .row img { background: var(--base); }
ha-card.aura .mobile-nav { background: var(--base); border-top: 1px solid var(--edge); backdrop-filter: none; }
ha-card.aura .mobile-nav button.on .ic { fill: var(--accent); }
ha-card.aura .sheet-backdrop { background: rgba(0,0,0,.25); }
ha-card.aura .sheet { background: var(--base); box-shadow: var(--raised); border: 1px solid var(--edge); }
ha-card.aura .sheet-actions .primary { background: var(--accent); color: var(--base); }
ha-card.aura .toast { background: var(--base); color: var(--ink); box-shadow: var(--raised-sm); border: 1px solid var(--edge); }
ha-card.aura select.order option { color: var(--ink); background: var(--base); }
`;

if (!customElements.get("musicbox-card")) {
  customElements.define("musicbox-card", MusicBoxCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "musicbox-card",
    name: "MusicBox",
    description: "Browse Apple Music, Jellyfin and your library, pick Sonos speakers, see album art.",
    preview: false,
  });
  console.info(`%c MUSICBOX-CARD %c v${MB_VERSION} `, "background:#1db954;color:#fff;font-weight:700", "background:#222;color:#fff");
}
