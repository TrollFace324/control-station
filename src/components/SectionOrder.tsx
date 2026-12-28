import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Animated, AppState, Easing, PanResponder, Platform, StyleSheet, View, useWindowDimensions, type ScrollView, type ViewProps } from 'react-native';
import { GripVertical } from 'lucide-react-native';
import { clamp } from '../model';
import { revealSectionStart, sectionAtSlot, sectionDragAt, tabGap, type SectionDrag } from '../toolbar';
import type { TabWindow } from './SectionScroll';
import type { Section } from '../sections';
import { c, ui, useReducedMotion } from '../ui';

export type MoveSection = (from: string, to: string) => void;
type ListScroll = {
  ref: RefObject<ComponentRef<typeof ScrollView> | null>;
  offset: RefObject<number>;
  lock: (dragging: boolean) => void;
};
type Props = {
  items: Section[];
  onMove?: MoveSection;
  tap?: (section: Section) => void;
  hold?: (section: Section) => boolean;
  list?: ListScroll;
  children: (section: Section, lifted: boolean, activate: () => void) => ReactNode;
};
type ItemSize = { size: number; offset: Animated.Value; host: RefObject<ComponentRef<typeof View> | null> };
type Slot = ItemSize & { start: number };
const listGap = 10;
type Drag = {
  from: number; to: number; slots: Slot[]; x: number; y: number;
  moved: boolean; delta: number; pointer: number; scroll: number; grab: number;
  timer?: ReturnType<typeof setTimeout>;
  frame?: number;
  viewport?: { top: number; bottom: number; max: number; start: number };
};
type Gesture = (phase: 'start' | 'move' | 'finish' | 'cancel', index: number, x: number, y: number) => void;

function animate(value: Animated.Value, toValue: number, reduced: boolean) {
  if (reduced) value.setValue(toValue);
  else Animated.timing(value, { toValue, duration: 165, easing: Easing.out(Easing.cubic),
    useNativeDriver: Platform.OS !== 'web', isInteraction: false }).start();
}

// All positions refer to the untransformed tab strip. Neighbours sliding
// underneath the pointer must never move the drop targets themselves.
function placement(drag: Drag, distance: number, inside: boolean, reduced: boolean) {
  const { slots, from } = drag;
  const source = slots[from]!, first = slots[0]!, last = slots[slots.length - 1]!;
  const end = (slot: Slot) => slot.start + slot.size;
  drag.delta = clamp(distance, first.start - source.start, end(last) - end(source));
  source.offset.setValue(drag.delta);
  // Use the actual grab point when a wide title is pulled over a short one.
  const pointer = source.start + drag.grab + distance;
  let to = from;
  if (inside) {
    while (to + 1 < slots.length && pointer > slots[to + 1]!.start + 4) to++;
    while (to > 0 && pointer < end(slots[to - 1]!) - 4) to--;
  }
  if (to === drag.to) return;
  const gap = slots[1]!.start - end(first);
  const stride = source.size + gap;
  for (let i = Math.min(drag.to, to); i <= Math.max(drag.to, to); i++) {
    const shift = (target: number) => i >= target && i < from ? stride : i <= target && i > from ? -stride : 0;
    if (shift(to) !== shift(drag.to)) animate(slots[i]!.offset, shift(to), reduced);
  }
  drag.to = to;
}

