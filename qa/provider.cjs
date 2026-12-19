const { EventEmitter } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const appRequire = require('node:module').createRequire('/app/package.json');
const wa = appRequire('whatsapp-web.js');
class Fake extends EventEmitter {
  async initialize() {
    this.info = { pushname: 'QA Test', wid: { user: '56900000000' } };
    this.emit('qr', 'qa-qr');
    await delay(1000);
    this.emit('authenticated');
    await delay(500);
    this.emit('ready');
    const base = {
      body: 'qa-inbound DM',
      from: '56922220001@c.us',
      id: { _serialized: 'test:direct' },
      getChat: async () => ({ name: 'QA contacto' }),
    };
    const group = {
      ...base,
      id: { _serialized: 'test:group' },
      body: 'qa-inbound Grupo',
      from: '123@g.us',
      author: '56911110002@c.us',
      getChat: async () => ({ name: 'QA Grupo' }),
    };
    this.emit('message', base);
    this.emit('message', group);
    this.emit('message', { ...base, id: { _serialized: 'qa:echo' }, fromMe: true });
    this.emit('message', { ...base, id: { _serialized: 'qa:status' }, isStatus: true });
    await delay(1500);
    this.emit('message', group);
  }
  async getNumberId(to) {
    // The dispatch walkthrough uses the seeded supplier on the isolated fake worker.
    if (to === '56933330001') return { _serialized: 'qa-supplier@c.us' };
    return to === '56900000000' ? { _serialized: 'qa@c.us' } : null;
  }
  async sendMessage(id, text, opts) {
    await delay(1700);
    return { id: { _serialized: 'qa:sent' }, ack: text === 'negative' ? -1 : 1 };
  }
  async destroy() {}
}
wa.Client = Fake;
appRequire('./worker-wa/dist/main.js');
