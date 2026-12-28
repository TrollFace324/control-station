import type { Device } from '../devices';
import { format } from '../model';
import { walk, type Block } from './blocks';

export function programPorts(blocks: Block[], devices: ReadonlyMap<string, Device>) {
  const ids = new Set<string>();
  for (const step of walk(blocks)) if ('deviceId' in step && step.deviceId) ids.add(step.deviceId);
  return [...ids].map(id => devices.get(id)?.port).filter(Boolean).join(' · ');
}

export function branchCount(count: number) {
  const digit = count % 10, last = count % 100;
  const word = last >= 11 && last <= 14 ? 'веток' : digit === 1 ? 'ветка' : digit >= 2 && digit <= 4 ? 'ветки' : 'веток';
  return format(count) + ' ' + word;
}

export const numberText = (n: number) => {
  const raw = String(n);
  if (raw.includes('e')) return raw.replace('.', ',');
  return format(n, raw.split('.')[1]?.length ?? 0);
};
export const unitFor = (d?: Device) => !d ? '' : d.kind === 'servo' ? '°' : d.kind === 'encoder' ? 'имп.' :
  d.kind === 'sensor' ? d.unit : d.kind === 'camera' ? '' : 'об/мин';