// The list can be longer than the dialog. Holding a grip near an edge
// scrolls the list while keeping the lifted row under the same finger.
function scrollAtEdge(drag: Drag, list: ListScroll, reduced: boolean) {
  const viewport = drag.viewport;
  if (!viewport || drag.frame !== undefined) return;
  let lastTime: number | undefined;
  const tick = (time: number) => {
    drag.frame = undefined;
    const speed = clamp((drag.pointer - viewport.bottom + 44) / 44, 0, 1)
      - clamp((viewport.top + 44 - drag.pointer) / 44, 0, 1);
    if (!speed) return;
    const elapsed = lastTime === undefined ? 16 : clamp(time - lastTime, 1, 40);
    lastTime = time;
    const y = clamp(viewport.start + drag.scroll + speed * elapsed * 0.6, 0, viewport.max);
    if (Math.abs(y - viewport.start - drag.scroll) < 0.1) return;
    drag.scroll = y - viewport.start;
    list.ref.current?.scrollTo({ y, animated: false });
    placement(drag, drag.pointer - drag.y + drag.scroll, true, reduced);
    drag.frame = requestAnimationFrame(tick);
  };
  drag.frame = requestAnimationFrame(tick);
}

function useDragCancellation(enabled: boolean, session: RefObject<unknown>, reset: () => void) {
  useEffect(() => {
    if (!enabled) return;
    const cancel = () => reset();
    let escaped = false;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (e.type === 'keydown' && session.current) { escaped = true; cancel(); }
      // The dialog also handles Escape on keyup. Cancel only the drag.
      if (escaped) { e.preventDefault(); e.stopPropagation(); }
      if (e.type === 'keyup') escaped = false;
    };
    const subscription = AppState.addEventListener('change', state => { if (state !== 'active') cancel(); });
    if (Platform.OS === 'web') {
      window.addEventListener('keydown', key, true);
      window.addEventListener('keyup', key, true);
      window.addEventListener('blur', cancel);
    }
    return () => {
      subscription.remove();
      if (Platform.OS === 'web') {
        window.removeEventListener('keydown', key, true);
        window.removeEventListener('keyup', key, true);
        window.removeEventListener('blur', cancel);
      }
    };
  }, [enabled, reset, session]);
}

type PagedProps = Omit<Props, 'onMove' | 'list' | 'children'> & {
  strip: TabWindow;
  onMove?: (from: number, to: number, first: number) => void;
  children: (section: Section, moving: boolean, activate?: () => void, info?: { position: number }) => ReactNode;
};
type TabDrag = {
  from: number; x: number; y: number; left: number; pointer: number;
  source: ItemSize; preview?: SectionDrag;
  timer?: ReturnType<typeof setTimeout>;
  repeat?: ReturnType<typeof setTimeout>;
};

