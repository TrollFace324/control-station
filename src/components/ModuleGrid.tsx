import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, AppState, Easing, Platform, StyleSheet, View } from 'react-native';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react-native';
import Svg, { G, Polygon } from 'react-native-svg';
import { arrange, dragCenter, dropIndex, dropInsets, dropSide, previewMove, resizePlan, type Bounds, type Box, type Layout } from '../layout';
import type { Board, Module } from '../model';
import { dockPlan, type Arrangement, type Side } from '../tiling';
import { ResizeHandles, type ResizeAction } from './ResizeHandles';
import { c, ui, useReducedMotion } from '../ui';
import type { DragPhase, EditActions } from './Panel';

type Point = { x: number; y: number };
type Drag = { from: number; to: number; side?: Side };
type Session = Drag & { start: Point; origin: Point; moved: boolean };
const dragThreshold = 6;
type RenderModule = (module: Module, width: number, height: number, scale: number, edit?: EditActions) => ReactNode;
interface GridProps {
  section: string;
  board: Board;
  gap: number;
  editing: boolean;
  onConfigure: (module: Module, programId?: string) => void;
  arrangement?: Arrangement;
  onArrange: (layout: Arrangement) => void;
  onLayoutSize: (size: Bounds) => void;
  onReorder: (from: number, to: number) => void;
  renderModule: RenderModule;
  children: ReactNode;
}

const easing = Easing.bezier(0.22, 0.78, 0.22, 1);
const native = Platform.OS !== 'web';
const timing = (duration: number) => ({ duration, easing, useNativeDriver: native, isInteraction: false });

interface TileProps {
  id: string;
  box: Box;
  viewport: Bounds;
  scale: number;
  animate: boolean;
  edit: Omit<EditActions, 'drag'>;
  drag: (phase: DragPhase, x: number, y: number) => Point | 'tap' | undefined;
  children: (width: number, height: number, edit: EditActions) => ReactNode;
}

// Keep one set of screen-space values per module ID. Layout is calculated only
// on a change of destination. The animation itself uses transforms and opacity.
function Tile({ id, box, viewport, scale, animate, edit, drag, children }: TileProps) {
  const { width, height } = box;
  const w = width / scale, h = height / scale;
  const x = box.x + width / 2, y = box.y + height / 2;
  const held = !!edit.held;
  const [center] = useState(() => new Animated.ValueXY({ x, y }));
  const [size] = useState(() => new Animated.ValueXY({ x: width, y: height }));
  const [lift] = useState(() => new Animated.Value(0));
  const [front, setFront] = useState(false);
  const last = useRef({ x, y, width, height, held });
  const grabCenter = useRef<Point | null>(null);
  const transform = useMemo(() => {
    const zoom = lift.interpolate({ inputRange: [0, 1], outputRange: [1, 0.972] });
    return [
      { translateX: center.x }, { translateY: center.y },
      { scaleX: Animated.multiply(Animated.divide(size.x, w), zoom) },
      { scaleY: Animated.multiply(Animated.divide(size.y, h), zoom) },
    ];
  }, [center, size, lift, w, h]);

  useLayoutEffect(() => {
    const prev = last.current;
    last.current = { x, y, width, height, held };
    if (!animate) {
      if (!held) center.setValue({ x, y });
      size.setValue({ x: width, y: height });
      lift.setValue(0);
      setFront(false);
      return;
    }
    const duration = prev.held ? 210 : 245;
    if (!held && (prev.held || x !== prev.x || y !== prev.y)) {
      Animated.timing(center, { ...timing(duration), toValue: { x, y } }).start();
    }
    if (width !== prev.width || height !== prev.height) {
      Animated.timing(size, { ...timing(duration), toValue: { x: width, y: height } }).start();
    }
    if (held && !prev.held) {
      setFront(true);
      Animated.timing(lift, { ...timing(125), toValue: 1 }).start();
    } else if (prev.held && !held) {
      setFront(true);
      Animated.timing(lift, { ...timing(215), toValue: 0 }).start(({ finished }) => {
        if (finished) setFront(false);
      });
    }
  }, [x, y, width, height, center, size, lift, held, animate]);

  const follow: EditActions['drag'] = (phase, px, py) => {
    if (phase === 'start') grabCenter.current = null;
    const delta = drag(phase, px, py);
    if (!delta || delta === 'tap') return delta;
    // Sample a settling tile only when the first move actually starts a drag.
    const move = (point: Point) => {
      grabCenter.current = point;
      center.setValue(dragCenter(point.x + delta.x, point.y + delta.y, box, viewport));
    };
    if (grabCenter.current) move(grabCenter.current);
    else center.stopAnimation(move);
  };
  return <Animated.View testID={'module-' + id}
    style={[ui.block, styles.card, { left: -w / 2, top: -h / 2, width: w, height: h, transform },
      styles.editing, (front || held) && styles.front, held && styles.held]}>
    {children(w, h, { ...edit, drag: follow })}
    {(front || held) && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.outline,
      { opacity: animate ? lift : 1 }]} />}
  </Animated.View>;
}

