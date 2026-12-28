import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type PointerEvent, type ReactNode, type WheelEvent } from 'react';
import { Animated, AppState, Easing, Platform, ScrollView, View, type GestureResponderEvent } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import type { Section } from '../sections';
import { sectionPageOffset, sectionPages, tabGap, wheelSectionOffset, type SectionDrag } from '../toolbar';
import { Action, c, ui, useReducedMotion } from '../ui';

type Direction = -1 | 1;
type Step = (direction: Direction, repeating?: boolean) => void;
const repeatMs = 180;

function Arrow({ direction, width, disabled, highlighted, step, drag }: {
  direction: Direction; width: number; disabled: boolean; highlighted: boolean; step: Step; drag: SectionDrag | null;
}) {
  const [held, setHeld] = useState(false);
  const Icon = direction < 0 ? ChevronLeft : ChevronRight;
  const label = direction < 0 ? 'Прокрутить разделы влево' : 'Прокрутить разделы вправо';
  useEffect(() => {
    if (!held) return;
    const stop = () => setHeld(false);
    if (disabled || drag) { stop(); return; }
    const timer = setInterval(() => step(direction, true), repeatMs);
    const sub = AppState.addEventListener('change', state => { if (state !== 'active') stop(); });
    if (Platform.OS === 'web') window.addEventListener('blur', stop);
    return () => {
      clearInterval(timer);
      sub.remove();
      if (Platform.OS === 'web') window.removeEventListener('blur', stop);
    };
  }, [held, disabled, direction, step, drag]);
  const hovering = drag?.edge === direction;
  return <Action label={label} tooltip={label} disabled={disabled} hint="Удерживайте для быстрой прокрутки"
    onPress={() => step(direction)} onLongPress={() => { step(direction, true); setHeld(true); }} onPressOut={() => setHeld(false)}
    style={[ui.center, { width, height: 40, borderRadius: 9, backgroundColor: hovering ? c.accent : c.panel2,
      pointerEvents: drag ? 'none' : 'auto' }]}>
    <Icon color={hovering ? c.onAccent : highlighted ? c.accent : c.text} size={20} />
  </Action>;
}

export interface TabWindow {
  start: number; take: number; stride: number; tool: number;
  drag: SectionDrag | null; show: (value: SectionDrag | null) => void;
  measureLeft: (receive: (left: number) => void) => void;
}

export function SectionPager({ start, take, count, active, width, tool, step, preview, children }: {
  start: number; take: number; count: number; active: number; width: number; tool: number;
  step: (direction: Direction) => void; preview: (index: number) => ReactNode; children: (strip: TabWindow) => ReactNode;
}) {
  const stride = (width + tabGap) / take;
  const viewport = useRef<ComponentRef<typeof View>>(null);
  const [drag, show] = useState<SectionDrag | null>(null);
  const first = drag?.start ?? start;
  const [slide] = useState(() => new Animated.Value(-start * stride));
  const [span, setSpan] = useState({ first: start, last: start });
  const motion = useRef<'tap' | 'hold' | null>(null);
  const reduced = useReducedMotion();
  const shift = useCallback((direction: Direction, repeating = false) => {
    motion.current = repeating ? 'hold' : 'tap';
    step(direction);
  }, [step]);

  // Measure the fixed clipping window. The lifted tab can move before
  // an asynchronous measurement returns, especially on a fast mouse drag.
  const measureLeft = (receive: (left: number) => void) => {
    const node = viewport.current;
    if (!node) return;
    if (Platform.OS === 'web') receive((node as unknown as HTMLElement).getBoundingClientRect().left);
    else node.measureInWindow(receive);
  };

  // A fast drag can start a browser fling and swallow the very next tap.
  // Only the editor strip owns this gesture. Drive tabs still scroll natively.
  useEffect(() => {
    if (Platform.OS !== 'web' || !viewport.current) return;
    const node = viewport.current as unknown as HTMLElement;
    const preventFling = (e: TouchEvent) => {
      if (e.cancelable && e.touches.length === 1) e.preventDefault();
    };
    node.addEventListener('touchmove', preventFling, { passive: false });
    return () => node.removeEventListener('touchmove', preventFling);
  }, []);

  // Keep the strip in one coordinate system. A second press retargets the
  // running animation from its current position, including on reversal.
  useLayoutEffect(() => {
    const action = motion.current;
    motion.current = null;
    const target = -start * stride;
    const settle = () => setSpan(s => s.first === start && s.last === start ? s : { first: start, last: start });
    if (!action || reduced) {
      slide.setValue(target);
      settle();
      return;
    }
    // Holding an arrow may interrupt every preceding animation. Only the
    // adjacent departing tabs can still be on screen between repeat ticks.
    setSpan(s => ({
      first: Math.max(start - 3, Math.min(s.first, start)),
      last: Math.min(start + 3, Math.max(s.last, start)),
    }));
    const animation = Animated.timing(slide, {
      toValue: target, duration: action === 'hold' ? repeatMs : 270,
      easing: action === 'hold' ? Easing.linear : Easing.bezier(0.23, 0.62, 0.32, 1),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    });
    animation.start(({ finished }) => { if (finished) settle(); });
    return () => animation.stop();
  }, [start, count, stride, take, reduced, slide]);

  // Only live tabs participate in reordering and keyboard navigation. Keep
  // departing labels visible until they have slid beyond the clipping edge.
  const departing: ReactNode[] = [];
  for (let i = span.first; i < Math.min(count, span.last + take); i++) {
    if (i >= start && i < start + take) continue;
    departing.push(<View key={i} aria-hidden importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', left: i * stride, height: 44, pointerEvents: 'none' }}>
      {preview(i)}
    </View>);
  }
  return <>
    <Arrow direction={-1} width={tool} disabled={first === 0} highlighted={!drag && active < first} step={shift} drag={drag} />
    <View ref={viewport} style={{ width, height: 44, overflow: 'hidden' }}>
      <Animated.View style={{ width: count * stride, height: 44, transform: [{ translateX: slide }] }}>
        <View style={{ position: 'absolute', left: start * stride, width, height: 44 }}>
          {children({ start, take, stride, tool, drag, show, measureLeft })}
        </View>
        {!drag && departing}
      </Animated.View>
    </View>
    <Arrow direction={1} width={tool} disabled={first + take === count} highlighted={!drag && active >= first + take} step={shift} drag={drag} />
  </>;
}

