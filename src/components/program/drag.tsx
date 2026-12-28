import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type PropsWithChildren } from 'react';
import { AppState, PanResponder, Platform, ScrollView, Text, View, useWindowDimensions, type ScrollViewProps, type ViewProps } from 'react-native';
import { clamp } from '../../model';
import { blockTitles, walk, type Block, type Op } from '../../program/blocks';
import { slotKey, type Slot } from '../../program/editing';
import { ui } from '../../ui';
import { blockColors, blockIcons } from './blockVisuals';
import { slotDistance } from './geometry';

type Point = { x: number; y: number };
type Bounds = Point & { width: number; height: number };
export type Source = Block | Op;
type Phase = 'start' | 'move' | 'finish' | 'cancel';
export type DragHandler = (source: Source, phase: Phase, x: number, y: number) => void;
export type BoxRef = ComponentRef<typeof View>;
type Anchor = { node: BoxRef; slot: Slot };
type Drag = {
  source: Source; point: Point; origin: Point; pending: number; released: boolean;
  bounds?: Bounds; bin?: Bounds;
  points: (Bounds & { slot: Slot })[];
};
type Preview = Point & { source: Source; focus?: string; overBin: boolean };

function inside(point: Point, box?: Bounds) {
  return !!box && point.x >= box.x && point.x < box.x + box.width &&
    point.y >= box.y && point.y < box.y + box.height;
}

type Swipe = (distance: number, animated?: boolean) => boolean;

// A drag handle must work even inside a ScrollView. When a long script fills
// the viewport, a quick vertical swipe on the text should still scroll it.
export function useTouchList() {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const content = useRef(0);
  const height = useRef(0);
  const swipe = useCallback<Swipe>((distance, animated = false) => {
    const limit = content.current - height.current;
    if (limit <= 1 || !height.current) return false;
    const y = clamp(offset.current - distance, 0, limit);
    if (y !== offset.current) {
      if (!animated) offset.current = y;
      scroll.current?.scrollTo({ y, animated });
    }
    return true;
  }, []);
  const props: ScrollViewProps = {
    onLayout: e => { height.current = e.nativeEvent.layout.height; },
    onScroll: e => { offset.current = e.nativeEvent.contentOffset.y; },
    onContentSizeChange: (_, h) => { content.current = h; },
    scrollEventThrottle: 16,
  };
  return { scroll, offset, content, swipe, props };
}

export function DragSource({ source, label, onDrag, onTap, children, disabled, selected, testID, swipe }: PropsWithChildren<{
  source: Source; label: string; onDrag: DragHandler; onTap: () => void; disabled?: boolean; selected?: boolean; testID?: string;
  swipe: Swipe;
}>) {
  const handlers = useRef({ onDrag, onTap, disabled, source, swipe });
  handlers.current = { onDrag, onTap, disabled, source, swipe };
  const moved = useRef(false);
  const recognizer = useMemo(() => {
    let scrollUntil = 0, lastY = 0, scrolling = false, cancelled = false;
    function interrupt() {
      cancelled = moved.current = true;
      handlers.current.onDrag(handlers.current.source, 'cancel', 0, 0);
    }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !handlers.current.disabled,
      onMoveShouldSetPanResponder: () => !handlers.current.disabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: ({ nativeEvent: e }) => {
        moved.current = false;
        cancelled = false;
        lastY = 0;
        scrolling = false;
        const finger = Platform.OS !== 'web' || ('type' in e && e.type === 'touchstart');
        const x = e.changedTouches[0]?.locationX ?? e.locationX;
        // The grip always drags. Holding anywhere also initiates a drag.
        scrollUntil = finger && x > 40 ? Date.now() + 260 : 0;
      },
      // A second finger can land and lift without either touch moving.
      onPanResponderStart: (_, g) => {
        if (g.numberActiveTouches > 1) interrupt();
      },
      onPanResponderMove: (_, g) => {
        if (cancelled) return;
        if (g.numberActiveTouches > 1) return interrupt();
        if (!moved.current && Math.hypot(g.dx, g.dy) < 5) return;
        if (scrolling || (!moved.current && Date.now() < scrollUntil && Math.abs(g.dy) > Math.abs(g.dx) * 1.4)) {
          scrolling = handlers.current.swipe(g.dy - lastY);
          lastY = g.dy;
          if (scrolling) { moved.current = true; return; }
        }
        const { source: from, onDrag: drag } = handlers.current;
        drag(from, moved.current ? 'move' : 'start', g.x0 + g.dx, g.y0 + g.dy);
        moved.current = true;
      },
      onPanResponderRelease: ({ nativeEvent: e }, g) => {
        if (cancelled) return;
        const { source: from, onDrag: drag, onTap: tap, disabled: locked } = handlers.current;
        if (scrolling) {
          if (Number.isFinite(g.vy)) handlers.current.swipe(clamp(g.vy * 100, -160, 160), true);
          return;
        }
        if (moved.current) {
          // A fast release may travel past the final move event.
          const end = e.changedTouches[0];
          drag(from, 'finish', end?.pageX ?? g.x0 + g.dx, end?.pageY ?? g.y0 + g.dy);
        } else if (Platform.OS !== 'web' && !locked) tap();
      },
      onPanResponderTerminate: interrupt,
    });
  }, []);
  const onKeyDown: ViewProps['onKeyDown'] = e => {
    if (!disabled && (e.nativeEvent.key === 'Enter' || e.nativeEvent.key === ' ')) { e.preventDefault(); onTap(); }
  };
  return <View {...recognizer.panHandlers} testID={testID} accessible accessibilityRole="button"
    accessibilityLabel={label} accessibilityState={{ disabled, selected }} aria-disabled={disabled} aria-selected={selected}
    onAccessibilityTap={() => { if (!disabled) onTap(); }} focusable={!disabled}
    {...(Platform.OS === 'web' && {
      // On touch, let the click land before replacing the palette with
      // controls underneath it. Cancelling touchend also loses the first
      // genuine mouse gesture on a laptop with a touchscreen.
      tabIndex: disabled ? -1 : 0, onKeyDown,
      onClick: () => { if (!disabled && !moved.current) onTap(); },
    })}
    style={[{ opacity: disabled ? .45 : 1 }, Platform.OS === 'web' && !disabled && { ...{ cursor: 'grab', touchAction: 'none', userSelect: 'none' } }]}>
    <View pointerEvents="none">{children}</View>
  </View>;
}