function DropGuides({ box, side }: { box: Box; side?: Side }) {
  const { width: w, height: h } = box;
  const { x, y } = dropInsets(box);
  const pad = Math.min(14, x * 0.2, y * 0.2);
  // Keep the bevels parallel to the hit-test diagonals even on a short strip.
  // The gaps between the rounded strokes are part of the touch targets too.
  const seam = pad * 0.8 * Math.hypot(x, y);
  const outerX = (pad * x + seam) / y, innerX = x + (seam - pad * x) / y;
  const outerY = (pad * y + seam) / x, innerY = y + (seam - pad * y) / x;
  const zones = [
    { key: 'top', Icon: ArrowUp, bounds: { left: x, top: 0, width: w - x * 2, height: y },
      points: [outerX, pad, w - outerX, pad, w - innerX, y - pad, innerX, y - pad] },
    { key: 'bottom', Icon: ArrowDown, bounds: { left: x, top: h - y, width: w - x * 2, height: y },
      points: [innerX, h - y + pad, w - innerX, h - y + pad, w - outerX, h - pad, outerX, h - pad] },
    { key: 'left', Icon: ArrowLeft, bounds: { left: 0, top: y, width: x, height: h - y * 2 },
      points: [pad, outerY, x - pad, innerY, x - pad, h - innerY, pad, h - outerY] },
    { key: 'right', Icon: ArrowRight, bounds: { left: w - x, top: y, width: x, height: h - y * 2 },
      points: [w - pad, outerY, w - pad, h - outerY, w - x + pad, h - innerY, w - x + pad, innerY] },
  ];
  return <View pointerEvents="none" testID={'dock-active-' + (side ?? 'center')}
    style={[styles.guides, { left: box.x, top: box.y, width: w, height: h }]}>
    <Svg width={w} height={h}>
      {zones.map(({ key, points }) => {
        const color = side === key ? c.accent : '#23272E';
        const path = points.join(' ');
        return <G key={key} opacity={side === key ? 1 : 0.9} strokeLinejoin="round">
          <Polygon points={path} fill={color} stroke={side === key ? '#FFAF7B' : '#A86740'} strokeWidth={pad + 2} />
          <Polygon points={path} fill={color} stroke={color} strokeWidth={pad} />
        </G>;
      })}
    </Svg>
    {zones.map(({ key, Icon, bounds }) =>
      <View key={key} testID={'dock-' + key} style={[ui.center, { position: 'absolute' }, bounds]}>
        <Icon size={Math.min(34, bounds.width * 0.84, bounds.height * 0.84)}
          color={side === key ? c.onAccent : c.accent} strokeWidth={2.5} />
      </View>)}
  </View>;
}

