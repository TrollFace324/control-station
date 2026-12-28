import { useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { AlertCircle, Check, GripVertical, Plus, LayoutGrid, Plug } from 'lucide-react-native';
import type { EncoderDevice } from '../devices';
import { wheelIssue, type Odometry, type WheelSlot } from '../model';
import { axle, installed, slotsOf } from '../chassis';
import { Action, c, NumberInput, Toggle, portTag, ui } from '../ui';
import { installWheel, removeWheel, wheelLayout, wheelNames, wheelTarget, type WheelSource } from '../wheels';
import { RobotUnderside, Tyre } from './RobotUnderside';
import { useDragGuard, WheelHandle, type WheelGesture } from './WheelHandle';
import { WheelInspector } from './WheelInspector';

type Drag = { from: WheelSource; x: number; y: number; target?: WheelSlot };

function WheelAssembly({ od, onChange, setDragging, encoders }: {
  encoders: EncoderDevice[];
  od: Odometry; onChange: (od: Odometry) => void; setDragging: (value: boolean) => void;
}) {
  const wheelSlots = slotsOf(od.chassis);
  const left = installed(od, 'left').length, right = installed(od, 'right').length;
  const { height } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [selected, select] = useState<WheelSlot | undefined>(() => wheelSlots.find(slot => od[slot]));
  const [choose, setChoose] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const held = useDragGuard<WheelSource>(setDragging, () => { setDrag(null); setChoose(false); });
  // On a short landscape tablet, give the inspector a little more width.
  // Both the drawing and its touch targets use this same compact layout.
  const short = height < 815 && width >= 620;
  const layout = wheelLayout(short ? Math.min(width, 658) : width, od.chassis);
  if (short) layout.tray = { ...layout.tray, width: width - layout.tray.left, height: 56 };
  const { plate, tray, slots, scale, wide } = layout;
  const full = wheelSlots.every(slot => !!od[slot]);
  const invalidSlot = wheelSlots.find(slot => !!wheelIssue(od, slot));
  const free = encoders.some(d => !wheelSlots.some(slot => od[slot]?.deviceId === d.id));
  const absent = !wheelSlots.some(s => axle(s) === 'left') || !wheelSlots.some(s => axle(s) === 'right');
  const help = absent ? 'Добавьте ячейки с обоих бортов'
    : !left && !right ? 'Перетащите на схему или нажмите «+»'
    : !left ? 'Для расчёта нужно левое колесо' : !right ? 'Для расчёта нужно правое колесо'
    : wheelSlots.includes('side') && !od.side ? 'Поперечное измеряет сдвиг вбок' : 'Выберите свободную ячейку';

  const put = (source: WheelSource, slot: WheelSlot) => {
    const next = installWheel(od, source, slot, encoders);
    if (next !== od) onChange(next);
    select(slot);
    setChoose(false);
  };
  const gesture: WheelGesture = (source, phase, x, y) => {
    if (phase === 'start') {
      held.current = source;
      setDragging(true);
      return;
    }
    if (phase !== 'tap' && held.current !== source) return;
    let target = wheelTarget(layout, x, y);
    if (target === source || (source === 'new' && target && od[target])) target = undefined;
    if (phase === 'move') {
      setDrag({ from: source, x, y, target });
      return;
    }
    held.current = null;
    setDrag(null);
    setDragging(false);
    if (phase === 'tap') {
      if (source === 'new') setChoose(v => !v);
      else { select(source); setChoose(false); }
    } else {
      setChoose(false);
      if (phase === 'release' && target) put(source, target);
    }
  };

  return <View style={{ width: '100%', minHeight: 1 }} testID="wheel-assembly"
    onLayout={e => setWidth(e.nativeEvent.layout.width)}>
    {width > 0 && <>
      <View style={[styles.absolute, plate]} testID="robot-underside">
        <RobotUnderside scale={scale} body={od.chassis} />
      </View>
      {wheelSlots.map(slot => {
        const w = od[slot];
        const area = slots[slot]!;
        const hover = drag?.target === slot;
        const active = selected === slot && !drag && !choose;
        const horizontal = slot === 'side';
        if (!w) return <Action key={slot} testID={'wheel-' + slot} label={'Установить ' + wheelNames[slot].toLowerCase()}
          tooltip={'Установить ' + wheelNames[slot].toLowerCase()} hitSlop={3} disabled={!free}
          onPress={() => put('new', slot)} style={[styles.absolute, area, ui.center, styles.empty,
            (choose || !!drag) && styles.ready, hover && styles.over]}>
          <Plus size={Math.max(20, 26 * scale)} strokeWidth={2} color={hover ? c.onAccent : choose || drag ? c.accent : '#C3CBD7'} />
        </Action>;
        const invalid = !!wheelIssue(od, slot);
        return <WheelHandle source={slot} key={slot} box={area} label={'Настроить ' + wheelNames[slot].toLowerCase()} hint={'Порт ' + w.channel}
          selected={active} dragging={drag?.from === slot} onGesture={gesture}>
          <View style={[ui.center, styles.mounted, active && styles.active, invalid && { borderColor: c.red },
            hover && styles.ready, drag?.from === slot && { opacity: 0.4 }]}>
            <Tyre length={Math.min((horizontal ? area.width : area.height) * .83, (horizontal ? area.height : area.width) * 1.5)} sideways={horizontal} />
            <View style={[styles.port, area.width < 60 && { paddingHorizontal: 3 },
              active && { backgroundColor: c.accent, borderColor: '#171111' }, invalid && { backgroundColor: c.redBg }]}>
              <Text numberOfLines={1} ellipsizeMode="middle" style={[ui.micro, { color: c.text }, active && !invalid && { color: c.onAccent }]}>
                {portTag(w.channel, area.width - (area.width < 60 ? 16 : 24))}
              </Text>
            </View>
          </View>
        </WheelHandle>;
      })}
      {wheelSlots.length === 0 ? <View style={[styles.absolute, tray, styles.source]}>
        <LayoutGrid color={c.accent} size={19} />
        <View style={ui.grow}>
          <Text style={ui.label}>На схеме нет ячеек</Text>
          <Text style={ui.small}>Нажмите «Изменить схему»</Text>
        </View>
      </View> : invalidSlot && full ? <Action label="Исправить настройки колеса" style={[styles.absolute, tray, styles.source, styles.invalid]}
        onPress={() => { select(invalidSlot); setChoose(false); }}>
        <AlertCircle color={c.red} size={19} />
        <Text style={[ui.label, ui.grow]}>{wheelNames[invalidSlot]} · проверьте параметры</Text>
      </Action> : full ? <View style={[styles.absolute, tray, styles.source, !absent && styles.done]}>
        {absent ? <LayoutGrid color={c.accent} size={19} /> : <Check size={20} color={c.green} />}
        <Text style={[ui.label, { flexShrink: 1 }]}>{absent ? 'Нужны ячейки с обоих бортов' : 'Все колёса установлены'}</Text>
      </View> : !free ? <View style={[styles.absolute, tray, styles.source]}>
        <Plug color={c.accent} size={19} />
        <Text style={[ui.small, ui.grow]}>Добавьте свободный энкодер на вкладке «Подключение».</Text>
      </View> : <WheelHandle source="new" box={tray} label="Модуль колеса" onGesture={gesture} selected={choose}
        dragging={drag?.from === 'new'}>
        <View style={[styles.source, (choose || drag?.from === 'new') && styles.active]}>
          <GripVertical size={19} color={c.accent} />
          <Tyre length={41} />
          <View style={[ui.grow, { gap: 2 }]}>
            <Text style={ui.label}>{drag?.from === 'new' && drag.target ? wheelNames[drag.target] : 'Модуль колеса'}</Text>
            <Text style={[ui.small, { fontSize: 12, lineHeight: 16 }]}>{drag?.from === 'new' && drag.target
              ? 'Отпустите, чтобы установить' : choose || drag?.from === 'new'
              ? 'Выберите свободную ячейку' : help}</Text>
          </View>
        </View>
      </WheelHandle>}
      <View style={{ marginLeft: tray.left, marginTop: wide ? tray.height + 8 : plate.top + plate.height + 10,
        minHeight: wide ? plate.height - tray.height - 8 : undefined }}>
        <WheelInspector od={od} selected={selected} encoders={encoders}
          update={w => { if (selected) onChange({ ...od, [selected]: w }); }}
          remove={() => {
            if (!selected) return;
            const next = removeWheel(od, selected);
            onChange(next);
            select(wheelSlots.find(slot => next[slot]));
            setChoose(false);
          }} />
      </View>
      {drag && <View pointerEvents="none" style={[styles.floating, ui.center,
        { transform: [{ translateX: drag.x - 29 }, { translateY: drag.y - 72 }] }]} testID="moving-wheel">
        <Tyre length={46} sideways={drag.target === 'side' || (!drag.target && drag.from === 'side')} />
      </View>}
    </>}
  </View>;
}

export function WheelEditor({ od, update, setDragging, encoders }: {
  encoders: EncoderDevice[];
  od: Odometry; update: (next: Partial<Odometry>) => void; setDragging: (value: boolean) => void;
}) {
  const wide = useWindowDimensions().width >= 610;
  return <>
    <WheelAssembly od={od} encoders={encoders} onChange={update} setDragging={setDragging} />
    <View style={wide ? [ui.row, { gap: 24 }] : { gap: 10 }}>
      <View style={wide && { flex: 1.1 }}>
        <Toggle title="Показывать положение робота" value={od.enabled} onChange={enabled => update({ enabled })} />
        <Toggle title="Показывать след" value={od.trail} onChange={trail => update({ trail })} />
      </View>
      <View style={[ui.row, { alignItems: 'flex-end', gap: 12 }, wide && ui.grow]}>
        <View style={ui.grow}>
          <NumberInput label="Колея, мм" min={1} max={20000} value={od.track} onChange={track => update({ track })} />
        </View>
        {od.side && <View style={{ flex: 1.85 }}>
          <NumberInput label="Смещение от оси вперёд, мм" min={-10000} max={10000} value={od.offset}
            onChange={offset => update({ offset })} />
        </View>}
      </View>
    </View>
  </>;
}

const styles = StyleSheet.create({
  absolute: { position: 'absolute' },
  source: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 10,
    backgroundColor: '#2A2421', borderWidth: 1, borderColor: '#805437', borderRadius: 12 },
  done: { backgroundColor: '#172823', borderColor: '#325449', justifyContent: 'center' },
  invalid: { backgroundColor: c.redBg, borderColor: '#7A4247' },
  empty: { borderWidth: 2, borderColor: '#8C9AAE', borderStyle: 'dashed', backgroundColor: '#1C232D', borderRadius: 12 },
  ready: { borderColor: c.accent, backgroundColor: '#3A291F' },
  over: { borderStyle: 'solid', borderColor: '#FFE2D2', backgroundColor: c.accent },
  mounted: { flex: 1, backgroundColor: '#0E131A', borderRadius: 12, borderWidth: 2, borderColor: '#596675' },
  active: { backgroundColor: '#35271F', borderColor: c.accent },
  port: { position: 'absolute', maxWidth: '96%', backgroundColor: '#252C36', borderColor: '#8994A2',
    borderWidth: 1, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  floating: { position: 'absolute', left: 0, top: 0, zIndex: 5, width: 58, height: 58, borderRadius: 13,
    backgroundColor: '#27211F', borderColor: c.accent, borderWidth: 2, boxShadow: '0px 7px 16px rgba(0,0,0,0.55)' },
});