export function useProgramDrag(drop: (source: Source, slot: Slot) => void, remove: (id: string) => void) {
  const root = useRef<BoxRef>(null);
  const viewport = useRef<BoxRef>(null);
  const bin = useRef<BoxRef>(null);
  const { width, height } = useWindowDimensions();
  const { scroll, offset, content, props, swipe } = useTouchList();
  // Each program mounts its own canvas. The previous scroll offset must not
  // influence hit testing or revealing the selection on the new canvas.
  const attachScroll = useCallback((node: ComponentRef<typeof ScrollView> | null) => {
    if (node !== scroll.current) offset.current = 0;
    scroll.current = node;
  }, [scroll, offset]);
  const anchors = useRef(new Map<string, Anchor>());
  const active = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<Preview>();
  const register = useCallback((slot: Slot, node: BoxRef | null) => {
    if (node) anchors.current.set(slotKey(slot), { slot, node });
    else anchors.current.delete(slotKey(slot));
  }, []);
  const cancel = useCallback(() => { active.current = null; setPreview(undefined); }, []);
  useEffect(() => {
    // Coordinates are measured once per gesture. Rotation invalidates them.
    cancel();
    const app = AppState.addEventListener('change', s => { if (s !== 'active') cancel(); });
    let cancelling = false;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (!active.current && !cancelling)) return;
      // The web modal handles Escape on keyup, after the drag has ended.
      e.preventDefault();
      e.stopPropagation();
      cancelling = e.type === 'keydown';
      cancel();
    };
    if (Platform.OS === 'web') {
      window.addEventListener('blur', cancel);
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('keyup', onKey, true);
    }
    return () => {
      active.current = null;
      app.remove();
      if (Platform.OS === 'web') {
        window.removeEventListener('blur', cancel);
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('keyup', onKey, true);
      }
    };
  }, [cancel, width, height]);
  const reveal = useCallback((slot: Slot) => {
    requestAnimationFrame(() => {
      const anchor = anchors.current.get(slotKey(slot));
      if (!anchor || active.current) return;
      viewport.current?.measureInWindow((_, top, __, height) => {
        anchor.node.measureInWindow((_, y) => {
          if (active.current || height < 1) return;
          const change = y < top + 8 ? y - top - 26 : y > top + height - 108 ? y - top - height + 126 : 0;
          if (change) scroll.current?.scrollTo({ y: Math.max(0, offset.current + change), animated: true });
        });
      });
    });
  }, []);
  // Use the nearest connection, not a narrow strip under the cursor. An x
  // offset lets a drop near a repeat's left spine escape the inner sequence.
  const destination = useCallback((session: Drag) => {
    const { bounds: box, point } = session;
    if (inside(point, session.bin)) return 'delete';
    if (!inside(point, box)) return;
    let closest: Slot | undefined, distance = Infinity;
    for (const p of session.points) {
      const cost = slotDistance(point.x, point.y + offset.current, p);
      if (cost < distance) { distance = cost; closest = p.slot; }
    }
    return closest;
  }, []);
  const draw = useCallback((session: Drag) => {
    if (active.current !== session) return;
    const target = session.pending ? undefined : destination(session);
    setPreview({ x: session.point.x - session.origin.x, y: session.point.y - session.origin.y,
      source: session.source, overBin: target === 'delete', focus: target && target !== 'delete' ? slotKey(target) : undefined });
  }, [destination]);
  function finish(session: Drag) {
    const target = destination(session);
    cancel();
    if (target === 'delete') {
      if (typeof session.source !== 'string') remove(session.source.id);
    } else if (target) drop(session.source, target);
  }
  const handle: DragHandler = (source, phase, x, y) => {
    if (phase === 'cancel') return cancel();
    if (phase === 'start') {
      if (!root.current || !viewport.current) return;
      const blocked = new Set(typeof source === 'string' ? [] : [...walk([source])].map(b => b.id));
      const eligible = Array.from(anchors.current.values()).filter(({ slot }) => !slot.parent || !blocked.has(slot.parent));
      // Palette templates can only be inserted. Only a command that came
      // from the script can be dropped back into the palette for removal.
      const zone = typeof source !== 'string' ? bin.current : null;
      const session: Drag = { source, point: { x, y }, origin: { x: 0, y: 0 }, points: [],
        pending: eligible.length + 2 + (zone ? 1 : 0), released: false };
      active.current = session;
      // Measurements may complete after release. Resolve against the full set
      // of seams exactly once, unless this gesture has already been cancelled.
      const measured = () => {
        if (active.current !== session || --session.pending) return;
        if (session.released) finish(session);
        else draw(session);
      };
      root.current.measureInWindow((left, top) => { session.origin = { x: left, y: top }; measured(); });
      viewport.current.measureInWindow((left, top, width, height) => {
        session.bounds = { x: left, y: top, width, height }; measured();
      });
      zone?.measureInWindow((x, y, width, height) => {
        if (bin.current === zone) session.bin = { x, y, width, height };
        measured();
      });
      const base = offset.current;
      for (const { slot, node } of eligible) {
        node.measureInWindow((left, top, width, height) => {
          if (width > 0) session.points.push({ slot, x: left, y: top + height / 2 + base, width, height });
          measured();
        });
      }
      return;
    }
    const session = active.current;
    if (!session) return;
    session.point = { x, y };
    if (phase === 'move') return draw(session);
    session.released = true;
    if (!session.pending) finish(session);
  };
  const dragging = !!preview;
  useEffect(() => {
    if (!dragging) return;
    const timer = setInterval(() => {
      const session = active.current, box = session?.bounds;
      if (!session || session.released || session.pending || !box || session.point.x < box.x || session.point.x > box.x + box.width) return;
      const y = session.point.y - box.y;
      if (y < 0 || y > box.height) return;
      const dy = y < 38 ? -10 : y > box.height - 38 ? 10 : 0;
      const next = clamp(offset.current + dy, 0, Math.max(0, content.current - box.height));
      if (next !== offset.current) {
        offset.current = next;
        scroll.current?.scrollTo({ y: next, animated: false });
        draw(session);
      }
    }, 36);
    return () => clearInterval(timer);
  }, [dragging, draw]);
  return { root, viewport, bin, scroll: attachScroll, props, swipe, preview, handle, register, cancel, reveal };
}

export function FloatingBlock({ preview }: { preview: Preview }) {
  const op = typeof preview.source === 'string' ? preview.source : preview.source.op;
  const Icon = blockIcons[op];
  return <View pointerEvents="none" style={[ui.row, { position: 'absolute', top: preview.y - 60, left: preview.x - 65,
    backgroundColor: blockColors[op], padding: 12, borderWidth: 1, borderColor: '#FFFFFFAA', borderRadius: 11,
    boxShadow: '0px 10px 24px rgba(0,0,0,0.38)', zIndex: 32, opacity: .96 }]}>
    <Icon color="#FFF" size={18} /><Text style={ui.label}>{blockTitles[op]}</Text>
  </View>;
}
