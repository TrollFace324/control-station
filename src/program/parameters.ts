import type { Device } from '../devices';
import { format } from '../model';
import type { Block } from './blocks';

type Field = 'angle' | 'speed' | 'value' | 'ramp' | 'seconds' | 'count' | 'timeout';
export type Parameter = { key: Field; label: string; value: number; min: number; max: number; integer?: boolean };

// Editor fields and runtime checks share the same bounds, including the
// calibration of the selected device. Imported data also passes the schema.
export function parameters(b: Block, d?: Device): Parameter[] {
  switch (b.op) {
    case 'servo': return [
      { key: 'angle', label: 'Угол, °', value: b.angle, min: d?.kind === 'servo' ? d.min : 0, max: d?.kind === 'servo' ? d.max : 360, integer: true },
      { key: 'speed', label: 'Скорость, °/с', value: b.speed, min: 1, max: 3600, integer: true },
    ];
    case 'dc': case 'bldc': {
      const limit = d && 'limit' in d ? d.limit : b.op === 'dc' ? 100 : 200000;
      return [
        { key: 'value', label: b.op === 'dc' ? 'Мощность, %' : 'Обороты, об/мин', value: b.value, min: b.op === 'dc' ? -limit : 0, max: limit, integer: true },
        { key: 'ramp', label: 'Разгон, с', value: b.ramp, min: 0, max: 3600 },
        { key: 'seconds', label: 'Длительность, с', value: b.seconds, min: 0, max: 3600 },
      ];
    }
    case 'wait': return [{ key: 'seconds', label: 'Ожидание, с', value: b.seconds, min: .1, max: 3600 }];
    case 'repeat': return [{ key: 'count', label: 'Количество повторов', value: b.count, min: 1, max: 9999, integer: true }];
    case 'if': case 'until': {
      const list: Parameter[] = [{ key: 'value', label: 'Значение', value: b.value, min: -1e9, max: 1e9 }];
      if (b.op === 'until') list.push({ key: 'timeout', label: 'Таймаут, с', value: b.timeout, min: .1, max: 3600 });
      return list;
    }
    case 'parallel': case 'stop': return [];
  }
}

export function parameterError({ value, min, max, integer }: Parameter) {
  if (!Number.isFinite(value)) return 'Введите число.';
  if (integer && !Number.isInteger(value)) return 'Введите целое число.';
  const bound = (x: number) => format(x, Number.isInteger(x) ? 0 : 1);
  if (value < min || value > max) return 'Допустимо от ' + bound(min) + ' до ' + bound(max) + '.';
}

export function parseNumber(text: string) {
  const clean = text.trim().replace(',', '.');
  return /^[+\-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(clean) ? Number(clean) : NaN;
}
