import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Check, ChevronRight, Expand, Flag, MapPin, RotateCcw, Settings2, X } from 'lucide-react-native';
import { activeStart, alliances, cellAlliance, format, setStartCell, type Field, type Values } from '../model';
import { installed } from '../chassis';
import { sensorNames } from '../wheels';
import { cellAt, center, degrees, isTracking, startPose, type Track } from '../odometry';
import { Action, Button, c, Dot, IconButton, portTag, ui } from '../ui';
import { Arena } from './Arena';
import { Header, type PanelProps } from './Panel';

export function MapPanel({ module: field, width: cardWidth, height: cardHeight, edit, track, changeField, expand, reset, full, selected, setSelected, encoders,
  confirmStart, saving, startError, setup }: PanelProps<Field> & {
  height: number; track: Track | undefined; changeField: (field: Field) => void; expand?: () => void; reset: () => void; full?: boolean;
  selected: string | null; setSelected: (cell: string | null, fieldId?: string) => void; encoders: Values;
  confirmStart: () => void; setup?: () => void; saving: boolean; startError: boolean;
}) {
  // The expanded view can share its height with a stop button. Use the
  // space actually left for the map when deciding where to put the readouts.
  const [bounds, setBounds] = useState<{ width: number; height: number }>();
  const { width, height } = full && bounds ? bounds : { width: cardWidth, height: cardHeight };
  const od = field.odometry;
  const tracking = isTracking(od);
  const inactive = od.enabled ? 'Установите колёса' : 'Трекинг выключен';
  const pose = edit || !track ? startPose(field) : track.pose;
  const cell = cellAt(pose.x, pose.y, od.tile);
  const outside = !cell && tracking;
  const focus = selected ? center(selected, od.tile) : pose;
  const missing = !edit && tracking && !!track?.missing.length;
  const alliance = field.alliance === 'blue' ? c.blue : c.red;
  const compact = width < 410;
  const current = activeStart(field);
  const candidate = !edit && field.interactive && selected ? cellAlliance(selected) : undefined;
  const candidateColor = candidate === 'blue' ? c.blue : c.red;
  const side = width > 457 && width > height + 54 && height >= 284;
  const large = side && height > 490 && width > 755;
  const tall = !side && height >= width + 140 && height >= 520;
  const ports = tracking && !edit && (large || tall) ? installed(od) : [];
  const dense = large && (height < 630 || (candidate && height < 745) || ports.length >= 5 && height < 680);
  const sidePorts = large && ports.length > 0 && height >= (candidate ? 424 : 365) + ports.length * 26;
  const columns = Math.max(2, Math.floor((width - 24) / 83));
  const rows = Math.ceil(ports.length / columns);
  const strip = tall && ports.length > 0 && height - width >= 85 + rows * 46;
  const showGuide = tall && !tracking && !edit && (!compact || height >= width + 230);
  const tightFooter = width < 456;
  const positionLabel = selected || (!tracking && !edit ? 'Выкл.' : missing ? 'Нет ' + track!.missing.join(', ') : cell || 'Вне поля');
  const accent = selected || outside ? c.accent : c.text;
  const stats = tracking || !!selected || !!edit;
  const pick = useCallback((cell: string) => {
    if (!edit) return setSelected(cell === selected ? null : cell, field.id);
    const updated = setStartCell(field, cell);
    if (updated !== field) changeField(updated);
  }, [edit, field, selected, setSelected, changeField]);
  const resetLabel = selected ? 'Снять выбор клетки' : 'Вернуть робота на старт';
  const resetAction = selected ? () => setSelected(null) : reset;
  const coordinates = (stats || large) && (field.coordinates || !!selected || !!edit);
  const help = 'Коснитесь цветной клетки, чтобы сменить старт.';
  const settingsPath = 'Редактор → Энкодеры';
  const trackingHelp = od.enabled ? 'В редакторе карты откройте «Энкодеры» и установите по колесу слева и справа.'
    : 'Включите показ положения робота в настройках энкодеров.';
  const encoderShortcut = !stats && setup && <Action label={'Настроить энкодеры · ' + field.title}
    onPress={setup} style={[ui.row, side ? ui.inset : ss.bottom, { gap: 6, paddingHorizontal: 12, paddingVertical: side ? 10 : 4 }]}>
    {!side && <Settings2 color={c.accent} size={18} />}
    <View style={[ui.grow, { gap: 3 }]}>
      <Text style={ui.label}>{inactive}</Text>
      <Text style={[ui.micro, { color: c.accent }]}>Редактор · Энкодеры</Text>
    </View>
    <ChevronRight size={17} color={c.accent} />
  </Action>;
  const confirmButton = candidate && <Button label={saving ? 'Сохранение…' : 'Подтвердить старт'}
    title={saving ? 'Сохранение…' : width < 348 ? 'Подтвердить' : 'Подтвердить старт'}
    icon={(side ? width >= 530 : !tightFooter) ? Check : undefined}
    small={!large && !tall} style={{ paddingHorizontal: tightFooter ? 7 : 12, minHeight: 44 }} disabled={saving} onPress={confirmStart} />;
  const error = startError && <Text accessibilityRole="alert" style={[ui.micro, { color: c.red }]}>Не сохранено</Text>;
  return <View style={ui.grow} onLayout={full ? e => {
    const { width, height } = e.nativeEvent.layout;
    setBounds(prev => prev?.width === width && prev.height === height ? prev : { width, height });
  } : undefined}>
    <Header edit={edit} module={field} width={width}>
      <View style={[ui.row, { backgroundColor: field.alliance === 'blue' ? c.blueBg : c.redBg, paddingHorizontal: compact ? 8 : 10,
        height: 30, borderRadius: 8, gap: compact ? 5 : 7 }]}>
        {!compact && <Dot color={alliance} size={7} />}
        <Text style={[ui.micro, { color: alliance }]}>{alliances[field.alliance]}{compact ? '' : ' союз'}</Text>
        <View style={{ width: 1, height: 14, backgroundColor: alliance, opacity: 0.4 }} />
        <Flag size={13} color={alliance} />
        <Text style={[ui.micro, { color: alliance }]} accessibilityLabel={'Старт ' + current.cell}>{current.cell}</Text>
      </View>
      {expand && <IconButton label={full ? 'Закрыть' : 'Развернуть карту'} onPress={expand} icon={full ? X : Expand} size={full ? 21 : 18}
        style={ss.control} />}
    </Header>
    <View style={[ui.grow, { flexDirection: 'row', marginHorizontal: 8, marginBottom: side ? 12 : 4 }]}>
      <View style={ui.grow}>
        <Arena field={field} track={track} editing={!!edit} selected={selected} onCell={pick} />
      </View>
      {side && <View style={{ width: large ? Math.min(322, width * 0.31) : Math.max(181, Math.min(220, width * 0.36)),
        paddingRight: large ? 22 : 8, paddingLeft: 5, justifyContent: 'center', gap: dense ? 10 : large ? 18 : 10 }}>
        <View style={[ui.inset, { paddingVertical: large && !dense ? 18 : 10, paddingHorizontal: large ? 16 : 12, gap: large && !dense ? 14 : 9 }]}>
          <View style={[ui.row, { gap: 5 }]}>
            {!stats || edit ? <Flag size={large ? 19 : 16} color={alliance} />
              : width >= 540 && <MapPin size={large ? 19 : 16} color={selected ? c.accent : c.muted} />}
            <Text style={[ui.label, ui.grow, { fontSize: large ? 18 : 14, color: edit ? c.accent : accent }]} numberOfLines={stats ? 1 : 2}>
              {edit || !stats ? 'Старт · ' + current.cell :
                selected ? 'Ячейка ' + selected : cell && !missing ? 'Робот · ' + positionLabel : positionLabel}
            </Text>
            {!edit && stats && <IconButton icon={selected ? X : RotateCcw} label={resetLabel} onPress={resetAction} size={16} disabled={saving}
              style={[ss.control, { backgroundColor: c.control, marginRight: -5, marginVertical: -5 }]} />}
          </View>
          {(stats || large) && <View style={ui.separator} />}
          {candidate && <View style={[ui.row, { gap: 6 }]}>
            <Flag size={15} color={candidateColor} />
            <Text style={[ui.label, { color: candidateColor }]}>{alliances[candidate]} · {field.starts[candidate].heading}°</Text>
          </View>}
          {startError ? error : coordinates && <>
            <Coord label="X" value={format(focus.x)} unit="мм" spread large={large} />
            <Coord label="Y" value={format(focus.y)} unit="мм" spread large={large} />
          </>}
          {!selected && (tracking || edit || large) && <Coord label="Курс" value={degrees(pose.angle) + '°'} spread large={large} />}
          {((!stats && field.interactive) || (selected && !candidate && height >= 345)) && <Text style={ui.small}>{help}</Text>}
        </View>
        {confirmButton}
        {edit ? <Button title="Настроить старт" icon={Settings2} onPress={edit.configure} tone="light" small style={{ minHeight: 44 }} />
          : sidePorts && <View style={[ui.inset, dense && { gap: 5, paddingVertical: 8 }]}>
            <View style={ui.split}><Text style={ui.label}>Энкодеры</Text><Text style={ui.micro}>имп.</Text></View>
            {ports.map(({ slot, wheel }) => <Coord key={slot} label={portTag(wheel.channel, 90) + ' · ' + sensorNames[slot]}
              channel={wheel.channel + ' · ' + sensorNames[slot]} value={format(encoders[wheel.channel]!)} spread />)}
          </View>}
        {encoderShortcut || (!stats && <View style={[ui.inset, !large && { gap: 5, paddingHorizontal: 12, paddingVertical: 10 }]}>
          <Text style={ui.label}>{inactive}</Text>
          <Text style={ui.small}>{large ? trackingHelp : settingsPath}</Text>
        </View>)}
        {large && <Text style={ui.small}>Сторона клетки · {format(od.tile)} мм</Text>}
      </View>}
    </View>
    {!side && (edit ? <Action onPress={edit.configure} label="Настроить старт и энкодеры" style={[ui.row, ss.bottom, { justifyContent: 'center' }]}>
      <Settings2 color={c.accent} size={16} /><Text style={[ui.small, { color: c.accent }]}>{compact ? 'Настроить старт и энкодеры' : 'Выберите красную или синюю клетку для старта'}</Text>
    </Action> : candidate ? <View style={[ui.row, ss.bottom, tall && ss.tall, { gap: tightFooter ? 4 : 10, paddingHorizontal: tightFooter ? 8 : 14 }]}>
      <View style={[ui.grow, width >= 640 && ui.row, width >= 670 && { gap: 20 }]}>
        <View style={[ui.row, { gap: 6 }]}>
          <Flag color={candidateColor} size={15} />
          <Text numberOfLines={1} style={[ui.label, { color: c.accent }]}>{compact ? selected : 'Ячейка ' + selected}</Text>
          {width >= 350 && <Text numberOfLines={1} style={[ui.micro, { color: candidateColor }]}>{alliances[candidate]} · {field.starts[candidate].heading}°</Text>}
        </View>
        {error || <Text numberOfLines={1} adjustsFontSizeToFit style={[ui.micro, tall && ui.small, width < 375 && { fontSize: 11 }]}>
          X {format(focus.x)}  ·  Y {format(focus.y)}{compact ? '' : ' мм'}
        </Text>}
      </View>
      {confirmButton}
      <IconButton icon={X} size={18} label={resetLabel} onPress={resetAction} disabled={saving} style={ss.control} />
    </View> : encoderShortcut || <View style={[ui.split, ss.bottom, tall && ss.tall, { gap: compact ? 4 : 10, paddingHorizontal: compact ? 10 : 16 }]}>
      <View style={[ui.row, { gap: 6, flexShrink: 1 }]}>
        {!stats ? <Settings2 size={17} color={c.muted} /> : <MapPin size={17} color={selected || outside ? c.accent : c.muted} />}
        <View style={{ flexShrink: 1 }}>
          <Text numberOfLines={1} style={[ui.label, { color: accent }]}>
            {selected && !compact ? 'Ячейка ' + selected : !selected && !tracking ? inactive :
              !selected && !compact && cell && !missing ? 'Робот · ' + positionLabel : positionLabel}
          </Text>
          {!stats && !showGuide && width < 345 && <Text style={ui.micro}>{settingsPath}</Text>}
        </View>
      </View>
      {coordinates && <>
        <Coord label="X" value={format(focus.x)} unit={!compact ? 'мм' : undefined} />
        <Coord label="Y" value={format(focus.y)} unit={!compact ? 'мм' : undefined} />
      </>}
      {!selected && tracking && <Coord label={compact ? '' : 'Курс'} value={degrees(pose.angle) + '°'} />}
      {stats && <IconButton label={resetLabel} icon={selected ? X : RotateCcw} size={17} onPress={resetAction} style={ss.control} />}
      {!stats && !showGuide && width >= 345 && <Text style={ui.micro}>{settingsPath}</Text>}
    </View>)}
    {strip && <EncoderStrip ports={ports} rows={rows} encoders={encoders} width={width} />}
    {showGuide && <View style={[ss.strip, { gap: 4 }]}>
      <Text style={ui.small}>{trackingHelp}</Text>
      {field.interactive && <Text style={ui.small}>{help}</Text>}
    </View>}
  </View>;
}
function EncoderStrip({ ports, rows, width, encoders }: {
  ports: ReturnType<typeof installed>; rows: number; width: number; encoders: Values;
}) {
  const perRow = Math.ceil(ports.length / rows);
  const slotWidth = (width - 24) / perRow;
  return <View style={ss.strip} testID="encoder-strip">
    {Array.from({ length: rows }, (_, row) => <View key={row} style={[ui.row, { gap: 0, height: 46 }]}>
      {ports.slice(row * perRow, (row + 1) * perRow).map(({ slot, wheel }, i) => {
        const label = wheel.channel + ' · ' + sensorNames[slot];
        const channel = portTag(wheel.channel, slotWidth - 14);
        const value = format(encoders[wheel.channel]!);
        return <View key={slot} accessible accessibilityLabel={label + ', ' + value + ' имп.'}
          style={[ui.center, ui.grow, { paddingHorizontal: 3, borderLeftWidth: i ? 1 : 0, borderColor: c.line }]}>
          <Text numberOfLines={1} style={[ui.micro, { maxWidth: '100%' }]}>{label.length * 8 <= slotWidth - 10 ? label : channel}</Text>
          <Text numberOfLines={1} style={[ui.num, { fontSize: 15, maxWidth: '100%' }]}>
            {value}{value.length <= 6 && <Text style={ui.micro}> имп.</Text>}
          </Text>
        </View>;
      })}
    </View>)}
  </View>;
}
function Coord({ label, value, unit, spread, large, channel }: {
  label: string; value: string; unit?: string; spread?: boolean; large?: boolean; channel?: string;
}) {
  return <View style={[spread ? ui.split : ui.row, { gap: 6, flexShrink: 1 }]}
    accessible={channel ? true : undefined} accessibilityLabel={channel && channel + ', ' + value + ' имп.'}>
    {!!label && <Text numberOfLines={1} style={[ui.small, { flexShrink: 1 }, large && { fontSize: 15 }]}>{label}</Text>}
    <Text style={[ui.num, { fontSize: large ? 20 : 14, flexShrink: spread ? 0 : 1 }]} numberOfLines={1}>{value}{unit && <Text style={ui.small}> {unit}</Text>}</Text>
  </View>;
}
const ss = StyleSheet.create({
  bottom: { borderTopWidth: 1, borderTopColor: c.line, minHeight: 52, paddingHorizontal: 12 },
  tall: { minHeight: 64 },
  control: { width: 40, height: 40 },
  strip: { gap: 0, backgroundColor: '#13161B', paddingVertical: 8, paddingHorizontal: 12 },
});
