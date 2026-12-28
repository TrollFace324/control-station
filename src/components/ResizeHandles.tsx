import { useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, StyleSheet, Text, View, type ViewProps } from 'react-native';
import { MoveDiagonal2 } from 'lucide-react-native';
import { junctionTolerance, resizeEdges, type Bounds, type Cut, type Layout } from '../layout';
import type { Board } from '../model';
import { c, ui } from '../ui';
import type { DragPhase } from './Panel';

export type ResizeAction = (keys: string[], phase: DragPhase | 'step', dx: number, dy: number, basis?: Layout) => void;

type Handle = { x?: Cut; y?: Cut; keys: string[]; basis?: Layout };
function handlesFor(base: Layout, board: Board, width: number) {
  const handles: Handle[] = resizeEdges(base, board, width).map(({ cut, basis }) =>
    ({ [cut.axis]: cut, keys: [cut.key], basis }));
  // A junction is shared by two, three or four panels. For aligned rows, move
  // both dividers together at the junction, or a single one along its edge.
  const corners: Handle[] = [];
  const pad = base.gap / 2 + 0.1;
  const tolerance = junctionTolerance(base.gap);
  for (const x of base.cuts.filter(cut => cut.axis === 'x')) {
    for (const y of base.cuts.filter(cut => cut.axis === 'y')) {
      if (x.position < y.start - pad || x.position > y.end + pad ||
          y.position < x.start - pad || y.position > x.end + pad) continue;
      const junction = corners.find(h => Math.abs(h.x!.position - x.position) <= tolerance && Math.abs(h.y!.position - y.position) <= tolerance);
      if (junction) {
        for (const cut of [x, y]) if (!junction.keys.includes(cut.key)) junction.keys.push(cut.key);
      } else corners.push({ x, y, keys: [x.key, y.key] });
    }
  }
  // Two nearby junctions can share a very short straight segment. Keep
  // their edges draggable without drawing one handle on top of another.
  const visible: Handle[] = [];
  for (const corner of corners) {
    if (!visible.some(h => Math.hypot(h.x!.position - corner.x!.position, h.y!.position - corner.y!.position) < 23)) {
      visible.push(corner);
    }
  }
  return [...handles, ...visible];
}

function gripOffset(cut: Cut, handles: Handle[]) {
  const centre = (cut.start + cut.end) / 2;
  const joints = handles.filter(h => h.x && h.y && Math.abs(h[cut.axis]!.position - cut.position) < 0.5)
    .map(h => cut.axis === 'x' ? h.y!.position : h.x!.position)
    .filter(p => p > cut.start && p < cut.end).sort((a, b) => a - b);
  if (!joints.some(p => Math.abs(centre - p) < 36)) return 0;
  let start = cut.start, best = 0, offset = 0;
  for (const end of [...joints, cut.end]) {
    if (end - start > best) { best = end - start; offset = (start + end) / 2 - centre; }
    start = end;
  }
  return offset;
}

