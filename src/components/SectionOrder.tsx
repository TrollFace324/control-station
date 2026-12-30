import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { Animated, AppState, Easing, PanResponder, Platform, StyleSheet, View, useWindowDimensions, type ScrollView, type ViewProps } from 'react-native';
import { GripVertical } from 'lucide-react-native';
import { clamp } from '../model';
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
  selected: string;
  rowHeight: number;
  list: ListScroll;
  onMove?: MoveSection;
  tap: (section: Section) => void;
  children: (section: Section, moving: boolean) => ReactNode;
};
type Gesture = (phase: 'start' | 'move' | 'finish' | 'cancel', index: number, x: number, y: number) => void;
type Drag = {
  from: number; to: number; x: number; y: number; pointer: number;
  origin: number; scroll: number; height: number; moved: boolean; delta: number;
  offsets: Animated.Value[]; list: ListScroll;
  viewport?: { top: number; bottom: number; left: number; right: number; max: number };
  frame?: number;
};

function animate(value: Animated.Value, toValue: number, reduced: boolean) {
  if (reduced) value.setValue(toValue);
  else Animated.timing(value, { toValue, duration: 165, easing: Easing.out(Easing.cubic),
    useNativeDriver: Platform.OS !== 'web', isInteraction: false }).start();
}

// Rows have a fixed pitch. Use their resting positions for hit testing even
// while their visual neighbours are sliding into the newly vacated slot.
function place(d: Drag, reduced: boolean) {
  const { from, height, offsets, viewport } = d;
  const travel = d.pointer - d.y + d.scroll - d.origin;
  const min = viewport ? d.scroll : 0;
  const max = viewport ? min + viewport.bottom - viewport.top : offsets.length * height;
  const top = clamp(from * height + travel, min, max - height);
  d.delta = top - from * height;
  offsets[from]!.setValue(d.delta);
  const to = clamp(Math.round(top / height), 0, offsets.length - 1);
  if (to === d.to) return;
  for (let i = Math.min(d.to, to); i <= Math.max(d.to, to); i++) {
    if (i === from) continue;
    const shift = i >= to && i < from ? height : i <= to && i > from ? -height : 0;
    animate(offsets[i]!, shift, reduced);
  }
  d.to = to;
}

// Pause briefly over the outer rows so they are easy to drop onto. Keeping
// a finger still at the edge scrolls through as many rows as necessary.
function scrollAtEdge(d: Drag, reduced: boolean) {
  const view = d.viewport;
  if (!view || !view.max || d.frame !== undefined) return;
  const band = Math.min(d.height * 0.68, (view.bottom - view.top) / 3);
  let start: number | undefined, previous: number | undefined;
  const tick = (time: number) => {
    d.frame = undefined;
    const speed = clamp((d.pointer - view.bottom + band) / band, 0, 1)
      - clamp((view.top + band - d.pointer) / band, 0, 1);
    if (!speed || (speed < 0 && !d.scroll) || (speed > 0 && d.scroll >= view.max)) return;
    start ??= time;
    const elapsed = previous === undefined ? 0 : clamp(time - previous, 0, 40);
    previous = time;
    if (time - start >= 210) {
      d.scroll = clamp(d.scroll + elapsed * speed * 0.68, 0, view.max);
      d.list.ref.current?.scrollTo({ y: d.scroll, animated: false });
      place(d, reduced);
    }
    d.frame = requestAnimationFrame(tick);
  };
  d.frame = requestAnimationFrame(tick);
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

export function SectionOrder({ items, selected, rowHeight, list, onMove, tap, children }: Props) {
  const offsets = useRef(new Map<string, Animated.Value>());
  const session = useRef<Drag | null>(null);
  const settle = useRef<number | null>(null);
  const [lifted, setLifted] = useState<string>();
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const enabled = !!onMove && items.length > 1;

  const reset = useCallback((drop = false) => {
    const d = session.current;
    if (!d) return;
    session.current = null;
    if (d.frame !== undefined) cancelAnimationFrame(d.frame);
    if (!d.moved) return;
    const { from, to, offsets, height } = d;
    for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
      if (i === from) continue;
      if (drop) offsets[i]!.setValue(0);
      else animate(offsets[i]!, 0, reduced);
    }
    if (drop) offsets[from]!.setValue(d.delta - (to - from) * height);
    animate(offsets[from]!, 0, reduced);
    settle.current = Math.round(d.scroll / height) * height;
    setLifted(undefined);
    d.list.lock(false);
  }, [reduced]);

  useLayoutEffect(() => () => reset(), [reset, items, enabled, width, height, rowHeight]);
  // Snap after the DOM has reordered. Otherwise browsers keep the previous
  // first row pinned and hide a section just dropped at the lower edge.
  useLayoutEffect(() => {
    if (settle.current === null) return;
    list.ref.current?.scrollTo({ y: settle.current, animated: false });
    settle.current = null;
  }, [items, lifted, list.ref]);
  useDragCancellation(enabled, session, reset);

  const gesture: Gesture = (phase, index, x, y) => {
    if (phase === 'cancel') { reset(); return; }
    const item = items[index]!;
    if (phase === 'start') {
      if (session.current || !enabled) return;
      const origin = list.offset.current;
      const d: Drag = { from: index, to: index, x, y, pointer: y, origin, scroll: origin,
        height: rowHeight, moved: false, delta: 0, list, offsets: items.map(s => offsets.current.get(s.id)!) };
      session.current = d;
      list.ref.current?.measureInWindow((left, top, w, h) => {
        if (session.current !== d || !h) return;
        d.viewport = { top, bottom: top + h, left, right: left + w, max: Math.max(0, items.length * rowHeight - h) };
        if (d.moved) scrollAtEdge(d, reduced);
      });
      return;
    }
    const d = session.current;
    if (!d || d.from !== index) return;
    const v = d.viewport;
    if (v && (x < v.left - 24 || x > v.right + 24 || y < v.top - 32 || y > v.bottom + 32)) {
      reset();
      return;
    }
    if (!d.moved) {
      if (Math.abs(y - d.y) < 6) {
        if (Math.abs(x - d.x) > 12) reset();
        else if (phase === 'finish') { reset(); tap(item); }
        return;
      }
      d.moved = true;
      setLifted(item.id);
      list.lock(true);
    }
    d.pointer = y;
    place(d, reduced);
    if (phase === 'finish') {
      reset(true);
      if (d.to !== d.from) onMove?.(item.id, items[d.to]!.id);
    } else scrollAtEdge(d, reduced);
  };

  return <>{items.map((section, index) => {
    const moving = lifted === section.id;
    return <OrderItem key={section.id} index={index} count={items.length} section={section} height={rowHeight}
      selected={selected === section.id} moving={moving} enabled={enabled} gesture={gesture}
      register={offsets.current} select={() => tap(section)}
      step={direction => {
        const neighbour = items[index + direction];
        if (neighbour && !session.current) onMove?.(section.id, neighbour.id);
      }}>
      {children(section, moving)}
    </OrderItem>;
  })}</>;
}

