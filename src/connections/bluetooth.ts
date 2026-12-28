import { handshake, lines, normalizeId, writer } from './link';
import type { Peripheral, Uuids } from './protocol';

export const bluetoothAvailable = true;
type Manager = typeof import('react-native-ble-manager').default;
let manager: Manager | undefined;
async function radio(signal: AbortSignal) {
  if (!manager) {
    try {
      const library = require('react-native-ble-manager') as typeof import('react-native-ble-manager');
      await library.default.start({ showAlert: false, discoverIncludedServices: false });
      manager = library.default;
    } catch { throw new Error('Для Bluetooth нужна сборка приложения с модулем BLE.'); }
  }
  let state = await manager.checkState();
  const started = Date.now();
  while ((state === 'unknown' || state === 'resetting') && !signal.aborted && Date.now() - started < 25000) {
    await new Promise(resolve => setTimeout(resolve, 300));
    state = await manager.checkState();
  }
  if (state === 'unauthorized') throw new Error('Разрешите Bluetooth в настройках iPad.');
  if (state !== 'on') throw new Error('Проверьте, включён ли Bluetooth на iPad.');
  return manager;
}

export async function scanBluetooth(ids: Uuids, signal: AbortSignal): Promise<Peripheral[]> {
  const ble = await radio(signal);
  if (signal.aborted) return [];
  const devices = new Map<string, Peripheral>();
  const onDevice = ble.onDiscoverPeripheral(device => {
    if (device.advertising?.isConnectable === false) return;
    devices.set(device.id, {
      id: device.id, name: device.name || device.advertising?.localName || 'Контроллер ' + device.id.slice(-6), rssi: device.rssi,
    });
  });
  let finish!: () => void;
  const stopped = new Promise<void>(resolve => { finish = resolve; });
  const onStop = ble.onStopScan(finish);
  signal.addEventListener('abort', finish);
  const timeout = setTimeout(finish, 8500);
  try {
    await ble.scan({ seconds: 6, serviceUUIDs: [ids.service] });
    await stopped;
    return Array.from(devices.values()).sort((a, b) => (b.rssi ?? -127) - (a.rssi ?? -127));
  } finally {
    clearTimeout(timeout);
    onDevice.remove();
    onStop.remove();
    signal.removeEventListener('abort', finish);
    await ble.stopScan().catch(() => undefined);
  }
}
function sameId(uuid: string, match: string) {
  try { return normalizeId(uuid) === match; } catch { return false; }
}
export function connectBluetooth(peripheral: Peripheral, ids: Uuids, signal: AbortSignal) {
  const id = peripheral.id;
  return handshake('BLE', peripheral.name, signal, async sink => {
    const ble = await radio(signal);
    if (sink.closed()) throw new Error('Подключение отменено.');
    const push = lines(sink.receive);
    const onData = ble.onDidUpdateValueForCharacteristic(event => {
      if (event.peripheral === id && sameId(event.service, ids.service) && sameId(event.characteristic, ids.notify)) push(event.value);
    });
    const onLost = ble.onDisconnectPeripheral(event => {
      if (event.peripheral === id) sink.fail('Контроллер Bluetooth отключён.');
    });
    const close = () => {
      onData.remove();
      onLost.remove();
      signal.removeEventListener('abort', close);
      void ble.disconnect(id).catch(() => undefined);
    };
    signal.addEventListener('abort', close);
    const timeout = setTimeout(close, 11500);
    try {
      await ble.connect(id);
      if (sink.closed()) throw new Error();
      const info = await ble.retrieveServices(id);
      const output = !!ids.write && info.characteristics?.find(x =>
        sameId(x.service, ids.service) && sameId(x.characteristic, ids.write) && x.properties?.Write != null);
      await ble.startNotification(id, ids.service, ids.notify);
      const send = output ? writer(bytes => ble.write(id, ids.service, ids.write, Array.from(bytes), 20), sink) : undefined;
      return { close, send };
    } catch {
      close();
      throw new Error('Проверьте соединение и UUID сервиса и уведомлений.');
    } finally { clearTimeout(timeout); }
  });
}