function Divider({ handle, index, active, onResize, offset, scale, gap }: {
  handle: Handle; index: number; active?: string[]; onResize: ResizeAction; offset: number; scale: number; gap: number;
}) {
  const { x, y, keys } = handle;
  const [hover, setHover] = useState(false);
  const event = useRef(onResize);
  event.current = onResize;
  const gesture = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => event.current(keys, 'start', 0, 0),
    onPanResponderMove: (_, g) => event.current(keys, 'move', g.dx, g.dy),
    onPanResponderRelease: (_, g) => event.current(keys, 'finish', g.dx, g.dy),
    onPanResponderTerminate: () => event.current(keys, 'cancel', 0, 0),
  }), [keys]);
  const corner = !!x && !!y;
  const kind = corner ? 'corner' : x ? 'x' : 'y';
  const cut = (x || y)!;
  const selected = active ? active === keys : hover;
  const color = selected ? c.accent : '#858E9D';
  const dist = cut.end - cut.start;
  // Dividers sit above the cards. Keep the extra touch area on the previous
  // card, leaving the next card's top and left edges free for its header.
  const thickness = Math.min(corner ? 34 : 24, Math.max(4, gap + (corner ? 35 : 22) * scale));
  const diameter = Math.min(20, thickness);
  const trim = Math.max(0, (thickness - Math.max(gap - 2, corner ? diameter : 4)) / 2);
  const style = {
    left: x ? x.position - thickness / 2 : cut.start,
    top: y ? y.position - thickness / 2 : cut.start,
    width: x ? thickness - trim : dist,
    height: y ? thickness - trim : dist,
    // Keep the visible grip centred on the divider as the hit area changes.
    paddingLeft: x ? trim : 0,
    paddingTop: y ? trim : 0,
    borderRadius: corner ? thickness / 2 : 0,
  };
  const title = corner ? 'Изменить ширину и высоту' : x ? 'Изменить ширину' : 'Изменить высоту';
  const step = (value: number) => onResize(keys, 'step', x ? value : 0, y ? value : 0);
  const onKeyDown: ViewProps['onKeyDown'] = e => {
    const { key, shiftKey } = e.nativeEvent;
    const d = shiftKey ? 1 : 12;
    const dx = x && key === 'ArrowLeft' ? -d : x && key === 'ArrowRight' ? d : 0;
    const dy = y && key === 'ArrowUp' ? -d : y && key === 'ArrowDown' ? d : 0;
    if (dx || dy) {
      e.preventDefault();
      onResize(keys, 'step', dx, dy);
    }
  };
  const web = Platform.OS === 'web';
  const cursor = corner ? 'nwse-resize' : x ? 'ew-resize' : 'ns-resize';
  const span = Math.min(34, dist * 0.5);
  return <View {...gesture.panHandlers} testID={'resize-' + kind + '-' + index}
    accessible accessibilityLabel={title + ' · ' + (index + 1)} accessibilityRole="adjustable"
    accessibilityValue={{ min: Math.round(cut.position + cut.min), max: Math.round(cut.position + cut.max), now: Math.round(cut.position) }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={e => step(e.nativeEvent.actionName === 'increment' ? 12 : -12)}
    {...(web ? { tabIndex: 0 as const, onKeyDown, onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false) } : {})}
    style={[ss.handle, ui.center, style, web && { ...{ cursor, touchAction: 'none', userSelect: 'none' } }]}>
    {corner ? <View pointerEvents="none" style={[ss.corner, ui.center, { width: diameter, height: diameter }, selected && { borderColor: color, backgroundColor: c.tint }]}>
      <MoveDiagonal2 size={Math.min(12, diameter * .65)} color={selected ? c.accent : '#C7CDD7'} strokeWidth={2.25} />
    </View> : <>
      {selected && <View pointerEvents="none" style={{ position: 'absolute', backgroundColor: c.accent, opacity: 0.62,
        width: x ? 1 : dist, height: y ? 1 : dist }} />}
      <View pointerEvents="none" style={{ borderRadius: 3, backgroundColor: color,
        width: x ? 4 : span, height: y ? 4 : span, transform: [x ? { translateY: offset } : { translateX: offset }] }} />
    </>}
  </View>;
}

export function ResizeHandles({ base, live, board, viewport, active, onResize }: {
  base: Layout; live: Layout; board: Board; viewport: Bounds; active?: string[]; onResize: ResizeAction;
}) {
  // Keep the original gesture targets mounted while their coordinates change.
  const source = useMemo(() => handlesFor(base, board, viewport.width), [base, board, viewport.width]);
  // A small alignment correction at the junction is not a user resize.
  const before = live === base ? base : source.find(h => h.keys === active)?.basis ?? base;
  const byKey = new Map(live.cuts.map(cut => [cut.key, cut]));
  const handles = source.map(h => live === base || active !== h.keys ? h :
    { ...h, x: h.x && byKey.get(h.x.key), y: h.y && byKey.get(h.y.key) });
  const counts = { corner: 0, x: 0, y: 0 };
  return <View style={[StyleSheet.absoluteFill, { zIndex: 7 }]} pointerEvents="box-none">
    {active && live.boxes.map((box, i) => {
      const old = before.boxes[i]!;
      if (Math.abs(box.width - old.width) < 0.5 && Math.abs(box.height - old.height) < 0.5) return null;
      const label = Math.round(box.width / viewport.width * 100) + '% × ' + Math.round(box.height / viewport.height * 100) + '%';
      return <View key={i} style={[ss.highlight, ui.center, { left: box.x, top: box.y, width: box.width, height: box.height }]} pointerEvents="none">
        {box.width > 84 && box.height > 34 && <View style={ss.pill}>
          <Text testID={'size-' + i} style={[ui.micro, { color: c.accent, fontVariant: ['tabular-nums'] }]}>{label}</Text>
        </View>}
      </View>;
    })}
    {handles.map(handle => {
      const { x, y, keys } = handle;
      const kind = x && y ? 'corner' : x ? 'x' : 'y';
      const index = counts[kind]++;
      if (active && active !== keys && live !== base) return null;
      const cut = (x || y)!;
      return <Divider key={kind + (kind === 'corner' ? index : cut.slot)} handle={handle} index={index} active={active}
        onResize={(keys, phase, dx, dy) => onResize(keys, phase, dx, dy, handle.basis)} scale={base.scale} gap={base.gap}
        offset={kind === 'corner' ? 0 : gripOffset(cut, handles)} />;
    })}
  </View>;
}
const ss = StyleSheet.create({
  handle: { position: 'absolute' },
  corner: { borderRadius: 10, borderWidth: 1, borderColor: '#677180', backgroundColor: '#272B33' },
  highlight: { position: 'absolute', borderRadius: 16, borderColor: c.accent, borderWidth: 1.5 },
  pill: { backgroundColor: '#211912', paddingVertical: 5, paddingHorizontal: 9, borderRadius: 8, borderWidth: 1, borderColor: '#AE6137' },
});
