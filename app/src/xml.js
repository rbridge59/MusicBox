// Tiny XML helpers. Sonos responses are small and predictable, so a few
// regular expressions are enough and keep the app free of dependencies.

export function escapeXml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function unescapeXml(s) {
  return String(s ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

// First <tag ...>value</tag> (namespace prefix optional), unescaped.
export function tag(xml, name) {
  if (!xml) return '';
  const re = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i');
  const m = re.exec(xml);
  return m ? unescapeXml(m[1]) : '';
}

// Raw inner XML of the first <tag>, not unescaped.
export function rawTag(xml, name) {
  if (!xml) return '';
  const re = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i');
  const m = re.exec(xml);
  return m ? m[1] : '';
}

export function attr(fragment, name) {
  const m = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(fragment || '');
  return m ? unescapeXml(m[1]) : '';
}

// All elements <name ...>...</name> or <name .../> as raw strings.
export function elements(xml, name) {
  const out = [];
  if (!xml) return out;
  const re = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*?)?(?:/>|>[\\s\\S]*?</(?:[\\w-]+:)?${name}>)`, 'gi');
  let m;
  while ((m = re.exec(xml))) out.push(m[0]);
  return out;
}

// Parse a DIDL-Lite document into simple objects.
export function parseDidl(didl) {
  if (!didl || !didl.includes('DIDL')) return [];
  const items = [...elements(didl, 'item'), ...elements(didl, 'container')];
  return items.map((x) => {
    const open = /^<[^>]*>/.exec(x)?.[0] || '';
    const res = /<res([^>]*)>([\s\S]*?)<\/res>/i.exec(x);
    const r = rawTag(x, 'resMD');
    return {
      id: attr(open, 'id'),
      parentId: attr(open, 'parentID'),
      title: tag(x, 'title'),
      artist: tag(x, 'creator') || tag(x, 'artist') || tag(x, 'albumArtist'),
      album: tag(x, 'album'),
      art: tag(x, 'albumArtURI'),
      cls: tag(x, 'class'),
      uri: res ? unescapeXml(res[2]) : '',
      protocolInfo: res ? attr(res[1], 'protocolInfo') : '',
      duration: res ? attr(res[1], 'duration') : '',
      streamContent: tag(x, 'streamContent'),
      radioShow: tag(x, 'radioShowMd'),
      resMD: r ? unescapeXml(r) : '',
      desc: tag(x, 'description'),
      type: tag(x, 'type'),
    };
  });
}

export function hmsToSeconds(s) {
  if (!s || s === 'NOT_IMPLEMENTED') return 0;
  const parts = s.split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

export function secondsToHms(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
