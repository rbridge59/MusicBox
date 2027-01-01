// A pretend alexa-remote2: same calls as the real package, no network.
// "open music box" makes the pretend Echo open the real skill endpoint, like Amazon does.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';

const KITCHEN = { serialNumber: 'ECHO1', accountName: 'Study', deviceFamily: 'ROOK', deviceTypeFriendlyName: 'Echo Dot', online: true, capabilities: ['AUDIO_PLAYER', 'VOLUME_SETTING'], clusterMembers: [] };
const record = (o) => fs.appendFileSync(process.env.ECHO_MOCK_LOG, `${JSON.stringify(o)}\n`);

export default class MockRemote extends EventEmitter {
  init(options, cb) {
    record({ init: { setupProxy: options.setupProxy, saved: !!options.cookie } });
    const ok = () => {
      this.cookieData = { refreshToken: 'refresh-secret', localCookie: 'csrf=1' };
      this.macDms = { a: 1 };
      this.emit('cookie');
      cb();
    };
    if (options.cookie) return setTimeout(ok, 5);
    cb(new Error(`Please open http://${options.proxyOwnIp}:${options.proxyPort}/ with your browser`));
    return setTimeout(ok, 300); // the person signs in
  }
  stop() {}
  stopProxyServer() {}
  getDevices(cb) {
    cb(null, { devices: [KITCHEN,
      { ...KITCHEN, serialNumber: 'ECHO2', accountName: 'Hallway Show' },
      { ...KITCHEN, serialNumber: 'G', accountName: 'Everywhere', deviceFamily: 'WHA', clusterMembers: ['ECHO1'] },
      { ...KITCHEN, serialNumber: 'P', accountName: 'Phone', deviceFamily: 'VOX' }] });
  }
  getAllDeviceVolumes(cb) { cb(null, { volumes: [{ dsn: 'ECHO1', speakerVolume: 35, speakerMuted: false }] }); }
  getPlayerInfo(serial, cb) {
    cb(null, { playerInfo: serial === 'ECHO2' ? { state: 'PLAYING', infoText: { title: 'Dreams', subText1: 'Fleetwood Mac', subText2: 'Rumours' }, progress: { mediaProgress: 10, mediaLength: 200 }, provider: { providerName: 'Apple Music' } } : { state: 'IDLE' } });
  }
  sendCommand(serial, command, value, cb) { record({ serial, command }); cb(null, {}); }
  sendSequenceCommand(serial, command, value, cb) {
    record({ serial, command, value });
    cb(null, {});
    if (value === 'open music box' && !fs.existsSync(`${process.env.ECHO_MOCK_LOG}.deaf`)) {
      fetch(`${process.env.PUBLIC_URL}/alexa`, { method: 'POST', body: JSON.stringify({ context: { System: { application: { applicationId: process.env.ALEXA_SKILL_ID }, device: { deviceId: `skill-${serial}` } } }, request: { type: 'LaunchRequest', timestamp: new Date().toISOString() } }) })
        .then((r) => r.json()).then((j) => record({ serial, played: j.response.directives?.[0]?.audioItem?.stream?.token }));
    }
  }
}