const gripWidth = 44;
function OrderItem({ index, count, section, selected, moving, enabled, height, gesture, register, select, step, children }: {
  index: number; count: number; section: Section; selected: boolean; moving: boolean; enabled: boolean; height: number;
  gesture: Gesture; register: Map<string, Animated.Value>; select: () => void;
  step: (direction: number) => void; children: ReactNode;
}) {
  const [offset] = useState(() => new Animated.Value(0));
  const handler = useRef(gesture);
  handler.current = gesture;
  useLayoutEffect(() => {
    register.set(section.id, offset);
    return () => { register.delete(section.id); };
  }, [register, section.id, offset]);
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
    const { key } = e.nativeEvent;
    if (key === 'ArrowUp' || key === 'ArrowDown') step(key === 'ArrowUp' ? -1 : 1);
    else if (key === 'Enter' || key === ' ') select();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  // On a touch screen only the grip owns a drag. A mouse can grab anywhere
  // on the row, capturing release even after the list has scrolled.
  const web: object = Platform.OS === 'web' && enabled ? {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (!e.isPrimary || e.button !== 0) return;
      if (e.pointerType !== 'mouse' && e.clientX - e.currentTarget.getBoundingClientRect().left > gripWidth) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      gesture('start', index, e.clientX, e.clientY);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) gesture('move', index, e.clientX, e.clientY);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) gesture('finish', index, e.clientX, e.clientY);
    },
    onPointerCancel: () => gesture('cancel', index, 0, 0),
  } : {};

  return <View style={{ height, zIndex: moving ? 5 : 0, ...(Platform.OS === 'web' && { scrollSnapAlign: 'start', overflowAnchor: 'none' }) }}>
    <Animated.View {...web} testID={'section-order-row-' + section.id} style={[ss.row, { transform: [{ translateY: offset }] }, !enabled && { paddingLeft: 10 },
      (selected || moving) && { backgroundColor: c.tint }, moving && ss.lifted]}>
      {enabled && <View {...(Platform.OS === 'web' ? { onKeyDown: keyboard, tabIndex: 0 as const } : responder.panHandlers)}
        accessible accessibilityRole="adjustable" testID={'section-grip-' + section.id}
        accessibilityLabel={'Переместить раздел · ' + section.title}
        accessibilityValue={{ min: 1, now: index + 1, max: count }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
        onAccessibilityAction={e => e.nativeEvent.actionName === 'activate' ? select() : step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        style={[ui.center, { width: gripWidth, alignSelf: 'stretch' }, Platform.OS === 'web' && { ...{ cursor: moving ? 'grabbing' : 'grab', touchAction: 'none' } }]}>
        <GripVertical size={19} color={moving || selected ? c.accent : c.muted} />
      </View>}
      {children}
    </Animated.View>
  </View>;
}

const ss = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', borderRadius: 9 },
  lifted: { boxShadow: '0px 4px 12px rgba(0,0,0,0.35)' },
});