// The lifted tab keeps its original index and responder for the entire drag.
// Only the preview scrolls. A drop commits one move, even across many pages.
export function PagedSectionOrder({ strip, items, tap, hold, onMove, children }: PagedProps) {
  const { start, take, stride, tool, drag, show } = strip;
  const measured = useRef(new Map<string, ItemSize>());
  const session = useRef<TabDrag | null>(null);
  const pointerEnd = useRef(0);
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const enabled = !!onMove && items.length > 1;

  const reset = useCallback(() => {
    const d = session.current;
    if (!d) return;
    session.current = null;
    clearTimeout(d.timer);
    clearTimeout(d.repeat);
    if (d.preview) show(null);
  }, [show]);
  useLayoutEffect(() => () => reset(), [reset, items, enabled, width, height, start, take, stride]);
  useDragCancellation(enabled, session, reset);

  function update(d: TabDrag, first: number) {
    const previous = d.preview;
    const next = sectionDragAt(d.pointer, first, take, items.length, stride, d.from);
    d.preview = next;
    if (!previous || previous.to !== next.to || previous.start !== next.start || previous.edge !== next.edge) show(next);
    if (previous?.edge !== next.edge) {
      clearTimeout(d.repeat);
      d.repeat = undefined;
    }
    // Dwell briefly before the first step, then keep going under a still finger.
    if (next.edge && d.repeat === undefined) {
      d.repeat = setTimeout(() => {
        d.repeat = undefined;
        if (session.current === d && d.preview?.edge) update(d, d.preview.start + d.preview.edge);
      }, previous?.edge === next.edge ? 245 : 340);
    }
    return next;
  }

  const gesture: Gesture = (phase, index, x, y) => {
    if (phase === 'finish') pointerEnd.current = Date.now();
    if (phase === 'cancel') { reset(); return; }
    const item = items[index]!;
    if (phase === 'start') {
      const source = measured.current.get(item.id);
      if (session.current || !enabled || !source) return;
      const origin = (index - start) * stride;
      const d: TabDrag = { from: index, x, y, source, pointer: 0, left: x - origin - source.size / 2 };
      session.current = d;
      strip.measureLeft(left => {
        if (session.current !== d) return;
        if (d.preview) {
          d.pointer += d.left - left;
          update(d, d.preview.start);
        }
        d.left = left;
      });
      if (hold) d.timer = setTimeout(() => {
        if (session.current === d && !d.preview && hold(item)) reset();
      }, 500);
      return;
    }
    const d = session.current;
    if (!d || d.from !== index) return;
    const dx = x - d.x, dy = Math.abs(y - d.y);
    if (!d.preview && Math.abs(dx) < 6) {
      if (dy > 10) reset();
      else if (phase === 'finish') { reset(); tap?.(item); }
      return;
    }
    clearTimeout(d.timer);
    d.pointer = x - d.left;
    if (dy >= 48 || d.pointer < -tool - 18 || d.pointer > take * stride - tabGap + tool + 18) {
      reset();
      return;
    }
    const next = update(d, d.preview?.start ?? start);
    if (phase === 'finish') {
      reset();
      if (next.to !== index) onMove?.(index, next.to, next.start);
    } else {
      d.source.offset.setValue(clamp((index - start) * stride + dx, 0, (take - 1) * stride));
    }
  };

  // Buffer one neighbour per side for the animation. Keep DOM order stable so
  // a touch stays attached to its original node as the visible range changes.
  const first = drag?.start ?? start;
  const buffer = drag ? 1 : 0;
  const cells = [];
  for (let slot = Math.max(0, first - buffer); slot < Math.min(items.length, first + take + buffer); slot++) {
    const index = drag ? sectionAtSlot(slot, drag.from, drag.to) : slot;
    cells.push({ index, x: (slot - first) * stride, buffered: slot < first || slot >= first + take });
  }
  return <>{cells.sort((a, b) => a.index - b.index).map(({ index, x, buffered }) => {
    const section = items[index]!;
    const moving = drag?.from === index;
    return <OrderItem key={section.id} index={index} count={items.length} section={section} vertical={false}
      moving={moving} gesture={gesture} enabled={enabled && !buffered} register={measured.current}
      position={{ x, width: stride - tabGap, preview: !!drag, reduced }}
      step={direction => {
        const to = index + direction;
        if (items[to] && !session.current) onMove?.(index, to, revealSectionStart(start, to, take, items.length));
      }}>
      {children(section, moving, buffered ? undefined : () => {
        if (Platform.OS !== 'web' || !enabled || Date.now() - pointerEnd.current > 200) tap?.(section);
      }, moving ? { position: drag.to + 1 } : undefined)}
    </OrderItem>;
  })}</>;
}

