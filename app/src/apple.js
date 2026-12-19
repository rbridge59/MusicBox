// Apple Music catalogue search (Apple's public iTunes Search API, no login)
// plus the URIs Sonos needs to stream those songs/albums itself through the
// Apple Music account already linked in the Sonos app (service id 204).

import { escapeXml } from './xml.js';

const DEFAULT_TOKEN = 'SA_RINCON52231_X_#Svc52231-0-Token';
const SEARCH_BASE = process.env.APPLE_SEARCH_BASE || 'https://itunes.apple.com';
const CHART_BASE = process.env.APPLE_CHART_BASE || 'https://rss.applemarketingtools.com';

function art(url, size = 600) {
  return url ? url.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, `/${size}x${size}bb.jpg`) : '';
}

async function itunes(path, params) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${SEARCH_BASE}/${path}?${qs}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Apple Music search failed (${res.status})`);
  return (await res.json()).results || [];
}

const song = (r) => ({
  type: 'song', source: 'apple', id: String(r.trackId), title: r.trackName, artist: r.artistName,
  album: r.collectionName, albumId: String(r.collectionId), art: art(r.artworkUrl100),
  duration: Math.round((r.trackTimeMillis || 0) / 1000), explicit: r.trackExplicitness === 'explicit',
});
const album = (r) => ({
  type: 'album', source: 'apple', id: String(r.collectionId), title: r.collectionName, artist: r.artistName,
  art: art(r.artworkUrl100), year: (r.releaseDate || '').slice(0, 4), released: (r.releaseDate || '').slice(0, 10), tracks: r.trackCount,
});
const artist = (r) => ({ type: 'artist', source: 'apple', id: String(r.artistId), title: r.artistName, subtitle: r.primaryGenreName || '' });

export class AppleMusic {
  constructor(getConfig) { this.getConfig = getConfig; }

  get country() { return (this.getConfig().appleCountry || 'GB').toLowerCase(); }

  async search(term) {
    const base = { term, country: this.country, media: 'music' };
    const [songs, albums, artists] = await Promise.all([
      itunes('search', { ...base, entity: 'song', limit: 30 }),
      itunes('search', { ...base, entity: 'album', limit: 24 }),
      itunes('search', { ...base, entity: 'musicArtist', limit: 10 }),
    ]);
    return {
      songs: songs.filter((r) => r.wrapperType === 'track').map(song),
      albums: albums.filter((r) => r.collectionType === 'Album' || r.wrapperType === 'collection').map(album),
      artists: artists.filter((r) => r.artistId).map(artist),
    };
  }

  async searchSongs(term, limit = 10) {
    const rows = await itunes('search', { term, country: this.country, media: 'music', entity: 'song', limit });
    return rows.filter((r) => r.wrapperType === 'track').map(song);
  }

  async album(id) {
    const rows = await itunes('lookup', { id, entity: 'song', country: this.country });
    const head = rows.find((r) => r.wrapperType === 'collection');
    const tracks = rows.filter((r) => r.wrapperType === 'track').map(song);
    return { ...(head ? album(head) : { id, title: 'Album' }), items: tracks };
  }

  async artist(id) {
    const rows = await itunes('lookup', { id, entity: 'album', limit: 60, country: this.country });
    const head = rows.find((r) => r.wrapperType === 'artist');
    const albums = rows.filter((r) => r.wrapperType === 'collection').map(album);
    albums.sort((a, b) => (b.released || '').localeCompare(a.released || ''));
    return { ...(head ? artist(head) : { id, title: 'Artist' }), items: albums };
  }

  // Apple's public "most played" chart, used as the landing page.
  async top() {
    const res = await fetch(`${CHART_BASE}/api/v2/${this.country}/music/most-played/30/albums.json`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Apple Music chart failed (${res.status})`);
    const feed = (await res.json()).feed || {};
    return (feed.results || []).map((r) => ({
      type: 'album', source: 'apple', id: String(r.id), title: r.name, artist: r.artistName,
      art: art(r.artworkUrl100), year: (r.releaseDate || '').slice(0, 4), released: (r.releaseDate || '').slice(0, 10),
    }));
  }

  // ---- Sonos URIs ----
  sonosItem(type, id, title, account) {
    const sn = account?.sn || this.getConfig().appleSn || '1';
    const token = account?.token || DEFAULT_TOKEN;
    const cls = type === 'album' ? 'object.container.album.musicAlbum' : 'object.item.audioItem.musicTrack';
    const metaId = type === 'album' ? `0004206calbum%3a${id}` : `00032020song%3a${id}`;
    const parent = type === 'album' ? '00020000album%3a' : '0004206calbum%3a';
    const uri = type === 'album'
      ? `x-rincon-cpcontainer:0004206calbum%3a${id}`
      : `x-sonos-http:song%3a${id}.mp4?sid=204&flags=8224&sn=${sn}`;
    const metadata = '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
      + 'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
      + `<item id="${metaId}" parentID="${parent}" restricted="true"><dc:title>${escapeXml(title || '')}</dc:title>`
      + `<upnp:class>${cls}</upnp:class>`
      + `<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">${escapeXml(token)}</desc></item></DIDL-Lite>`;
    return { uri, metadata };
  }
}
