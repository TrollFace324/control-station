import { clamp, type Motors, type Servos } from './model';

export type MotorCounts = { vertical: number; horizontal: number; servo?: boolean };

export function motorCounts(m: Motors | Servos): MotorCounts {
  if (m.kind === 'servo') {
    const vertical = m.verticalIds?.length ?? 0;
    return { vertical, horizontal: m.deviceIds.length - vertical, servo: true };
  }
  const vertical = m.motors.filter(d => d.vertical).length;
  return { vertical, horizontal: m.motors.length - vertical };
}

// The dimensions include the card border, its header and space around the controls.
export const motorPadding = 12;
const frameWidth = 2 + motorPadding * 2;
const frameHeight = 66;
const divider = 17;
const motor = { columnWidth: 108, columnHeight: 174, rowWidth: 230, rowHeight: 79, width: 286 };
// Leave space for the dial, the actual and target angles, and the speed.
const servo = { columnWidth: 114, columnHeight: 232, rowWidth: 286, rowHeight: 96, width: 310 };

function minimum({ vertical, horizontal, servo: isServo }: MotorCounts, columns: number, side: boolean) {
  const size = isServo ? servo : motor;
  const { columnWidth, columnHeight, rowWidth, rowHeight } = size;
  const rows = Math.ceil(vertical / columns);
  const width = columns * columnWidth + (side ? divider + rowWidth : 0);
  const height = side ? Math.max(rows * columnHeight, horizontal * rowHeight)
    : rows * columnHeight + (vertical && horizontal ? divider : 0) + horizontal * rowHeight;
  return { width: Math.max(size.width, frameWidth + width), height: frameHeight + height, rows };
}

// The planner needs a preferred shape before the actual panel bounds are known.
export function motorSize(counts: MotorCounts) {
  const { vertical, horizontal } = counts;
  if (counts.servo && !vertical) return { width: servo.width, height: 65 + horizontal * servo.rowHeight, rows: 0 };
  const columns = Math.max(1, Math.ceil(vertical / Math.max(1, Math.ceil(vertical / 4))));
  return minimum(counts, columns, !!horizontal && vertical > 0 && vertical <= 2 && horizontal <= 3);
}

// Place the two groups beside or above one another. Prefer full-size touch
// targets, then the arrangement with more space for the shortest slider.
export function motorGrid(counts: MotorCounts, width: number, height: number) {
  const { vertical, horizontal } = counts;
  const { columnWidth, columnHeight, rowWidth, rowHeight } = counts.servo ? servo : motor;
  let best = { columns: 1, rows: 1, side: false, scale: 0, verticalWidth: 0, verticalHeight: 0 };
  let bestRoom = -1;
  for (let columns = 1; columns <= vertical; columns++) {
    if (width / (frameWidth + columns * columnWidth) < best.scale - 1e-6) break;
    for (const side of horizontal ? [false, true] : [false]) {
      // The header's minimum width always accommodates two faders. Keep a
      // left/right pair together even in a tall portrait panel.
      if (!side && columns === 1 && vertical > 1) continue;
      const min = minimum(counts, columns, side);
      const scale = Math.min(1, width / min.width, height / min.height);
      if (scale < best.scale - 1e-6) continue;
      const w = width / scale - frameWidth, h = height / scale - frameHeight;
      const vWidth = side
        ? clamp((w - divider) * columns / (columns + 2), columns * columnWidth, w - divider - rowWidth)
        : w;
      const vHeight = side || !horizontal ? h
        : clamp((h - divider) * min.rows / (min.rows + horizontal * .46), min.rows * columnHeight, h - divider - horizontal * rowHeight);
      const hWidth = side ? w - vWidth - divider : w;
      const hHeight = side ? h : h - vHeight - divider;
      const room = Math.min(vWidth / columns / 145, vHeight / min.rows / (columnHeight + 48),
        horizontal ? hWidth / (rowWidth + 70) : Infinity, horizontal ? hHeight / horizontal / (rowHeight + 17) : Infinity);
      if (scale > best.scale + 1e-6 || room > bestRoom) {
        best = { columns, rows: min.rows, side, scale, verticalWidth: vWidth, verticalHeight: vHeight };
        bestRoom = room;
      }
    }
  }
  return { ...best, divider };
}

export const thumbInset = 10;

// Distance is measured from the left on X and from the top on Y.
export function sliderValue(position: number, length: number, min: number, max: number, vertical: boolean, snapToZero = true) {
  const offset = vertical ? length - position : position;
  const fraction = clamp((offset - thumbInset) / Math.max(1, length - 2 * thumbInset), 0, 1);
  const value = min + fraction * (max - min);
  // Motors need a neutral zone, whereas even a small servo angle is a valid target.
  return snapToZero && min <= 0 && Math.abs(value) < (max - min) * .02 ? 0 : Math.round(value);
}
