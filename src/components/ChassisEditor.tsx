import { useEffect, useRef, useState } from 'react';
import { Platform, Text, View, useWindowDimensions } from 'react-native';
import { Check, Redo2, Undo2 } from 'lucide-react-native';
import { addCell, dropCell, installed, moveCell, setPreset, type Position } from '../chassis';
import type { Odometry } from '../model';
import { Button, Dialog, IconButton, ui } from '../ui';
import { ChassisCanvas } from './ChassisCanvas';
import { ChassisOptions, parseDimension, type Dimension } from './ChassisOptions';

type Draft = { od: Odometry; fields: Record<Dimension, string>; selected?: Position };
const dim = (v: number) => String(v).replace('.', ',');

const begin = (od: Odometry): Draft => ({ od, fields: { width: dim(od.chassis.width), length: dim(od.chassis.length) } });

// Keep one native Modal mounted while switching between the two screens.
// Only the scroll content and its temporary edit history are replaced.
export function ChassisEditor({ initial, save, children }: {
  initial: Odometry; save: (od: Odometry) => void; children: (open: () => void) => React.ReactElement;
}) {
  const { width, height } = useWindowDimensions();
  const wide = width >= 668;
  const [dragging, setDragging] = useState(false);
  const [moving, setMoving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => begin(initial));
  const [past, setPast] = useState<Draft[]>([]);
  const [future, setFuture] = useState<Draft[]>([]);
  const typing = useRef<Dimension | null>(null);
  const open = () => {
    typing.current = null;
    setDraft(begin(initial));
    setPast([]);
    setFuture([]);
    setMoving(false);
    setDragging(false);
    setEditing(true);
  };
  const close = () => setEditing(false);
  const { od, fields, selected } = draft;
  const invalid = !parseDimension(fields.width) || !parseDimension(fields.length);
  const mounted = installed(od).length;
  const commit = (next: Draft, key?: Dimension) => {
    if (!key || key !== typing.current) setPast(list => [...list.slice(-49), draft]);
    typing.current = key ?? null;
    setFuture([]);
    setDraft(next);
    setMoving(false);
  };
  const travel = (undo: boolean) => {
    const stack = undo ? past : future;
    const dest = stack[stack.length - 1];
    if (!dest) return;
    (undo ? setPast : setFuture)(stack.slice(0, -1));
    (undo ? setFuture : setPast)(list => [...list, draft]);
    setDraft(dest);
    typing.current = null;
    setMoving(false);
  };
  const updateCells = (nextOd: Odometry, active?: Position) => {
    const next = { ...draft, od: nextOd, selected: active };
    if (od === nextOd) { setMoving(false); setDraft(next); return; }
    commit(next);
  };
  const changeSize = (name: Dimension, raw: string) => {
    const size = parseDimension(raw);
    const chassis = size ? { ...od.chassis, [name]: size } : od.chassis;
    commit({ ...draft, od: { ...od, chassis }, fields: { ...fields, [name]: raw } }, name);
  };
  const dismiss = () => {
    if (moving) setMoving(false);
    else close();
  };
  useEffect(() => {
    if (!editing || Platform.OS !== 'web' || dragging) return;
    const key = (event: KeyboardEvent) => {
      if (event.altKey || event.defaultPrevented || event.target instanceof HTMLInputElement) return;
      if ((event.ctrlKey || event.metaKey) && (event.code === 'KeyZ' || event.code === 'KeyY')) {
        event.preventDefault();
        travel(event.code === 'KeyZ' && !event.shiftKey);
      } else if (selected && !moving && event.key === 'Delete') {
        event.preventDefault();
        updateCells(dropCell(od, selected));
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  if (!editing) return children(open);
  return <Dialog title="Схема робота" contentKey="chassis" width={910} onClose={dismiss} scrollEnabled={!dragging} compactBody
    header={<View style={[ui.row, { gap: 4 }]}>
      <IconButton icon={Undo2} label="Отменить правку схемы" disabled={!past.length || dragging}
        style={{ width: 40, height: 40 }} onPress={() => travel(true)} />
      <IconButton icon={Redo2} label="Повторить правку схемы" disabled={!future.length || dragging}
        style={{ width: 40, height: 40 }} onPress={() => travel(false)} />
    </View>}
    footer={<>
      {invalid ? <Text style={[ui.error, width > 610 ? ui.grow : { width: '100%' }]}>Размер корпуса от 1 до 20.000 мм.</Text> :
        width > 595 && <Text style={[ui.small, ui.grow]}>Ячеек  <Text style={ui.label}>{od.chassis.cells.length} / 7</Text>    ·    Колёс  <Text style={ui.label}>{mounted}</Text></Text>}
      <Button title="Отмена" tone="plain" onPress={close} />
      <Button title="Готово" icon={Check} disabled={invalid || dragging} onPress={() => { save(od); close(); }} />
    </>}>
    <View style={[{ gap: 16 }, wide && { flexDirection: 'row', alignItems: 'flex-start' }]}>
      <View style={wide ? { flex: 1.17, minWidth: 0, maxWidth: Math.max(328, (height - 267) * 1.1875) } :
        { alignSelf: 'center', width: '100%', maxWidth: 476 }}>
        <ChassisCanvas od={od} selected={selected} select={p => setDraft({ ...draft, selected: p })}
          moving={moving} setMoving={setMoving} setDragging={setDragging}
          move={(from, to) => updateCells(moveCell(od, from, to), to)} add={p => updateCells(addCell(od, p), p)}
          remove={p => updateCells(dropCell(od, p))} />
      </View>
      <View style={wide && { flex: 1, minWidth: 295 }}>
        <ChassisOptions body={od.chassis} fields={fields} changeSize={changeSize} endSize={() => { typing.current = null; }}
          changeShape={shape => { if (od.chassis.shape !== shape) commit({ ...draft, od: { ...od, chassis: { ...od.chassis, shape } } }); }}
          preset={n => updateCells(setPreset(od, n))} />
      </View>
    </View>
  </Dialog>;
}