export interface DriveTabSlot {
  width?: number;
  scrollable: boolean;
  canPress: () => boolean;
  reveal: () => void;
}

interface Props {
  sections: Section[];
  selected: string;
  width: number;
  tabRequest: number;
  children: (section: Section, slot: DriveTabSlot) => ReactNode;
}

// Native scroll views handle their own inertia. In a browser, bound the time
// to reveal even a distant search result and accumulate consecutive wheel ticks.
function useTabScroll(width: number) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const reduced = useReducedMotion();
  const pending = useRef<{ frame: number; target: number; wheel?: number } | null>(null);
  const stop = useCallback(() => {
    if (pending.current) cancelAnimationFrame(pending.current.frame);
    pending.current = null;
  }, []);
  useLayoutEffect(() => stop, [stop, width, reduced]);

  function move(from: number, target: number, animate: boolean, wheel?: number) {
    if (wheel != null && pending.current?.target === target) {
      pending.current.wheel = wheel;
      return;
    }
    stop();
    const animated = animate && !reduced;
    if (!animated || Platform.OS !== 'web') {
      ref.current?.scrollTo({ x: target, animated });
      return;
    }
    const start = performance.now();
    const duration = Math.min(310, 190 + Math.abs(target - from) * 0.2);
    const motion = { frame: 0, target, wheel };
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      const x = from + (target - from) * (t * t * (3 - 2 * t));
      const done = Math.abs(motion.target - x) < 0.5;
      ref.current?.scrollTo({ x: done ? motion.target : x, animated: false });
      if (done) pending.current = null;
      else motion.frame = requestAnimationFrame(tick);
    };
    pending.current = motion;
    motion.frame = requestAnimationFrame(tick);
  }
  function wheel(e: WheelEvent<HTMLElement>) {
    if (e.deltaX || !e.deltaY || e.ctrlKey || e.shiftKey) { stop(); return; }
    const el = e.currentTarget;
    const target = pending.current?.wheel ?? el.scrollLeft;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? width : 1;
    const x = wheelSectionOffset(el.scrollLeft, target, e.deltaY * unit, el.scrollWidth - el.clientWidth);
    const page = e.deltaY > 0 ? Math.ceil(x / width) : Math.floor(x / width);
    move(el.scrollLeft, page * width, true, x);
  }
  return { ref, move, stop, wheel, pending };
}

