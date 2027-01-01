# MusicBox app (standalone)

A web app that plays music on your **Sonos S1** speakers. It doesn't use Home Assistant or Music Assistant: it talks to the speakers directly on your network, the same way the Sonos app does.

- **Apple Music**: search the whole catalogue (songs, albums, artists). The speakers stream it themselves through the Apple Music account in your Sonos app.
- **Jellyfin**: browse albums, artists and playlists, or search your library. The speakers stream straight from your Jellyfin server.
- **Sonos favourites and playlists**: anything you've starred in the Sonos app, including your own Apple Music playlists and radio stations.
- **Rooms**: tap rooms to group them, set each room's volume, or play the Turntable line-in or the TV.
- **Now playing**: big album art, progress and seek, play/pause, next/previous, shuffle, repeat, group volume. Every open screen updates live.
- **Queue**: see what's coming up, jump to a track, remove tracks or clear it.
- **Immersive View**: tap the album art (or the ⛶ button) for full-screen, high-resolution cover art (up to 1500px) with the track, artist and simple controls. On the Echo Show it can switch on by itself after a few idle minutes while music plays.
- **Collections**: group albums from Apple Music and Jellyfin into your own collections (Road trip, Sunday morning…). Collections, artist pages and the Jellyfin album list show the newest release first.
- **About the music**: album and artist pages, and the ⓘ button on Now Playing, show the story of the album and artist, genres, similar artists and listener counts (from Last.fm, or Wikipedia and Jellyfin when Last.fm has nothing).
- **For You**: your **Quick Play** tiles (pin any album, playlist, favourite, collection or mix and it starts with one tap), insights about your listening, and **My Flow** smart playlists built from what you actually play: On Repeat, your Morning/Afternoon/Evening/Late Night Mix, Rediscover, Top Artists Mix, a favourites mix for each room, and Recently Played.
- **Stats**: hours listened, plays, artists and tracks for 7 days to all time; minutes per day; which rooms you use most and what they play; time of day; top artists, albums and tracks. Filter by room.
- **Endless Mix**: switch it on in Now Playing and, before the queue runs out, MusicBox adds tracks similar to what's playing (Last.fm's similar tracks when it's set up, otherwise artists you play together), found in Jellyfin or Apple Music and skipping anything played in the last 3 hours.
- **Visuals**: Immersive View has three looks: Cover, Ambient (soft moving colour from the album art) and Visualiser (a MilkDrop-style swirl). The music goes straight to the speakers, never through the browser, so the visuals follow the album colours and play/pause rather than the actual sound.
- **Last.fm scrobbling**: the server scrobbles everything played in every room, whether or not a screen is open. Scrobbles are saved to disk first and retried until Last.fm accepts them, so a Last.fm or internet outage (or a restart) doesn't lose any. A track counts after half its length or 4 minutes, as Last.fm requires; skipped tracks and pauses don't count, and two rooms playing the same song separately count once.
- Works on the **Echo Show 15** (two panes, large touch targets), **iPad** and **iPhone** (add it to the Home Screen and it opens full screen like an app).

The app sits between your screens and the speakers. No audio passes through it, so it needs very little power: 1 CPU core and 256 MB of RAM is plenty.

## Run it on Proxmox

The app must be on the same network as the speakers (192.168.0.x), so the container or VM needs a bridged network (`vmbr0`), not NAT.

### Option A: Docker in an LXC container (recommended)

1. In Proxmox, create a **Debian 12** LXC container: 1 core, 512 MB RAM, 4 GB disk, network on `vmbr0` with DHCP (or a fixed address such as 192.168.0.60). Under **Options › Features** turn on **nesting** (and **keyctl** for an unprivileged container). The community "Docker LXC" helper script also works.
2. In the container's console:
   ```sh
   apt update && apt install -y git docker.io docker-compose
   git clone https://github.com/rbridge59/MusicBox.git /opt/musicbox
   cd /opt/musicbox/app
   docker-compose up -d --build
   ```
3. Open `http://<container IP>:8080` in a browser.

To update later: `cd /opt/musicbox && git pull && cd app && docker-compose up -d --build`.

### Option B: without Docker

