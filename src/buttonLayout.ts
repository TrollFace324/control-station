export const buttonGap = 8;
export const buttonPadding = 12;

// Two borders, the standard header and the inset around the button grid.
const frameWidth = 2 + buttonPadding * 2;
const frameHeight = 2 + 55 + 2 + buttonPadding;

export function buttonSize(count: number, columns = count === 2 ? 2 : Math.max(1, Math.round(Math.sqrt(count)))) {
  const rows = Math.max(1, Math.ceil(count / columns));
  return {
    width: Math.max(256, frameWidth + 116 * columns + buttonGap * (columns - 1)),
    height: frameHeight + 48 * rows + buttonGap * (rows - 1),
  };
}

// Try different row breaks before scaling the card. Among full-size layouts
// prefer the one with room for wider labels and generous tap targets.
export function buttonGrid(count: number, width: number, height: number) {
  count = Math.max(1, count);
  let columns = 1, scale = 0, room = 0;
  for (let n = 1; n <= count; n++) {
    const size = buttonSize(count, n);
    const horizontal = width / size.width;
    if (horizontal < scale) break;
    const fit = Math.min(1, horizontal, height / size.height);
    const space = Math.min((width - frameWidth + buttonGap) / (n * 176),
      (height - frameHeight + buttonGap) / (Math.ceil(count / n) * 64));
    if (fit > scale || (fit === 1 && space > room)) {
      columns = n;
      scale = fit;
      room = space;
    }
  }
  return { columns, scale };
}

// The expanded dialog scrolls vertically. Balance columns within the same
// row count so four buttons in a three-column space form two pairs.
export function expandedButtonColumns(count: number, width: number) {
  const capacity = Math.max(1, Math.floor(width / 190));
  const rows = Math.max(1, Math.ceil(count / capacity));
  return Math.max(1, Math.ceil(count / rows));
}