// Only the tab strip scrolls in drive mode. A swipe must never select a
// section, even at the end of the list where the scroll offset cannot change.
export function SectionScroll({ sections, selected, width, tabRequest, children }: Props) {
  const { ref, move, stop, wheel, pending } = useTabScroll(width);
  const [position] = useState(() => new Animated.Value(0));
  const measured = useRef(new Map<string, number>());
  const [sizes, setSizes] = useState<number[]>([]);
  const slots = useMemo(() => sectionPages(width, sizes), [width, sizes]);
  const last = slots[slots.length - 1]?.page ?? 0;
  const thumb = Math.max(8, 48 / (last + 1));
  const activePage = slots[sections.findIndex(s => s.id === selected)]?.page ?? 0;
  const previous = useRef(slots);
  const offset = useRef(0);
  const origin = useRef(0);
  const settling = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touching = useRef(false);
  const pointer = useRef<number | null>(null);
  const gesture = useRef({ x: 0, y: 0, left: 0, moved: false });
  const canPress = () => !gesture.current.moved;
  const checkTouch = ({ nativeEvent: e }: GestureResponderEvent) => {
    // At a scroll boundary the browser may skip touchmove on a short swipe.
    // The final coordinates are still available in changedTouches.
    const point = e.changedTouches[0] ?? e.touches[0] ?? e;
    const start = gesture.current;
    if (Math.abs(point.pageX - start.x) > 6 || Math.abs(point.pageY - start.y) > 8) start.moved = true;
  };

  // Measure each unconstrained title once before assigning slots. Listening
  // to the wrapped size afterwards would make the next fit progressively narrower.
  function measure(id: string, size: number) {
    if (!size || measured.current.get(id) === size) return;
    measured.current.set(id, size);
    if (measured.current.size === sections.length) setSizes(sections.map(s => measured.current.get(s.id)!));
  }
  const cancelSettle = useCallback(() => {
    if (settling.current !== null) clearTimeout(settling.current);
    settling.current = null;
  }, []);
  function reveal(animate = true) {
    cancelSettle();
    const x = activePage * width;
    if (!animate) position.setValue(x);
    if (Math.abs(offset.current - x) > 0.5 || !animate) move(offset.current, x, animate);
    origin.current = x;
  }
  // iOS pages natively. On the web let the finger and trackpad coast, then
  // finish the gesture at a page boundary without selecting a section.
  function settle(delay: number) {
    cancelSettle();
    if (Platform.OS !== 'web' || touching.current || pointer.current !== null || pending.current) return;
    const x = sectionPageOffset(offset.current, origin.current, width, last);
    if (Math.abs(offset.current - x) <= 0.5) { origin.current = x; return; }
    settling.current = setTimeout(() => {
      origin.current = x;
      move(offset.current, x, true);
    }, delay);
  }
  useLayoutEffect(() => {
    stop();
    reveal(previous.current === slots);
    previous.current = slots;
    return cancelSettle;
  }, [selected, slots, tabRequest, stop, cancelSettle]);

  // A Windows mouse has no native drag-to-scroll. Let the browser handle
  // touch and trackpad gestures, and capture the mouse only after a drag.
  const mouse: object = Platform.OS === 'web' ? {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      stop();
      cancelSettle();
      origin.current = e.currentTarget.scrollLeft;
      if (e.pointerType === 'mouse' && e.button === 0) {
        pointer.current = e.pointerId;
        gesture.current = { x: e.clientX, y: e.clientY, left: e.currentTarget.scrollLeft, moved: false };
      }
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (pointer.current !== e.pointerId || !(e.buttons & 1)) return;
      const start = gesture.current;
      const dx = e.clientX - start.x;
      if (!start.moved && Math.abs(dx) <= 6 && Math.abs(e.clientY - start.y) <= 8) return;
      if (!start.moved) e.currentTarget.setPointerCapture(e.pointerId);
      start.moved = true;
      e.currentTarget.scrollLeft = start.left - dx;
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (pointer.current !== e.pointerId) return;
      pointer.current = null;
      offset.current = e.currentTarget.scrollLeft;
      settle(0);
    },
    onPointerCancel: () => { pointer.current = null; settle(80); },
    onPointerLeave: () => { pointer.current = null; settle(80); },
    onKeyDown: () => { stop(); gesture.current.moved = false; },
    onWheel: (e: WheelEvent<HTMLElement>) => { cancelSettle(); wheel(e); },
  } : {};

  return <View style={{ width, height: 44 }}>
    <ScrollView ref={ref} horizontal testID="section-scroll" {...mouse}
      contentContainerStyle={{ alignItems: 'center' }} pagingEnabled={Platform.OS !== 'web'}
      showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" directionalLockEnabled
      bounces={false} scrollsToTop={false} scrollEventThrottle={16}
      onContentSizeChange={() => { if (slots.length) reveal(false); }}
      onScroll={({ nativeEvent: e }) => {
        const x = e.contentOffset.x;
        offset.current = x;
        position.setValue(x);
        settle(80);
      }}
      onScrollBeginDrag={() => { gesture.current.moved = true; }}
      onTouchStart={({ nativeEvent: e }) => {
        touching.current = true;
        cancelSettle();
        origin.current = offset.current;
        const point = e.changedTouches[0] ?? e.touches[0] ?? e;
        gesture.current = { x: point.pageX, y: point.pageY, left: 0, moved: false };
      }}
      onTouchMove={checkTouch} onTouchEnd={e => { touching.current = false; checkTouch(e); settle(80); }}
      onTouchCancel={() => { touching.current = false; gesture.current.moved = true; settle(80); }}>
      {sections.map((section, i) => <View key={section.id} style={[ui.center, { width: slots[i]?.width, flexDirection: 'row', flexShrink: 0 }]}>
        <View onLayout={!slots.length ? e => measure(section.id, e.nativeEvent.layout.width) : undefined} style={{ flexShrink: 0 }}>
          {children(section, { width: slots[i]?.width, scrollable: last > 0, canPress, reveal })}
        </View>
      </View>)}
    </ScrollView>
    {last > 0 && <View style={{ position: 'absolute', bottom: -5, alignSelf: 'center', width: 48, height: 3,
      borderRadius: 2, backgroundColor: c.border, pointerEvents: 'none' }}>
      <Animated.View style={{ width: thumb, height: 3, borderRadius: 2, backgroundColor: c.faint,
        transform: [{ translateX: position.interpolate({ inputRange: [0, width * last], outputRange: [0, 48 - thumb], extrapolate: 'clamp' }) }] }} />
    </View>}
  </View>;
}
