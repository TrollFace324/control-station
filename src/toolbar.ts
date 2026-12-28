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

function sectionTools(width: number, count: number, longNames: boolean, compact: boolean) {
  const tuckPencil = compact || width < 298;
  const tool = compact || width < 316 ? 32 : width < 448 ? 36 : 40;
  const gap = compact || width < 316 ? 4 : 6;
  const actionGap = 4;
  const fixed = (tuckPencil ? 0 : tool + tabGap) + tabGap + actionGap + gap;

  // Give up to seven tabs priority over text on the editor buttons.
  const preferred = Math.max(218, Math.min(7, count) * (longNames ? 84 : 60));
  const budget = width - fixed - preferred;
  const label = { module: 96, section: 88, full: 158, transfer: 140 };
  const moduleTitle = budget >= label.module + tool * 2;
  const addTitle = budget >= label.module + label.section + tool;
  const fullTitle = budget >= label.full + label.section + tool;
  const profileTitle = budget >= label.full + label.section + label.transfer;
  const addWidth = addTitle ? label.section : tool;
  const profileWidth = profileTitle ? label.transfer : tool;
  const moduleWidth = fullTitle ? label.full : moduleTitle ? label.module : tool + 4;
  const room = width - fixed - addWidth - profileWidth - moduleWidth;
  return { tuckPencil, tool, gap, actionGap, addTitle, profileTitle, moduleTitle, fullTitle,
    addWidth, profileWidth, moduleWidth, room };
}

export function sectionLayout(width: number, editing: boolean, count: number, longNames: boolean) {
  let tools = sectionTools(width, count, longNames, false);
  const room = editing ? tools.room : width;
  const unit = longNames && count > 2 ? 84 : room < 240 ? 52 : 60;
  // Decide before reserving either arrow. They must not cause their own overflow.
  const overflow = count > 1 && count * unit > room;
  const arrows = editing && overflow;
  if (arrows && room < 2 * unit + 2 * (tools.tool + tabGap)) {
    tools = sectionTools(width, count, longNames, true);
  }
  const tabRoom = arrows ? tools.room - 2 * (tools.tool + tabGap) : room;
  // Keep a pair of neighbouring tabs for drag-and-drop on portrait tablets.
  const pair = Math.min(2, Math.floor(tabRoom / 52));
  const slots = Math.floor(tabRoom / (longNames ? 80 : 64));
  const take = overflow ? Math.min(count - 1, Math.max(1, pair, slots)) : count;
  return { ...tools, overflow, arrows, tabRoom, take };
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

// Scrolling the strip is local UI state. Only a selection, reflow or explicit
// reveal from the list should bring a hidden active tab back into view.
export function revealSectionStart(start: number, index: number, take: number, count: number) {
  return Math.max(0, index - take + 1, Math.min(start, index, count - take));
}

export type SectionDrag = { from: number; to: number; start: number; edge: -1 | 0 | 1 };

// Work in the stationary viewport. An arrow is an extension of the last
// visible slot, not a drop target one tab beyond it.
export function sectionDragAt(x: number, start: number, take: number, count: number, stride: number, from: number): SectionDrag {
  const width = take * stride - tabGap;
  // The whole arrow is a hot zone. Extend it slightly into the strip,
  // leaving most of the outer tab available for a normal, unhurried drop.
  const band = Math.min(20, stride * 0.15);
  const edge = x < band && start > 0 ? -1 : x > width - band && start + take < count ? 1 : 0;
  const slot = Math.max(0, Math.min(take - 1, Math.floor(x / stride)));
  return { from, to: start + slot, start, edge };
}

// Index of the original section that occupies this slot during a move.
export function sectionAtSlot(slot: number, from: number, to: number) {
  if (slot === to) return from;
  if (slot >= from && slot < to) return slot + 1;
  if (slot <= from && slot > to) return slot - 1;
  return slot;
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
