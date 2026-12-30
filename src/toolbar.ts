// All widths are measured inside the safe area and the page margins.
export const inlineToolbarWidth = 716;
export const inlineDeviceWidth = 560;
export const tabGap = 1;

export function toolbarLayout(width: number, mode: 'drive' | 'edit' | 'devices', source = false) {
  const edit = mode === 'edit', devices = mode === 'devices';
  // Reserve stable space for both ends of the bar. The section strip owns
  // the remainder and can change its visible range without moving the tools.
  const inline = width >= inlineToolbarWidth;
  const splitHistory = width < 360 && edit;
  const gap = width >= 1100 ? 14 : width >= 880 ? 12 : width >= 420 ? 8 : width >= 390 ? 6 : 4;
  const icon = width < 390 ? 32 : width < 880 ? 36 : 40;
  const toolGap = width < 390 ? 3 : width < 880 ? 4 : 6;
  const showSave = edit && (width >= 900 || (!inline && width >= 510));
  const showCancel = edit && (width >= 1220 || (!inline && width >= 630));
  const saveWidth = !edit ? 0 : showSave ? 114 : icon + 4;
  const cancelWidth = !edit ? 0 : showCancel ? 84 : icon;
  const stopWidth = width < 334 ? 68 : width < 470 ? 82 : width < 880 ? 96 : 106;
  const sourceWidth = !source ? 0 : width < 520 ? 36 : 134;
  const actionsWidth = devices ? 0
    : edit ? saveWidth + cancelWidth + toolGap + (splitHistory ? 0 : icon * 2 + toolGap)
    : stopWidth + (source ? sourceWidth + toolGap : 0);
  const modeWidth = width >= 1210 ? 376 : width >= 1060 ? 346 : width >= 880 ? 278
    : inline ? 240 : width >= 608 ? 280 : 250;
  const modesWidth = Math.min(modeWidth, devices ? width : width - actionsWidth - gap);
  const sectionsWidth = devices ? 0 : inline ? width - modesWidth - actionsWidth - 2 * gap
    : width - (splitHistory ? icon * 2 + gap : 0);
  return { inline, splitHistory, gap, icon, toolGap, showSave, showCancel, saveWidth, cancelWidth,
    stopWidth, sourceWidth, modesWidth, sectionsWidth };
}

// The editor always has one section picker. Keep enough room for the name
// before expanding the module button and then the transfer button.
export function editorSectionLayout(width: number) {
  const icon = 44, shortModule = 96, fullModule = 158, transfer = 150;
  const gap = width < 350 ? 6 : 8;
  const room = width - 2 * gap;
  const moduleTitle = room >= 216 + shortModule + icon;
  const fullTitle = room >= 264 + fullModule + icon;
  const profileTitle = room >= 300 + fullModule + transfer;
  const moduleWidth = fullTitle ? fullModule : moduleTitle ? shortModule : icon;
  const profileWidth = profileTitle ? transfer : icon;
  const triggerWidth = room - moduleWidth - profileWidth;
  return { triggerWidth, profileWidth, moduleWidth, gap, profileTitle, moduleTitle, fullTitle };
}

export type SectionAnchor = { x: number; y: number; width: number; height: number };

// Keep the command bar outside the scrolling area and avoid half rows when
// the window is too short for five touch targets.
export function sectionMenuLayout(anchor: SectionAnchor, screen: { width: number; height: number },
  safe: { left: number; right: number; top: number; bottom: number }, count: number) {
  const leftEdge = safe.left + 8;
  const rightEdge = screen.width - safe.right - 8;
  const width = Math.min(Math.max(464, anchor.width), rightEdge - leftEdge);
  const left = Math.max(leftEdge, Math.min(anchor.x, rightEdge - width));
  const bottom = screen.height - safe.bottom - 8;
  const below = anchor.y + anchor.height + 6;
  const twoLines = width < 410 && bottom - below >= 340;
  const iconsOnly = width < 410 && !twoLines;
  const actionHeight = twoLines || iconsOnly ? 44 : 56;
  const footer = (twoLines ? actionHeight * 2 + 6 : actionHeight) + 17;
  const chrome = footer + 14; // Two borders and six points of list padding on each side.
  const top = Math.max(safe.top + 4, Math.min(below, bottom - chrome - 44));
  const room = bottom - top - chrome;
  const rows = Math.max(1, Math.min(count, 5, Math.floor(room / 44)));
  const rowHeight = Math.max(44, Math.min(54, Math.floor(room / rows)));
  return { left, top, width, rowHeight, rows, actionHeight, twoLines, iconsOnly };
}

export function sectionMenuOffset(index: number, count: number, rows: number, rowHeight: number, offset = 0) {
  const start = Math.round(offset / rowHeight);
  return Math.max(0, Math.min(count - rows, index, Math.max(start, index - rows + 1))) * rowHeight;
}

// Group measured, whole drive tabs into viewport-sized pages. Give each
// group its own remaining space so no label straddles a resting edge.
export function sectionPages(viewport: number, measured: readonly number[]) {
  const slots: { page: number; width: number }[] = [];
  // onLayout can round a fractional text width down on the web. Keep a
  // pixel of headroom so the last letter doesn't wrap in an otherwise full slot.
  const natural = measured.map(w => Math.min(viewport, Math.ceil(w) + 1));
  // Keep short labels on one line. A long label can lend some space to
  // a neighbour if this prevents a single tab sitting alone on a page.
  const min = measured.map((w, i) => Math.min(natural[i]!, Math.max(164, Math.ceil(w * 2 / 3))));
  for (let page = 0; slots.length < natural.length; page++) {
    const first = slots.length;
    let end = first + 1, total = natural[first]!, minimum = min[first]!;
    while (end < natural.length && total + tabGap + natural[end]! <= viewport) {
      total += tabGap + natural[end]!;
      minimum += tabGap + min[end]!;
      end++;
    }
    if (end < natural.length && (end === first + 1 || end + 1 === natural.length)
      && minimum + tabGap + min[end]! <= viewport) {
      total += tabGap + natural[end]!;
      minimum += tabGap + min[end]!;
      end++;
    }
    const target = page === 0 && end === natural.length ? Math.min(viewport, total) : viewport;
    const spare = target - total;
    let used = 0;
    for (let i = first; i < end; i++) {
      // Share free space equally, but only shrink labels that can wrap.
      // Preserve fractional points until the page boundary.
      const share = spare < 0 ? (natural[i]! - min[i]!) / (total - minimum) : 1 / (end - first);
      const width = i === end - 1 ? target - used : natural[i]! + tabGap + spare * share;
      slots.push({ page, width });
      used += width;
    }
  }
  return slots;
}

export function sectionPageOffset(offset: number, from: number, viewport: number, last: number) {
  const origin = Math.round(from / viewport);
  const distance = offset - origin * viewport;
  const threshold = Math.min(42, viewport * 0.15);
  const steps = Math.abs(distance) < threshold ? 0 : Math.sign(distance) * Math.max(1, Math.round(Math.abs(distance) / viewport));
  return Math.max(0, Math.min(last, origin + steps)) * viewport;
}

// Keep unconsumed wheel ticks in the same direction. On reversal move from
// the visible position, so the first opposite tick immediately changes course.
export function wheelSectionOffset(offset: number, pending: number, delta: number, limit: number) {
  const from = (pending - offset) * delta < 0 ? offset : pending;
  return Math.max(0, Math.min(limit, from + delta));
}
