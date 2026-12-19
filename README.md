# MusicBox

> **New: a standalone app that doesn't need Home Assistant.** It runs in Docker (for example on Proxmox), talks to the Sonos speakers directly, plays Apple Music and Jellyfin, scrobbles to Last.fm and works on the Echo Show 15, iPad and iPhone. See [`app/README.md`](app/README.md). The Home Assistant card below is the older version.

A Home Assistant dashboard card for playing music on Sonos speakers.

- **Browse and search** Apple Music, Jellyfin and your Music Assistant library (albums, playlists, artists, songs, radio).
- **Pick speakers**: tap one or more rooms. Several rooms are grouped and play in sync when the players support grouping; otherwise the same music starts on each.
- **Now playing** with big album art, progress/seek, play/pause, next/previous, shuffle, repeat and per-room volume.
- **Queue** view for the active speaker.
- Built for touch: **Echo Show 15** (landscape, two panes), **iPad** and **iPhone** (Home Assistant Companion app, bottom tab bar).
- `style: aura` makes it look like the **Aura domu** dashboard (soft neumorphic, light by day and dark after sunset).

It talks only to Home Assistant, using the official **Music Assistant** integration, so whatever music providers you add to Music Assistant (Apple Music, Jellyfin, Spotify, BBC Sounds…) show up here.

## Install

1. Copy `musicbox-card.js` to `/config/www/musicbox-card.js` on Home Assistant (Samba share `\\homeassistant\config\www`, or the File editor app).
2. Settings > Dashboards > three dots > Resources > Add resource: URL `/local/musicbox-card.js`, type **JavaScript module**. Bump `?v=2` on the URL after updating the file.
3. Add the card to a dashboard. See `examples/aura-music-view.yaml` for a full-screen **Music** tab.

## Card options

| Option | Default | What it does |
| --- | --- | --- |
| `config_entry_id` | auto | Music Assistant config entry. Auto-detected for admin users; set it for non-admin users (e.g. a wall panel account). |
| `speakers` | all Music Assistant players | List of `entity` (+ optional `name`). `entity` can be a list: the first online player is used. |
| `show_unavailable` | `false` | Show configured speakers that are offline. |
| `style` | glass | `aura` to match Aura domu. |
| `theme` | `auto` | With `style: aura`: `auto` (follows `sun.sun`), `light`, `dark`, `ha` (HA dark mode). |
| `title` | `MusicBox` | Header title. `header: false` hides the header. |
| `back_path` | none | Shows a back button that goes to this dashboard path, e.g. `/aura-domu/home`. |
| `height` | auto | CSS height, e.g. `100vh` in kiosk mode or `calc(100vh - 56px)` with the HA header. |
| `sources` | All, Apple Music, Jellyfin, Library | Search filter chips: `{name, prefix}` where `prefix` is the Music Assistant provider domain. |
| `search_limit` | `25` | Results per type. |

## Music sources

The card searches through Music Assistant (`music_assistant.search`, `get_library`, `play_media`). To use:

- **Apple Music**: Music Assistant > Settings > Providers > Apple Music (needs a valid Apple Music token).
- **Jellyfin**: Music Assistant > Settings > Providers > Jellyfin (server URL, user, password).
- **Sonos**: the Sonos S1 / Sonos providers in Music Assistant give native grouping. AirConnect (AirSonos) `Room+` players also group.

Items already in your Music Assistant library show as **Library**; the Apple Music / Jellyfin chips filter live catalogue results.

## Development

Single file, no build step, no dependencies. Open `test/harness.html` in a browser to try the UI with fake data.
