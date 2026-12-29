import type { Board, Values } from '../model';
import { isMotors, validDevicePort } from '../model';
import { isButtonId } from '../buttons';
import { outputs, type Sample } from '../simulation';

export type LinkKind = 'Wi-Fi' | 'BLE';
export const commandFreshnessMs = 700;
export interface Link {
  kind: LinkKind;
  name: string;
  // A transport is attached only after its first valid telemetry frame.
  listen: (onPacket: (sample: Sample) => void, onLost: (message: string) => void) => void;
  send: (text: string) => void;
  close: () => void;
  canWrite: boolean;
}
export interface Peripheral { id: string; name: string; rssi?: number }
export interface Uuids { service: string; notify: string; write: string }
export const defaults: Uuids = {
  service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  notify: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
  write: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
};
function numeric(value: unknown, devicePorts = false): Values {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([k, v]) =>
    (devicePorts ? validDevicePort(k) : /^[a-zA-Z][a-zA-Z_0-9]{0,39}$/.test(k)) && typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER));
}
export function parsePacket(text: string): Sample | null {
  if (text.length > 16384) return null;
  try {
    const data = JSON.parse(text);
    const encoders = numeric(data.encoders, true);
    const sensors = numeric(data.sensors, true);
    const rpm = numeric(data.rpm, true);
    const camera = numeric(data.camera);
    if (![encoders, sensors, rpm, camera].some(o => Object.keys(o).length)) return null;
    return { encoders, sensors, rpm, camera };
  } catch { return null; }
}
export function buttonPacket(id: string) {
  return isButtonId(id) ? JSON.stringify({ type: 'button', id }) : undefined;
}
export function drivePacket(board: Board, commands: Values, stopped: boolean) {
  const values = outputs(board, stopped ? {} : commands);
  const dc: Values = Object.create(null), bldc: Values = Object.create(null);
  for (const group of board.filter(isMotors)) {
    const target = group.kind === 'dc' ? dc : bldc;
    for (const m of group.motors) target[m.port] = values[m.port] ?? 0;
  }
  return JSON.stringify({ type: stopped ? 'stop' : 'drive', dc, bldc });
}
