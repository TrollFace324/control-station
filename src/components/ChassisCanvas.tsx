import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ArrowDown, ArrowLeftRight, ArrowUp, Check, Grip, Move, Plus, Trash2, X } from 'lucide-react-native';
import { axle, canMoveCell, positionNames, positions, rowAt, slotAt, type Position } from '../chassis';
import type { Odometry } from '../model';
import { Action, Button, IconButton, c, portTag, ui } from '../ui';
import { chassis, positionTarget, robotGeometry, scaledBox } from '../wheels';
import { RobotUnderside, Tyre } from './RobotUnderside';
import { useDragGuard, WheelHandle, type WheelGesture } from './WheelHandle';

type Preview = { from: Position; x: number; y: number; target?: Position };

export function ChassisCanvas({ od, selected, select, moving, setMoving, move, add, remove, setDragging }: {
  od: Odometry; selected?: Position; select: (p?: Position) => void; moving: boolean; setMoving: (v: boolean) => void;
  move: (from: Position, to: Position) => void; add: (p: Position) => void; remove: (p: Position) => void;
  setDragging: (v: boolean) => void;
}) {
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<Preview>();
  const held = useDragGuard<Position>(setDragging, () => setDrag(undefined));
  const body = od.chassis;
  const scale = width / chassis.width;
  const geometry = robotGeometry(body, true);
  const movingFrom = drag?.from ?? (moving ? selected : undefined);
  const tap = (p: Position) => {
    if (moving && selected) {
      if (p === selected) setMoving(false);
      else if (canMoveCell(od, selected, p)) move(selected, p);
    } else if (body.cells.includes(p)) select(selected === p ? undefined : p);
    else add(p);
  };
  const gesture: WheelGesture<Position> = (from, phase, x, y) => {
    if (phase === 'start') {
      held.current = from;
      setDragging(true);
      return;
    }
    if (phase !== 'tap' && held.current !== from) return;
    const dest = positionTarget(body, x / scale, y / scale);
    const target = dest && canMoveCell(od, from, dest) ? dest : undefined;
    if (phase === 'move') {
      setDrag({ from, x, y, target });
      return;
    }
    held.current = null;
    setDrag(undefined);
    setDragging(false);
    if (phase === 'tap') tap(from);
    if (phase === 'release' && target) move(from, target);
  };
  const port = selected && od[slotAt(selected)]?.channel;
  const isSwap = !!drag?.target && body.cells.includes(drag.target);
  const transverse = body.cells.find(p => slotAt(p) === 'side');
  const full = body.cells.length === 7;
  return <View style={{ gap: 10 }}>
    <View testID="chassis-canvas" onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={{ width: '100%', aspectRatio: chassis.width / chassis.height }}>
      {width > 0 && <>
        <RobotUnderside scale={scale} body={body} editing />
        {positions.map(p => {
          const slot = slotAt(p);
          const isSide = slot === 'side';
          const area = scaledBox(geometry.box(p), scale);
          const active = selected === p;
          const over = drag?.target === p;
          const available = !!movingFrom && canMoveCell(od, movingFrom, p);
          const blocked = movingFrom && movingFrom !== p && !available;
          const label = positionNames[p].toLowerCase();
          if (!body.cells.includes(p)) {
            const relocation = isSide && transverse;
            const Icon = over ? Check : !relocation ? Plus : rowAt(p) < rowAt(relocation) ? ArrowUp : ArrowDown;
            const action = moving ? 'Переместить сюда · ' + label : relocation
              ? 'Перенести поперечную ячейку · ' + label : 'Добавить ячейку · ' + label;
            return <Action key={p} testID={'site-' + p} disabled={!!blocked} hitSlop={3} label={action} tooltip={action}
              onPress={() => tap(p)} style={[styles.empty, ui.center, area, available && styles.target, over && styles.over]}>
              <Icon size={Math.max(17, 20 * scale)} strokeWidth={2} color={over ? c.onAccent : available ? c.accent : '#A7B3C5'} />
            </Action>;
          }
          const w = od[slot];
          return <WheelHandle<Position> key={p} prefix="site-" source={p} box={area} onGesture={gesture} hint={w ? 'Порт ' + w.channel : undefined}
            label={(moving && !active ? 'Поменять местами · ' : 'Ячейка · ') + label} dragging={drag?.from === p} selected={active}>
            <View style={[styles.cell, ui.center, active && styles.selected, available && styles.target, over && styles.over,
              drag?.from === p && { opacity: .35 }]}>
              {over ? <ArrowLeftRight color={c.onAccent} size={22} /> : w ? <>
                <Tyre length={(isSide ? area.width : area.height) * .85} sideways={isSide} />
                <Text style={[ui.micro, styles.tag, active && styles.activeTag]} numberOfLines={1}>{portTag(w.channel, area.width - 16)}</Text>
              </> : <Grip size={Math.max(18, 22 * scale)} color={active ? c.accent : '#CDD9E9'} />}
            </View>
          </WheelHandle>;
        })}
        {drag && <View pointerEvents="none" testID="moving-site" style={[styles.floating, ui.center,
          { transform: [{ translateX: drag.x - 22 }, { translateY: drag.y - 68 },
            { rotate: axle(drag.target ?? drag.from) === 'side' ? '90deg' : '0deg' }] }]}>
          <Grip size={23} color={c.accent} />
        </View>}
      </>}
    </View>
    <View style={[styles.info, ui.row, movingFrom && styles.target]}>
      {drag ? <>
        {isSwap ? <ArrowLeftRight color={c.accent} size={22} /> : <Move color={c.accent} size={22} />}
        <View style={ui.grow}>
          <Text style={ui.label}>{drag.target ? positionNames[drag.target] : 'Выберите новое место'}</Text>
          <Text style={ui.small}>{isSwap ? 'Отпустите для обмена колёсами' : drag.target ? 'Отпустите для переноса' : positionNames[drag.from]}</Text>
        </View>
      </> : selected && moving ? <>
        <View style={ui.grow}>
          <Text style={ui.label}>Выберите новое место</Text>
          <Text style={ui.small}>Коснитесь колеса для обмена</Text>
        </View>
        <Button label="Отменить перемещение" title="Отменить" small icon={X} tone="light" onPress={() => setMoving(false)}
          style={{ minHeight: 44 }} />
      </> : selected ? <>
        <View style={ui.grow}>
          <Text style={ui.label} numberOfLines={2}>{positionNames[selected]}</Text>
          <Text style={ui.small} numberOfLines={2}>{port ? 'Порт ' + port : 'Ячейка без колеса'}</Text>
        </View>
        {width >= 420 ? <Button title="Перенести" label="Переместить ячейку" tone="light" small icon={Move}
          onPress={() => setMoving(true)} style={{ minHeight: 44 }} /> :
          <IconButton icon={Move} label="Переместить ячейку" filled onPress={() => setMoving(true)} style={styles.control} />}
        {width > 342 ? <Button title="Убрать" label="Убрать ячейку" tone="danger" small icon={Trash2}
          onPress={() => remove(selected)} style={{ minHeight: 44 }} /> :
          <IconButton icon={Trash2} label="Убрать ячейку" color={c.red} filled onPress={() => remove(selected)} style={styles.control} />}
      </> : <>
        <View style={[ui.center, styles.plus]}>{full ? <Grip color={c.accent} size={19} /> : <Plus color={c.accent} size={19} />}</View>
        <Text style={[ui.small, ui.grow]}>{full ? 'Все места заняты. Для переноса выберите ячейку.'
          : !body.cells.length ? 'Выберите шаблон или нажмите «+» там, где хотите установить колесо.'
          : 'Нажмите «+», чтобы добавить ячейку. Для переноса перетащите её.'}</Text>
      </>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  empty: { position: 'absolute', borderRadius: 12, borderWidth: 2, borderColor: '#8292A9',
    borderStyle: 'dashed', backgroundColor: 'rgba(17, 25, 36, 0.79)' },
  cell: { flex: 1, borderRadius: 12, borderWidth: 2, borderColor: '#93A7BE', backgroundColor: '#252F3B' },
  selected: { borderColor: c.accent, backgroundColor: '#432E21' },
  target: { backgroundColor: '#382A22', borderColor: c.accent },
  over: { borderStyle: 'solid', backgroundColor: c.accent, borderColor: '#FFE0CB' },
  tag: { position: 'absolute', maxWidth: '98%', paddingVertical: 2, paddingHorizontal: 4, borderRadius: 5,
    overflow: 'hidden', backgroundColor: '#232C37', color: c.text, borderWidth: 1, borderColor: '#77879B' },
  activeTag: { backgroundColor: c.accent, color: c.onAccent, borderColor: c.onAccent },
  floating: { position: 'absolute', width: 44, height: 54, left: 0, top: 0, zIndex: 5, borderRadius: 12,
    backgroundColor: '#2D231E', borderColor: c.accent, borderWidth: 2, boxShadow: '0px 7px 16px rgba(0,0,0,0.55)' },
  info: { backgroundColor: '#13171D', borderWidth: 1, borderColor: c.border, borderRadius: 12,
    paddingHorizontal: 13, paddingVertical: 9, minHeight: 72, gap: 10 },
  control: { width: 44, height: 44 },
  plus: { borderRadius: 9, width: 32, height: 32, backgroundColor: c.tint },
});
