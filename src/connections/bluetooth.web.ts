import { handshake, lines, writer } from './link';
import type { Peripheral, Uuids } from './protocol';

interface Characteristic extends EventTarget {
  value?: DataView;
  startNotifications(): Promise<Characteristic>;
  writeValueWithResponse?(bytes: Uint8Array): Promise<void>;
  writeValue?(bytes: Uint8Array): Promise<void>;
  properties?: { write?: boolean };
}
interface BrowserDevice extends EventTarget {
  id: string;
  name?: string;
  gatt?: {
    connect(): Promise<{ getPrimaryService(id: string): Promise<{ getCharacteristic(id: string): Promise<Characteristic> }> }>;
    disconnect(): void;
  };
}
interface BluetoothNavigator extends Navigator {
  bluetooth?: {
    requestDevice(options: { acceptAllDevices: true; optionalServices: string[] }): Promise<BrowserDevice>;
  };
}
const radio = typeof navigator === 'undefined' ? undefined : (navigator as BluetoothNavigator).bluetooth;
const results = new Map<string, BrowserDevice>();
export const bluetoothAvailable = !!radio;
export async function scanBluetooth(ids: Uuids, signal: AbortSignal): Promise<Peripheral[]> {
  if (!radio) throw new Error('Откройте пульт на localhost в Chrome или Edge с поддержкой Web Bluetooth.');
  try {
    const device = await radio.requestDevice({ acceptAllDevices: true, optionalServices: [ids.service] });
    if (signal.aborted) return [];
    results.clear();
    results.set(device.id, device);
    return [{ id: device.id, name: device.name || 'Контроллер BLE' }];
  } catch (e) {
    if (e instanceof Error && e.name === 'NotFoundError') return [];
    throw new Error('Проверьте Bluetooth и разрешения браузера.');
  }
}
export function connectBluetooth(peripheral: Peripheral, ids: Uuids, signal: AbortSignal) {
  return handshake('BLE', peripheral.name, signal, async sink => {
    const device = results.get(peripheral.id);
    const gatt = device?.gatt;
    if (!device || !gatt) throw new Error('Найдите контроллер заново.');
    const push = lines(sink.receive);
    let incoming: Characteristic | undefined;
    const lost = () => sink.fail('Контроллер Bluetooth отключён.');
    const notify = () => {
      const data = incoming?.value;
      if (data) push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    };
    const close = () => {
      device.removeEventListener('gattserverdisconnected', lost);
      incoming?.removeEventListener('characteristicvaluechanged', notify);
      signal.removeEventListener('abort', close);
      gatt.disconnect();
    };
    signal.addEventListener('abort', close);
    try {
      const server = await gatt.connect();
      if (sink.closed()) throw new Error();
      const service = await server.getPrimaryService(ids.service);
      incoming = await service.getCharacteristic(ids.notify);
      const output = ids.write ? await service.getCharacteristic(ids.write).catch(() => undefined) : undefined;
      device.addEventListener('gattserverdisconnected', lost);
      incoming.addEventListener('characteristicvaluechanged', notify);
      await incoming.startNotifications();
      const send = output && output.properties?.write && (output.writeValueWithResponse || output.writeValue) ? writer(async bytes => {
        const write = output.writeValueWithResponse ?? output.writeValue!;
        for (let at = 0; at < bytes.length && !sink.closed(); at += 20) await write.call(output, bytes.slice(at, at + 20));
      }, sink) : undefined;
      return { close, send };
    } catch {
      close();
      throw new Error('Проверьте соединение и UUID сервиса и уведомлений.');
    }
  });
}
