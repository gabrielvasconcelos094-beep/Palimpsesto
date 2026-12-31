/**
 * Android simulado para os testes de interface: a página roda com a PONTE REAL do Capacitor
 * (native-bridge.js do pacote) e os plugins respondem daqui, com o comportamento do código nativo
 * que importa (permissão, alarme exato, canais, arquivos). Existe porque, no navegador comum, os
 * caminhos nativos nem são executados — foi assim que o lembrete da 1.19 passou nos testes e não
 * funcionava no celular (ver ARQUITETURA §27).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const BRIDGE = readFileSync(require.resolve('@capacitor/android/package.json').replace('package.json', 'capacitor/src/main/assets/native-bridge.js'), 'utf8');

const METHODS = {
  LocalNotifications: ['checkPermissions', 'requestPermissions', 'schedule', 'cancel', 'getPending', 'createChannel', 'deleteChannel', 'listChannels', 'areEnabled', 'removeDeliveredNotificationsById'],
  Filesystem: ['mkdir', 'rmdir', 'readdir', 'readFile', 'writeFile', 'deleteFile', 'rename', 'stat'],
  Share: ['share', 'canShare'],
  App: ['minimizeApp', 'exitApp', 'getInfo'],
  StatusBar: ['setStyle', 'setBackgroundColor'],
  PalimpsestoSecurity: ['biometricStatus', 'authenticate', 'setPrivacyScreen', 'openNotificationSettings'],
  PalimpsestoWidgets: ['updateWidgets', 'setToday', 'consumeLaunchAction'],
};
const HEADERS = Object.entries(METHODS).map(([name, list]) => ({
  name,
  methods: [...list.map((m) => ({ name: m, rtype: 'promise' })), { name: 'addListener' }, { name: 'removeListener' }],
}));
class NativeError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** Liga o Android simulado a uma página ainda não aberta. `device` é o estado, legível pelos testes. */
export async function installNative(page, opts = {}) {
  const device = {
    /** O que a pessoa responde quando o Android pergunta: 'granted' ou 'denied'. */
    answer: 'granted',
    permission: 'prompt',
    asked: 0,
    /** Quantas vezes o app abriu a tela "Alarmes e lembretes" do sistema (deve ser sempre 0). */
    exactAlarmScreens: 0,
    settingsOpened: 0,
    channels: new Map([['default', { id: 'default', name: 'Default' }]]),
    scheduled: new Map(),
    files: new Map(),
    shares: [],
    shareResult: 'ok',
    calls: [],
    listeners: [],
    launchAction: null,
    failReads: false,
    ...opts,
  };
  const at = (o, k = 'path', d = 'directory') => `${o[d] ?? ''}/${o[k]}`.replace(/\/+$/, '');
  const missing = () => {
    throw new NativeError('File does not exist.', 'OS-PLUG-FILE-0008');
  };
  const impl = {
    'LocalNotifications.checkPermissions': () => ({ display: device.permission }),
    'LocalNotifications.requestPermissions': () => {
      if (device.permission === 'prompt') {
        device.asked++;
        device.permission = device.answer;
      }
      return { display: device.permission };
    },
    'LocalNotifications.schedule': (o) => {
      if (device.permission !== 'granted') {
        impl['LocalNotifications.requestPermissions'](); // o plugin pergunta sozinho ao agendar
        if (device.permission !== 'granted') throw new NativeError('Notifications not enabled on this device');
      }
      // Padrão do plugin: alarme exato. Sem a permissão (que o app não declara), abre a tela do sistema.
      if (o.notifications.some((n) => n.isExactNotification !== false)) device.exactAlarmScreens++;
      for (const n of o.notifications) {
        if (!(Number.isInteger(n.id) && Math.abs(n.id) < 2 ** 31)) throw new NativeError('Invalid id');
        // Canal desconhecido: o Android descarta a notificação em silêncio.
        if (n.channelId && !device.channels.has(n.channelId)) continue;
        device.scheduled.set(n.id, n);
      }
      return { notifications: o.notifications.map((n) => ({ id: n.id })) };
    },
    'LocalNotifications.cancel': (o) => void o.notifications.forEach((n) => device.scheduled.delete(n.id)),
    'LocalNotifications.getPending': () => ({ notifications: [...device.scheduled.values()] }),
    'LocalNotifications.createChannel': (o) => void device.channels.set(o.id, o),
    'LocalNotifications.deleteChannel': (o) => void device.channels.delete(o.id),
    'LocalNotifications.listChannels': () => ({ channels: [...device.channels.values()] }),
    'LocalNotifications.areEnabled': () => ({ value: device.permission === 'granted' }),
    'LocalNotifications.removeDeliveredNotificationsById': () => undefined,
    'Filesystem.mkdir': () => undefined,
    'Filesystem.rmdir': (o) => {
      const p = at(o) + '/';
      const hit = [...device.files.keys()].filter((k) => k.startsWith(p));
      if (!hit.length) missing();
      hit.forEach((k) => device.files.delete(k));
    },
    'Filesystem.readdir': (o) => {
      if (device.failReads) throw new NativeError('EIO', 'OS-PLUG-FILE-0013');
      const p = at(o) + '/';
      return { files: [...device.files.keys()].filter((k) => k.startsWith(p)).map((k) => ({ name: k.slice(p.length), type: 'file', size: device.files.get(k).length })) };
    },
    'Filesystem.readFile': (o) => {
      if (device.failReads) throw new NativeError('EIO', 'OS-PLUG-FILE-0013');
      return device.files.has(at(o)) ? { data: device.files.get(at(o)) } : missing();
    },
    'Filesystem.writeFile': (o) => (device.files.set(at(o), o.data), { uri: `file:///data/${at(o)}` }),
    'Filesystem.deleteFile': (o) => (device.files.delete(at(o)) ? undefined : missing()),
    'Filesystem.rename': (o) => {
      const from = at(o, 'from');
      const to = at(o, 'to', 'toDirectory');
      if (!device.files.has(from)) missing();
      device.files.set(to, device.files.get(from));
      device.files.delete(from);
    },
    'Share.share': (o) => {
      device.shares.push(o);
      if (device.shareResult !== 'ok') throw new NativeError('Share canceled');
      return { activityType: 'com.android.drive' };
    },
    'App.minimizeApp': () => undefined,
    'App.getInfo': () => ({ version: '0' }),
    'StatusBar.setStyle': () => undefined,
    'StatusBar.setBackgroundColor': () => undefined,
    'PalimpsestoSecurity.biometricStatus': () => ({ available: false }),
    'PalimpsestoSecurity.setPrivacyScreen': () => undefined,
    'PalimpsestoSecurity.openNotificationSettings': () => void device.settingsOpened++,
    'PalimpsestoWidgets.updateWidgets': () => undefined,
    'PalimpsestoWidgets.setToday': () => undefined,
    'PalimpsestoWidgets.consumeLaunchAction': () => {
      const action = device.launchAction;
      device.launchAction = null;
      return { action };
    },
  };
  await page.exposeFunction('__native', async (raw) => {
    const { callbackId, pluginId, methodName, options } = JSON.parse(raw);
    const key = `${pluginId}.${methodName}`;
    device.calls.push(key);
    const base = { callbackId, pluginId, methodName, save: false };
    if (methodName === 'addListener') return void device.listeners.push({ callbackId, pluginId, event: options.eventName });
    if (methodName === 'removeListener') return void (device.listeners = device.listeners.filter((l) => l.callbackId !== options.callbackId));
    try {
      if (!impl[key]) throw new NativeError(`${key} não existe no Android simulado`, 'UNIMPLEMENTED');
      return { ...base, success: true, data: (await impl[key](options ?? {})) ?? {} };
    } catch (e) {
      return { ...base, success: false, error: { message: e.message, code: e.code } };
    }
  });
  await page.addInitScript(`
    window.Capacitor = { DEBUG: false, isLoggingEnabled: false, Plugins: {} };
    window.androidBridge = { postMessage: (m) => window.__native(m).then((r) => r && window.Capacitor.fromNative(r)) };
    ${BRIDGE};
    window.Capacitor.PluginHeaders = ${JSON.stringify(HEADERS)};
  `);
  /** Dispara um evento nativo (toque na notificação, voltar ao app…). */
  device.emit = async (pluginId, event, data = {}) => {
    const targets = device.listeners.filter((l) => l.pluginId === pluginId && l.event === event);
    for (const l of targets)
      await page.evaluate((r) => window.Capacitor.fromNative(r), { callbackId: l.callbackId, pluginId, methodName: 'addListener', success: true, save: true, data });
    return targets.length;
  };
  device.reset = () => (device.listeners = []); // ao recarregar a página
  return device;
}