In a Debian 12 LXC or VM:

```sh
apt update && apt install -y git nodejs   # needs Node 20 or newer: `node -v`
git clone https://github.com/rbridge59/MusicBox.git /opt/musicbox
cat >/etc/systemd/system/musicbox.service <<'EOF'
[Unit]
Description=MusicBox Sonos controller
After=network-online.target

[Service]
WorkingDirectory=/opt/musicbox/app
Environment=PORT=8080 DATA_DIR=/var/lib/musicbox SONOS_HOSTS=192.168.0.201
ExecStart=/usr/bin/node src/server.js
Restart=always
DynamicUser=yes
StateDirectory=musicbox

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload && systemctl enable --now musicbox
```

Run `npm ci` first. The one npm package (alexa-remote2) is only used for Echos in Rooms; everything else uses Node's built-in modules.

## Set it up

Open the app, tap the **gear** (top right), then:

- **Jellyfin**: enter the server address as the speakers will see it, for example `http://192.168.0.50:8096` (not `localhost`). Create an API key in Jellyfin under **Dashboard › API Keys** and paste it in. Add your Jellyfin user name if the server has more than one user. Tap **Test Jellyfin**.
- **Apple Music**: Apple Music must already be added in the Sonos app. **Star one Apple Music album or playlist in the Sonos app** so it appears in Sonos Favourites; MusicBox reads your Apple Music account number from it (shown in Settings as "Detected"). Your own Apple Music playlists play from the **Favourites** tab once they're starred in the Sonos app, because Apple doesn't let other apps read your personal library.
- **Last.fm**: create an API account at <https://www.last.fm/api/account/create> (any name, callback URL can be blank), paste the **API key** and **Shared secret**, tap **Connect Last.fm account**, approve MusicBox on the Last.fm page that opens, then tap **I've approved it**. Settings then shows "Connected as …", the last scrobble and anything waiting to send. Radio scrobbling is off by default; there's a switch for it. The API key also turns on Last.fm artist and album info.
- **Immersive View when idle** is set per screen (it's remembered by that browser), so you can turn it on for the Echo Show only.
- **Speakers** are found automatically. If your network blocks discovery, put one or more speaker IPs in **Speaker IPs**.

Settings, collections, Quick Play tiles, listening history and any scrobbles waiting to be sent are saved in `/data` (`config.json`, `collections.json`, `quickplay.json`, `history.jsonl`, `scrobble-queue.json`) (the `./data` folder next to `docker-compose.yml`). Keep that folder when updating.

## Put it on your screens

- **iPhone / iPad**: open the address in Safari, tap **Share › Add to Home Screen**. It opens full screen with its own icon.
- **Echo Show 15**: open the **Silk** browser, go to the address and bookmark it. Silk can show it full screen from its menu.
- **Home Assistant (optional)**: add a **Webpage** card with the address if you also want it inside a dashboard.

## Settings by environment variable

Everything in Settings can also be set in `docker-compose.yml`. Values saved in the app win.

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8080` | Web port. |
| `SONOS_HOSTS` | (discover) | Comma-separated speaker IPs to contact first. |
| `JELLYFIN_URL` | | Jellyfin address the speakers can reach. |
| `JELLYFIN_API_KEY` | | Jellyfin API key. |
| `JELLYFIN_USER` | first admin | Jellyfin user whose library to show. |
| `JELLYFIN_QUALITY` | `auto` | `auto` streams the original file when the speakers can play it (MP3, AAC, FLAC up to 16-bit/48 kHz) and converts hi-res files to CD-quality FLAC. `flac` always lossless, `mp3` always MP3 320k. |
| `APPLE_MUSIC_COUNTRY` | `GB` | Apple Music store for search. |
| `APPLE_MUSIC_SN` | (detected) | Sonos's Apple Music account number, if it can't be detected. |
| `CAST_HOSTS` | | Google Cast device IPs, if mDNS discovery doesn't find them. |
| `CAST_DISCOVERY` | `true` | Set to `false` to turn off Google Cast discovery. |
| `PUBLIC_URL` | | The https address MusicBox is reachable at from the internet (for Alexa). |
| `ALEXA_PORT` | | Serve the Alexa skill only on this separate port (and not on the main one), e.g. `8081`. |
| `ALEXA_SKILL_ID` | | Your Alexa skill's ID (`amzn1.ask.skill.…`). |
| `AMAZON_LOGIN_HOST` / `AMAZON_LOGIN_PORT` | auto / `3467` | Where Amazon's sign-in page opens (this server's LAN address), for Echos in Rooms. |
| `APPLE_TEAM_ID` | | Apple Developer Team ID, for your own Apple Music library (or set it in Settings). |
| `APPLE_KEY_ID` | | MusicKit key ID. |
| `APPLE_KEY_FILE` | | Path to the MusicKit `.p8` key inside the container (mount it read-only), instead of pasting it in Settings. |
| `SPOTIFY_CLIENT_ID` | | Client ID of your Spotify developer app (or paste it in Settings). |
| `APP_TITLE` | `MusicBox` | Title in the header. |
| `LASTFM_API_KEY`, `LASTFM_SECRET` | | Last.fm API account (connect your Last.fm user in Settings). |
| `LASTFM_SCROBBLE_RADIO` | `false` | Also scrobble radio stations. |
| `POLL_MS` | `1500` | Base check interval. A playing room is checked every 2 intervals, idle rooms and volumes every 10, and a room that doesn't answer backs off up to a minute, to keep traffic on the Sonos wireless mesh low. |

The app has no login, so keep it on your home network and don't forward its port to the internet.

## Development

```sh
cd app
npm test          # end-to-end tests against a pretend 8-room Sonos household
node test/seed-history.js data   # optional: 60 days of pretend listening for My Flow and Stats
npm run mock      # start the pretend speakers + Jellyfin (127.0.0.11–18, 127.0.0.30)
SONOS_HOSTS=127.0.0.15 JELLYFIN_URL=http://127.0.0.30:8096 JELLYFIN_API_KEY=test-key npm start
```

How it works: `src/sonos.js` speaks UPnP/SOAP to the speakers on port 1400 (topology, transport, queue, volume, favourites). `src/apple.js` searches Apple's public catalogue API and builds the Sonos Apple Music URIs (service 204). `src/jellyfin.js` maps your library and builds stream URLs the speakers can play. `src/lastfm.js` follows playback in every room and scrobbles with a saved retry queue. `src/info.js` gathers artist/album info and large covers. `src/server.js` serves the API and collections, pushes live state to the screens with Server-Sent Events, and serves the web app in `public/`.

## Your own Apple Music library

With a paid Apple Developer membership, MusicBox can show your own Apple Music playlists and albums:

1. At developer.apple.com, under Certificates, Identifiers & Profiles, add a **Media ID** (e.g. `media.musicbox`) with MusicKit turned on.
2. Under **Keys**, add a key with **Media Services (MusicKit)** for that Media ID and download the `.p8` file (Apple only lets you download it once).
3. In MusicBox Settings, fill in your Team ID and Key ID and paste the `.p8` contents (or mount the file and set `APPLE_KEY_FILE`).
4. Tap **Sign in with Apple Music** and log in on Apple's page.

Your playlists and albums then appear in the Apple Music tab. Sonos still plays through the Apple Music account linked in the Sonos app, so library songs are played by their catalogue ID; songs you uploaded yourself that aren't in Apple's catalogue are skipped. Apple's sign-in may need the https address rather than a plain http LAN address.

## Spotify

Search Spotify, browse your own playlists and saved albums, and play them on any Sonos room. Sonos plays through the
Spotify account already linked in the Sonos app (MusicBox learns that link from a Spotify favourite, a saved Sonos
playlist or a queue that holds Spotify songs).

1. At developer.spotify.com › Dashboard, **Create app** (any name). Tick **Web API**. Add the Redirect URI
   `https://music.example.com/api/spotify/callback` (your public address, https). Save.
2. Copy the app's **Client ID** into MusicBox Settings › Spotify, then **Sign in with Spotify**. There's no client
   secret: sign-in uses PKCE, and the refresh token stays on your server.

Spotify's Personal tier (new apps) needs the app owner to have Premium and returns at most 10 search results per type.

Amazon Music has no public API, so it can't be searched here. Amazon playlists and albums you star in the Sonos app
show and play under **Favourites**, and now-playing labels them *Amazon Music*.

## Sound settings and Google speakers

- **Sound:** in Rooms, the sliders button on each room sets bass, treble and loudness (and night sound and speech enhancement on a Playbar). "Use bass and treble in every room" copies them to all rooms.
- **Google speakers and displays** (Nest Audio, Nest Hub, Chromecast) are found automatically and listed in Rooms. Select one, then play an album, artist or playlist from Jellyfin. They play on their own (not in sync with Sonos rooms). Apple Music, Sonos favourites and Sonos playlists only play on Sonos.

## Alexa (Echo devices, Alexa mirrors)

Amazon doesn't let apps push music to an Echo, so MusicBox works as a private Alexa skill: say
"Alexa, ask MusicBox to play Rumours" (or "…play music by Fleetwood Mac", "…play my playlist Sunday Morning",
"…shuffle my music"). Pause, resume, next and previous work by voice and with the device's buttons.
By voice it plays your **Jellyfin** library.

It needs MusicBox reachable over https (for example a Cloudflare Tunnel), because Amazon's servers call it.

1. **Let Amazon through the login, and only to the Alexa port.** With `ALEXA_PORT: "8081"` (the default in
   docker-compose.yml), the skill is served on its own port that has nothing else on it.
   - In the Cloudflare Tunnel, add a public hostname rule *above* the main one: same hostname, path `^/alexa(/stream/.*)?$`,
     service `http://localhost:8081`.
   - In Cloudflare Zero Trust › Access, add an application for `music.example.com/alexa` with a **Bypass** policy for Everyone.
     Everything else stays behind your login.
   MusicBox checks Amazon's signature on every `/alexa` request, only serves songs through signed links that expire,
   and refuses any path with `..`, encoded slashes or backslashes.
2. **Create the skill** at developer.amazon.com › Alexa › Create skill: name *MusicBox*, *Custom* model,
   *Provision your own* backend, *Start from scratch*.
3. **Interfaces:** turn on **Audio Player**.
4. **JSON Editor:** paste [`alexa/interaction-model.json`](alexa/interaction-model.json), then *Save* and *Build*.
5. **Endpoint:** HTTPS, `https://music.example.com/alexa`, certificate option
   *My development endpoint is a sub-domain of a domain that has a wildcard certificate from a certificate authority*
   (Cloudflare's certificate is a wildcard; pick *trusted certificate authority* only if yours names the exact host).
6. **Test tab:** set testing to *Development*. The skill then works on every Alexa device on your Amazon account, with no publishing.
7. In MusicBox Settings › Alexa, enter the public address and the skill ID (shown at the top of the skill's page).

### Echos as speakers in Rooms

Settings › *Alexa speakers in Rooms* › **Sign in to Amazon** lists your Echos (and other Alexa speakers) next to the Sonos rooms.

- **Unofficial.** Amazon has no supported way for an app to start music on an Echo, so this uses the
  [alexa-remote2](https://www.npmjs.com/package/alexa-remote2) package, which signs in the way the Alexa app does. Amazon can
  change it, and may ask for a new sign-in.
- **Signing in** opens Amazon's page through MusicBox at `http://<server>:3467`, only for up to 10 minutes while you sign in. Do it at
  home, on a computer without the Alexa app. Between your browser and MusicBox it is plain http on your own network. The
  sign-in (not your password) is kept in `/data/amazon.json`; *Sign out* deletes it. To also remove it at Amazon, deregister the
  *MusicBox* device in your Amazon account.
- **Jellyfin** plays exactly what you pick, through the skill above, so the skill must be working.
- **Apple Music and Spotify** are asked for by name ("play the album Rumours by Fleetwood Mac on apple music"), from the account
  linked in the Alexa app. Alexa picks the match, and a tapped song plays on its own.
- Echos play on their own, not in sync with Sonos rooms. There is no queueing, shuffle button, seek or Endless Mix on them, and
  multi-room groups aren't listed. Only Jellyfin music that MusicBox plays on an Echo is scrobbled.