export function SectionOrder({ items, onMove, tap, hold, list, children }: Props) {
  const measured = useRef(new Map<string, ItemSize>());
  const listTop = useRef(0);
  const session = useRef<Drag | null>(null);
  const pointerEnd = useRef(0);
  const [lifted, setLifted] = useState<string>();
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const enabled = !!onMove && items.length > 1;
  const lock = list?.lock;

  const reset = useCallback((drop = false) => {
    const drag = session.current;
    if (!drag) return;
    session.current = null;
    clearTimeout(drag.timer);
    if (drag.frame !== undefined) cancelAnimationFrame(drag.frame);
    if (!drag.moved) return;
    const { from, to, slots, delta } = drag;
    const source = slots[from]!, target = slots[to]!;
    // The new layout takes over the offsets on drop. A cancelled gesture
    // returns the same neighbours to their starting positions.
    for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
      if (i === from) continue;
      if (drop) slots[i]!.offset.setValue(0);
      else animate(slots[i]!.offset, 0, reduced);
    }
    if (drop && from !== to) {
      const final = target.start - source.start + (to > from ? target.size - source.size : 0);
      source.offset.setValue(delta - final);
    }
    animate(source.offset, 0, reduced);
    setLifted(undefined);
    lock?.(false);
  }, [lock, reduced]);

  useLayoutEffect(() => () => reset(), [reset, items, enabled, width, height]);
  useDragCancellation(enabled, session, reset);

  const gesture: Gesture = (phase, index, x, y) => {
    // On web a mouse released on the original tab generates a second click,
    // even after a complete drag out and back. Pointer taps are handled here.
    if (phase === 'finish') pointerEnd.current = Date.now();
    if (phase === 'cancel') { reset(); return; }
    const item = items[index]!;
    if (phase === 'start') {
      if (session.current || !enabled) return;
      // On web a reordering without a resize does not fire onLayout.
      // Rebuild coordinates from the current order on every new gesture.
      const slots: Slot[] = [];
      let start = list ? listTop.current : 0;
      for (const section of items) {
        const size = measured.current.get(section.id);
        if (!size) return;
        slots.push({ ...size, start });
        start += size.size + (list ? listGap : tabGap);
      }
      const source = slots[index]!;
      const drag: Drag = { slots, from: index, to: index, x, y, moved: false, delta: 0,
        pointer: y, scroll: 0, grab: source.size / 2 };
      session.current = drag;
      source.host.current?.measureInWindow((left, top) => {
        drag.grab = clamp(list ? y - top : x - left, 0, source.size);
      });
      if (hold) drag.timer = setTimeout(() => {
        if (session.current === drag && !drag.moved && hold(item)) reset();
      }, 500);
      if (list) list.ref.current?.measureInWindow((_, top, __, h) => {
        const last = slots[slots.length - 1]!;
        drag.viewport = { top, bottom: top + h, max: Math.max(0, last.start + last.size - h), start: list.offset.current };
      });
      return;
    }
    const drag = session.current;
    if (!drag || drag.from !== index) return;
    const along = list ? y - drag.y : x - drag.x;
    const across = Math.abs(list ? x - drag.x : y - drag.y);
    if (!drag.moved) {
      if (Math.abs(along) < 6) {
        if (across > 10) reset();
        else if (phase === 'finish') { reset(); tap?.(item); }
        return;
      }
      clearTimeout(drag.timer);
      drag.moved = true;
      setLifted(item.id);
      lock?.(true);
    }
    drag.pointer = y;
    const inside = across < (list ? 120 : 48) && (!drag.viewport ||
      (y >= drag.viewport.top - 36 && y <= drag.viewport.bottom + 36));
    if (!inside && drag.frame !== undefined) {
      cancelAnimationFrame(drag.frame);
      drag.frame = undefined;
    }
    placement(drag, along + drag.scroll, inside, reduced);
    if (phase === 'finish') {
      const target = items[drag.to]!;
      reset(true);
      if (target !== item) onMove?.(item.id, target.id);
    } else if (list && inside) scrollAtEdge(drag, list, reduced);
  };

  const rows = items.map((section, index) => {
    const moving = lifted === section.id;
    return <OrderItem key={section.id} index={index} count={items.length} section={section} vertical={!!list}
      moving={moving} gesture={gesture} enabled={enabled} register={measured.current}
      step={direction => {
        const neighbour = items[index + direction];
        if (neighbour && !session.current) onMove?.(section.id, neighbour.id);
      }}>
      {children(section, moving, () => {
        if (Platform.OS !== 'web' || !enabled || Date.now() - pointerEnd.current > 200) tap?.(section);
      })}
    </OrderItem>;
  });
  return list && enabled ? <View style={{ gap: listGap }}
    onLayout={e => { listTop.current = e.nativeEvent.layout.y; }}>{rows}</View> : <>{rows}</>;
}

