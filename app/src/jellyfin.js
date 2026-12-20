// Jellyfin music library. The speakers stream straight from Jellyfin; this
// app only builds the URLs and hands them to Sonos.

import { escapeXml } from './xml.js';

// What Sonos S1 can play natively: up to 16-bit / 48 kHz.
const NATIVE = { mp3: 'audio/mpeg', flac: 'audio/flac', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', ogg: 'application/ogg', wav: 'audio/wav' };

export class Jellyfin {
  constructor(getConfig) {
    this.getConfig = getConfig;
    this.userId = null;
    this.userKey = '';
  }

  get base() { return (this.getConfig().jellyfinUrl || '').replace(/\/+$/, ''); }
  get key() { return this.getConfig().jellyfinApiKey || ''; }
  get configured() { return !!(this.base && this.key); }
  // Jellyfin 10.11+ refuses the old X-Emby-Token header and api_key= by default.
  authHeader() { return `MediaBrowser Token="${this.key}"`; }

  async api(path, params = {}) {
    if (!this.configured) throw Object.assign(new Error('Jellyfin is not set up yet. Open Settings to add it.'), { status: 400 });
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')).toString();
    const res = await fetch(`${this.base}${path}${qs ? `?${qs}` : ''}`, {
      headers: { Authorization: this.authHeader(), Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (res.status === 401) throw Object.assign(new Error('Jellyfin rejected the API key'), { status: 502 });
    if (!res.ok) throw Object.assign(new Error(`Jellyfin error ${res.status}`), { status: 502 });
    return res.json();
  }

  async user() {
    const wanted = (this.getConfig().jellyfinUser || '').toLowerCase();
    const cacheKey = `${this.base}|${this.key}|${wanted}`;
    if (this.userId && this.userKey === cacheKey) return this.userId;
    const users = await this.api('/Users');
    const u = users.find((x) => wanted && (x.Name.toLowerCase() === wanted || x.Id === wanted))
      || users.find((x) => x.Policy?.IsAdministrator) || users[0];
    if (!u) throw new Error('No Jellyfin users found');
    this.userId = u.Id;
    this.userKey = cacheKey;
    return u.Id;
  }

  async test() {
    const info = await this.api('/System/Info');
    const uid = await this.user();
    return { ok: true, server: info.ServerName, version: info.Version, userId: uid };
  }

  image(id, tagValue, size = 600) {
    if (!id) return '';
    return `${this.base}/Items/${id}/Images/Primary?maxHeight=${size}&quality=90${tagValue ? `&tag=${tagValue}` : ''}`;
  }

  map(it) {
    const artist = (it.AlbumArtist || (it.Artists || []).join(', ') || '');
    const albumArtId = it.ImageTags?.Primary ? it.Id : (it.AlbumId || '');
    const albumArtTag = it.ImageTags?.Primary || it.AlbumPrimaryImageTag || '';
    switch (it.Type) {
      case 'Audio':
        return {
          type: 'song', source: 'jellyfin', id: it.Id, title: it.Name, artist: (it.Artists || []).join(', ') || artist,
          album: it.Album || '', albumId: it.AlbumId || '', art: this.image(albumArtId, albumArtTag),
          duration: Math.round((it.RunTimeTicks || 0) / 1e7), number: it.IndexNumber,
        };
      case 'MusicAlbum':
        return {
          type: 'album', source: 'jellyfin', id: it.Id, title: it.Name, artist, art: this.image(it.Id, it.ImageTags?.Primary),
          year: it.ProductionYear ? String(it.ProductionYear) : '',
          released: (it.PremiereDate || '').slice(0, 10) || (it.ProductionYear ? String(it.ProductionYear) : ''),
          overview: it.Overview || '', genres: it.Genres || [],
        };
      case 'MusicArtist':
        return { type: 'artist', source: 'jellyfin', id: it.Id, title: it.Name, art: it.ImageTags?.Primary ? this.image(it.Id, it.ImageTags.Primary) : '', overview: it.Overview || '' };
      case 'Playlist':
        return { type: 'playlist', source: 'jellyfin', id: it.Id, title: it.Name, subtitle: it.ChildCount ? `${it.ChildCount} tracks` : 'Playlist', art: this.image(it.Id, it.ImageTags?.Primary) };
      default:
        return null;
    }
  }

  async items(params) {
    const uid = await this.user();
    const r = await this.api(`/Users/${uid}/Items`, { Recursive: true, Fields: 'PrimaryImageAspectRatio,ChildCount,MediaSources,PremiereDate,Overview,Genres', EnableImageTypes: 'Primary', ...params });
    return { items: (r.Items || []).map((x) => this.map(x)).filter(Boolean), total: r.TotalRecordCount || 0 };
  }

  albums({ start = 0, sort = 'released' } = {}) {
    const bySort = { released: ['PremiereDate,ProductionYear,SortName', 'Descending'], recent: ['DateCreated,SortName', 'Descending'], name: ['SortName', 'Ascending'], artist: ['AlbumArtist,SortName', 'Ascending'], year: ['ProductionYear,SortName', 'Descending'] };
    const [SortBy, SortOrder] = bySort[sort] || bySort.released;
    return this.items({ IncludeItemTypes: 'MusicAlbum', SortBy, SortOrder, StartIndex: start, Limit: 120 });
  }

  async artists({ start = 0 } = {}) {
    const uid = await this.user();
    const r = await this.api('/Artists/AlbumArtists', { UserId: uid, SortBy: 'SortName', SortOrder: 'Ascending', StartIndex: start, Limit: 200, Fields: 'PrimaryImageAspectRatio', EnableImageTypes: 'Primary' });
    return { items: (r.Items || []).map((x) => this.map({ ...x, Type: 'MusicArtist' })), total: r.TotalRecordCount || 0 };
  }

  playlists() {
    return this.items({ IncludeItemTypes: 'Playlist', SortBy: 'SortName', SortOrder: 'Ascending', MediaTypes: 'Audio' });
  }

  async album(id) {
    const uid = await this.user();
    const head = await this.api(`/Users/${uid}/Items/${id}`, { Fields: 'Overview,Genres,PremiereDate' });
    const { items } = await this.items({ ParentId: id, IncludeItemTypes: 'Audio', SortBy: 'ParentIndexNumber,IndexNumber,SortName' });
    return { ...this.map(head), items };
  }

  async artist(id) {
    const uid = await this.user();
    const head = await this.api(`/Users/${uid}/Items/${id}`);
    const { items } = await this.items({ IncludeItemTypes: 'MusicAlbum', AlbumArtistIds: id, SortBy: 'PremiereDate,ProductionYear,SortName', SortOrder: 'Descending' });
    return { ...this.map({ ...head, Type: 'MusicArtist' }), items };
  }

  async playlist(id) {
    const uid = await this.user();
    const head = await this.api(`/Users/${uid}/Items/${id}`);
    const r = await this.api(`/Playlists/${id}/Items`, { UserId: uid, Fields: 'MediaSources', EnableImageTypes: 'Primary' });
    return { ...this.map(head), items: (r.Items || []).map((x) => this.map(x)).filter(Boolean) };
  }

  async search(term) {
    const uid = await this.user();
    const [main, artists] = await Promise.all([
      this.items({ SearchTerm: term, IncludeItemTypes: 'Audio,MusicAlbum,Playlist', Limit: 80 }),
      this.api('/Artists', { SearchTerm: term, UserId: uid, Limit: 12, EnableImageTypes: 'Primary' }),
    ]);
    return {
      songs: main.items.filter((x) => x.type === 'song'),
      albums: main.items.filter((x) => x.type === 'album'),
      playlists: main.items.filter((x) => x.type === 'playlist'),
      artists: (artists.Items || []).map((x) => this.map({ ...x, Type: 'MusicArtist' })),
    };
  }

  // Track list for an album/playlist/song with full media info, ready for Sonos.
  async tracksFor(type, id) {
    if (type === 'song') {
      const uid = await this.user();
      return [await this.api(`/Users/${uid}/Items/${id}`, { Fields: 'MediaSources' })];
    }
    if (type === 'playlist') {
      const uid = await this.user();
      return (await this.api(`/Playlists/${id}/Items`, { UserId: uid, Fields: 'MediaSources' })).Items || [];
    }
    const uid = await this.user();
    if (type === 'artist') {
      return (await this.api(`/Users/${uid}/Items`, {
        Recursive: true, IncludeItemTypes: 'Audio', ArtistIds: id, SortBy: 'Album,ParentIndexNumber,IndexNumber', Fields: 'MediaSources', Limit: 500,
      })).Items || [];
    }
    return (await this.api(`/Users/${uid}/Items`, {
      ParentId: id, Recursive: true, IncludeItemTypes: 'Audio', SortBy: 'ParentIndexNumber,IndexNumber,SortName', Fields: 'MediaSources',
    })).Items || [];
  }

  streamFor(it) {
    const src = (it.MediaSources || [])[0] || {};
    const audio = (src.MediaStreams || []).find((s) => s.Type === 'Audio') || {};
    const container = String(src.Container || it.Container || '').toLowerCase().split(',')[0];
    const sampleRate = audio.SampleRate || 44100;
    const bitDepth = audio.BitDepth || 16;
    const codec = String(audio.Codec || '').toLowerCase();
    const mode = this.getConfig().jellyfinQuality || 'auto';
    const nativeOk = NATIVE[container] && sampleRate <= 48000 && bitDepth <= 16
      && !(container === 'm4a' && codec === 'alac' && bitDepth > 16);
    if (mode !== 'mp3' && nativeOk) {
      const ext = container === 'mp4' ? 'm4a' : container;
      return { url: `${this.base}/Audio/${it.Id}/stream.${ext}?static=true&ApiKey=${encodeURIComponent(this.key)}`, mime: NATIVE[container] };
    }
    if (mode === 'flac' || (mode === 'auto' && (container === 'flac' || codec === 'flac' || codec === 'alac'))) {
      // Hi-res lossless: convert to CD quality FLAC, which every S1 speaker plays.
      return {
        url: `${this.base}/Audio/${it.Id}/stream.flac?audioCodec=flac&maxAudioSampleRate=48000&maxAudioBitDepth=16&ApiKey=${encodeURIComponent(this.key)}`,
        mime: 'audio/flac',
      };
    }
    return { url: `${this.base}/Audio/${it.Id}/stream.mp3?audioCodec=mp3&audioBitRate=320000&maxAudioSampleRate=48000&ApiKey=${encodeURIComponent(this.key)}`, mime: 'audio/mpeg' };
  }

  // For Google Cast devices, which fetch the stream themselves.
  castItem(it) {
    const { url, mime } = this.streamFor(it);
    return {
      url, mime, title: it.Name, artist: (it.Artists || []).join(', ') || it.AlbumArtist || '', album: it.Album || '',
      art: this.image(it.ImageTags?.Primary ? it.Id : it.AlbumId, it.ImageTags?.Primary || it.AlbumPrimaryImageTag) || '',
      duration: Math.round((it.RunTimeTicks || 0) / 1e7),
    };
  }

  sonosItem(it) {
    const { url, mime } = this.streamFor(it);
    const artUrl = this.image(it.ImageTags?.Primary ? it.Id : it.AlbumId, it.ImageTags?.Primary || it.AlbumPrimaryImageTag);
    const artist = (it.Artists || []).join(', ') || it.AlbumArtist || '';
    const dur = Math.round((it.RunTimeTicks || 0) / 1e7);
    const hms = `${Math.floor(dur / 3600)}:${String(Math.floor((dur % 3600) / 60)).padStart(2, '0')}:${String(dur % 60).padStart(2, '0')}`;
    const metadata = '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
      + 'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
      + `<item id="jellyfin-${escapeXml(it.Id)}" parentID="jellyfin" restricted="true">`
      + `<dc:title>${escapeXml(it.Name)}</dc:title><dc:creator>${escapeXml(artist)}</dc:creator>`
      + `<upnp:album>${escapeXml(it.Album || '')}</upnp:album><upnp:albumArtist>${escapeXml(it.AlbumArtist || artist)}</upnp:albumArtist>`
      + (artUrl ? `<upnp:albumArtURI>${escapeXml(artUrl)}</upnp:albumArtURI>` : '')
      + '<upnp:class>object.item.audioItem.musicTrack</upnp:class>'
      + `<res protocolInfo="http-get:*:${mime}:*" duration="${hms}">${escapeXml(url)}</res>`
      + '</item></DIDL-Lite>';
    return { uri: url, metadata };
  }
}