export function ModuleGrid({ section, board, gap, editing, arrangement, onArrange, onLayoutSize,
  onConfigure, onReorder, renderModule, children }: GridProps) {
  const reduced = useReducedMotion();
  const canvas = useRef<ComponentRef<typeof View>>(null);
  const origin = useRef<Point>({ x: 0, y: 0 });
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [pending, setDrag] = useState<(Drag & { base: Layout }) | null>(null);
  const session = useRef<Session | null>(null);
  const resizeKeys = useRef<string[] | null>(null);
  const [resizing, setResizing] = useState<{ base: Layout; keys: string[]; layout?: Arrangement } | null>(null);
  const previousViewport = useRef(viewport);
  const base = useMemo(() => arrange(board, viewport.width, viewport.height, editing, arrangement),
    [board, viewport, editing, arrangement]);
  const resize = resizing?.base === base ? resizing : null;
  const animate = !reduced && !resize && previousViewport.current === viewport;
  useEffect(() => onLayoutSize(viewport), [viewport, onLayoutSize]);
  const drag = pending?.base === base ? pending : null;
  const preview = useMemo(() => {
    if (resize?.layout) return arrange(board, viewport.width, viewport.height, true, resize.layout);
    if (drag?.side && base.root !== undefined) {
      const docked = dockPlan(base.root, drag.from, drag.to, drag.side);
      if (docked) return arrange(board, viewport.width, viewport.height, true, docked);
    }
    return drag ? previewMove(board, base, viewport.width, drag.from, drag.to) : base;
  }, [base, board, drag, resize, viewport]);
  const slot = drag && drag.to >= 0 ? preview.boxes[drag.from] : undefined;
  const clear = useCallback(() => {
    session.current = null;
    resizeKeys.current = null;
    setDrag(null);
    setResizing(null);
  }, []);
  useLayoutEffect(() => {
    previousViewport.current = viewport;
    clear();
  }, [base, viewport, clear]);

  useEffect(() => {
    if (!editing) return;
    const app = AppState.addEventListener('change', state => { if (state !== 'active') clear(); });
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') clear(); };
    if (Platform.OS === 'web') {
      window.addEventListener('keydown', onKey);
      window.addEventListener('blur', clear);
    }
    return () => {
      app.remove();
      if (Platform.OS === 'web') {
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('blur', clear);
      }
    };
  }, [editing, clear]);

  const onResize: ResizeAction = (keys, phase, dx, dy, basis = base) => {
    if (!editing || session.current) return;
    if (phase === 'step') {
      if (resizeKeys.current) return;
      const layout = resizePlan(basis, keys, dx, dy, false);
      if (layout) onArrange(layout);
      return;
    }
    if (phase === 'start') {
      if (resizeKeys.current) return;
      resizeKeys.current = keys;
      setResizing({ base, keys });
      return;
    }
    if (resizeKeys.current !== keys) return;
    if (phase === 'cancel') { clear(); return; }
    const layout = Math.hypot(dx, dy) >= 3 ? resizePlan(basis, keys, dx, dy) : undefined;
    if (phase === 'finish') {
      clear();
      if (layout) onArrange(layout);
    } else setResizing({ base, keys, layout });
  };

  const onDrag = (from: number, phase: DragPhase, x: number, y: number): Point | 'tap' | undefined => {
    if (phase === 'start') {
      if (!editing || session.current || resizeKeys.current) return;
      session.current = { from, to: from, start: { x, y }, origin: origin.current, moved: false };
      return;
    }
    const active = session.current;
    if (!active || active.from !== from) return;
    if (phase === 'cancel') { clear(); return; }
    // A small finger wobble is still a tap. Once lifted, returning a card to
    // its original position must never open the settings dialog.
    const first = !active.moved;
    const delta = { x: x - active.start.x, y: y - active.start.y };
    const distance = Math.hypot(delta.x, delta.y);
    if (first && distance < dragThreshold) {
      if (phase === 'finish') {
        clear();
        return 'tap';
      }
      return;
    }
    active.moved = true;
    if (board.length < 2) {
      if (phase === 'finish') clear();
      return;
    }
    const px = x - active.origin.x, py = y - active.origin.y;
    const to = dropIndex(base, viewport.width, px, py, active.to);
    const side = to >= 0 && to !== from
      ? dropSide(base.boxes[to]!, px, py, to === active.to ? active.side : undefined) : undefined;
    if (phase === 'finish') {
      clear();
      if (to >= 0 && to !== from && distance >= dragThreshold) {
        const docked = side && base.root !== undefined ? dockPlan(base.root, from, to, side) : undefined;
        if (docked) onArrange(docked);
        else onReorder(from, to);
      }
      return;
    }
    // Only the held card updates on each pointer event. Its neighbours react
    // when the pointer enters a different slot, not on every pixel of travel.
    if (first || active.to !== to || active.side !== side) {
      active.to = to;
      active.side = side;
      setDrag({ from, to, side, base });
    }
    return delta;
  };

  return <View ref={canvas} testID="section-canvas" style={[ui.grow, styles.canvas, { marginTop: gap }]}
    onLayout={({ nativeEvent: { layout: v } }) => {
      canvas.current?.measureInWindow((x, y) => { origin.current = { x, y }; });
      setViewport(prev => prev.width === v.width && prev.height === v.height ? prev : { width: v.width, height: v.height });
    }}>
    {slot && <View pointerEvents="none" testID="drop-slot" style={[styles.slot,
      { left: slot.x, top: slot.y, width: slot.width, height: slot.height }]} />}
    {board.length ? base.boxes.map((box, i) => {
      const m = board[i]!;
      const key = section + '/' + m.id;
      const held = drag?.from === i;
      const scale = (held ? base : preview).scales[i]!;
      if (!editing) {
        const w = box.width / scale, h = box.height / scale;
        return <View key={key} testID={'module-' + m.id} style={[ui.block, styles.card, {
          left: box.x + (box.width - w) / 2, top: box.y + (box.height - h) / 2,
          width: w, height: h, transform: [{ scale }],
        }]}>{renderModule(m, w, h, scale)}</View>;
      }
      const edit = {
        held, configure: () => onConfigure(m),
        configureProgram: m.kind === 'program' ? (id: string) => onConfigure(m, id) : undefined,
      };
      return <Tile key={key} id={m.id} box={held ? box : preview.boxes[i]!} scale={scale} viewport={viewport}
        animate={animate} edit={edit}
        drag={(phase, x, y) => onDrag(i, phase, x, y)}>
        {(w, h, actions) => renderModule(m, w, h, scale, actions)}
      </Tile>;
    }) : children}
    {drag && drag.to >= 0 && drag.to !== drag.from && <DropGuides box={base.boxes[drag.to]!} side={drag.side} />}
    {editing && !drag && base.cuts.length > 0 && <ResizeHandles base={base} live={preview} board={board} active={resize?.keys}
      viewport={viewport} onResize={onResize} />}
  </View>;
}

const styles = StyleSheet.create({
  canvas: { minHeight: 0, overflow: 'hidden' },
  card: { position: 'absolute', overflow: 'hidden' },
  editing: { borderColor: '#4B505C' },
  front: { zIndex: 4, boxShadow: '0px 10px 24px rgba(0,0,0,0.36)' },
  held: { zIndex: 6, opacity: 0.94, borderColor: c.accent },
  outline: { borderRadius: 15, borderColor: c.accent, borderWidth: 2 },
  guides: { position: 'absolute', zIndex: 8, overflow: 'hidden', borderRadius: 16 },
  slot: { position: 'absolute', borderRadius: 16, borderStyle: 'dashed', borderWidth: 2,
    borderColor: c.accent, backgroundColor: 'rgba(255,139,70,0.09)' },
});