function OrderItem({ index, count, section, moving, enabled, vertical, gesture, register, position, step, children }: {
  index: number; count: number; section: Section; moving: boolean; enabled: boolean; vertical: boolean;
  position?: { x: number; width: number; preview: boolean; reduced: boolean };
  gesture: Gesture; register: Map<string, ItemSize>; step: (direction: number) => void; children: ReactNode;
}) {
  const [offset] = useState(() => new Animated.Value(position?.x ?? 0));
  const wasPreview = useRef(false);
  const x = position?.x, preview = !!position?.preview, reduced = !!position?.reduced;
  useLayoutEffect(() => {
    if (x === undefined) return;
    if (!moving) {
      if (preview || wasPreview.current) animate(offset, x, reduced);
      else offset.setValue(x);
    }
    wasPreview.current = preview;
  }, [offset, x, moving, preview, reduced]);
  const host = useRef<ComponentRef<typeof View>>(null);
  const handler = useRef(gesture);
  handler.current = gesture;
  useLayoutEffect(() => () => { register.delete(section.id); }, [register, section.id]);
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponderCapture: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (_, g) => handler.current('start', index, g.x0, g.y0),
    onPanResponderStart: (_, g) => { if (g.numberActiveTouches > 1) handler.current('cancel', index, 0, 0); },
    onPanResponderMove: (_, g) => handler.current('move', index, g.x0 + g.dx, g.y0 + g.dy),
    onPanResponderRelease: ({ nativeEvent }, g) => {
      const end = nativeEvent.changedTouches[0];
      handler.current('finish', index, end?.pageX ?? g.x0 + g.dx, end?.pageY ?? g.y0 + g.dy);
    },
    onPanResponderTerminate: () => handler.current('cancel', index, 0, 0),
  }), [index]);
  const keyboard: ViewProps['onKeyDown'] = e => {
    const { key, altKey } = e.nativeEvent;
    if (!vertical && !altKey) return;
    const delta = key === (vertical ? 'ArrowUp' : 'ArrowLeft') ? -1 : key === (vertical ? 'ArrowDown' : 'ArrowRight') ? 1 : 0;
    if (delta) { e.preventDefault(); step(delta); }
  };
  const handlers = { ...responder.panHandlers, ...(Platform.OS === 'web' && { onKeyDown: keyboard }) };
  if (!enabled && !position) return <>{children}</>;
  return <Animated.View ref={host} collapsable={false} {...(enabled && !vertical && handlers)}
    onLayout={({ nativeEvent: { layout } }) => {
      register.set(section.id, { offset, host, size: vertical ? layout.height : layout.width });
    }}
    style={[vertical ? ss.listRow : ss.tab,
      position && { position: 'absolute', left: 0, top: 0, width: position.width, height: 44 },
      { transform: [vertical ? { translateY: offset } : { translateX: offset }] },
      moving && ss.lifted]}>
    {vertical && <View {...handlers} accessible accessibilityRole="adjustable" testID={'section-grip-' + section.id}
      accessibilityLabel={'Переместить раздел · ' + section.title}
      accessibilityValue={{ min: 1, now: index + 1, max: count }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      {...(Platform.OS === 'web' && { tabIndex: 0 as const })}
      style={[ui.center, { width: 42, alignSelf: 'stretch' }, Platform.OS === 'web' && { ...{ cursor: moving ? 'grabbing' : 'grab', touchAction: 'none' } }]}>
      <GripVertical size={20} color={moving ? c.accent : c.muted} />
    </View>}
    {children}
  </Animated.View>;
}
const ss = StyleSheet.create({
  tab: { flexShrink: 1, minWidth: 0 },
  listRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, backgroundColor: c.panel2 },
  lifted: { zIndex: 5, borderRadius: 10, backgroundColor: c.tint, boxShadow: '0px 4px 12px rgba(0,0,0,0.35)' },
});
