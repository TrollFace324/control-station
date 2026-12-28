import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { Eraser, MoveHorizontal, MoveVertical } from 'lucide-react-native';
import { axle, dimensionsRange, fitsPreset, outlines, rowAt, templates, type Chassis, type Outline, type Template } from '../chassis';
import { Action, c, Input, ui } from '../ui';
import { outlinePath } from './RobotUnderside';

const names: Record<Outline, string> = { cut: 'Скосы', box: 'Прямой', oval: 'Овал' };
const counts = [2, 3, 4, 6] as const;
function PresetIcon({ count, color }: { count: Template; color: string }) {
  return <Svg width={40} height={35} viewBox="0 0 42 36" aria-hidden>
    <Path d={outlinePath('cut', 6, 3, 30, 30)} stroke={color} fill={color} fillOpacity={.06} strokeWidth={1.4} />
    {templates[count].map(p => {
      const col = axle(p);
      const vertical = col !== 'side';
      return <Rect key={p} x={col === 'left' ? 2 : col === 'right' ? 33 : 15}
        y={18 + rowAt(p) * 11 - (vertical ? 4.5 : 3)} rx={2} width={vertical ? 7 : 12} height={vertical ? 9 : 6}
        fill={color} stroke="#14181F" strokeWidth={1} />;
    })}
  </Svg>;
}
export type Dimension = 'width' | 'length';
export function parseDimension(value: string) {
  const clean = value.trim().replace(',', '.');
  const n = Number(clean);
  if (/^\d+(?:\.\d*)?$/.test(clean) && n >= dimensionsRange.min && n <= dimensionsRange.max) return n;
}
export function ChassisOptions({ body, fields, changeShape, changeSize, endSize, preset }: {
  body: Chassis; fields: Record<Dimension, string>; changeShape: (s: Outline) => void; preset: (n: Template) => void;
  changeSize: (name: Dimension, raw: string) => void; endSize: () => void;
}) {
  return <View style={{ gap: 12 }}>
    <View style={styles.group}>
      <Text style={styles.section}>Корпус</Text>
      <View style={ui.row}>
        {outlines.map(shape => {
          const active = body.shape === shape;
          const color = active ? c.accent : c.muted;
          return <Action key={shape} selected={active} label={names[shape]} onPress={() => changeShape(shape)}
            style={[styles.tile, ui.grow, active && styles.active]}>
            <Svg width={36} height={26} viewBox="0 0 36 26" aria-hidden>
              <Path d={outlinePath(shape, 2, 2, 32, 22)} fill={color} fillOpacity={.11} stroke={color} strokeWidth={1.8} />
            </Svg>
            <Text style={[ui.micro, { color }]}>{names[shape]}</Text>
          </Action>;
        })}
      </View>
      <View style={[ui.row, { gap: 10 }]}>
        {(['width', 'length'] as const).map(key => <View key={key} style={ui.grow}>
          <Input label={key === 'width' ? 'Ширина, мм' : 'Длина, мм'} value={fields[key]} maxLength={10} selectTextOnFocus
            keyboardType="decimal-pad" onChangeText={text => changeSize(key, text)} onBlur={endSize}
            style={[styles.input, !parseDimension(fields[key]) && { borderColor: c.red }]} />
        </View>)}
      </View>
      <Text style={styles.note}>Размеры меняют пропорции схемы. Колею и смещение задайте на вкладке «Энкодеры».</Text>
    </View>
    <View style={styles.group}>
      <View style={ui.split}>
        <Text style={styles.section}>Ячейки</Text>
        <Action label="Убрать все ячейки" disabled={!body.cells.length} onPress={() => preset(0)}
          style={[ui.row, { minHeight: 40, gap: 6, paddingHorizontal: 6 }]} hitSlop={4}>
          <Eraser size={15} color={c.muted} />
          <Text style={ui.micro}>Очистить</Text>
        </Action>
      </View>
      <View style={[ui.row, { gap: 6 }]}>
        {counts.map(n => {
          const active = fitsPreset(body, n);
          const color = active ? c.accent : c.muted;
          return <Action key={n} label={'Шаблон на ' + n + (n === 6 ? ' ячеек' : ' ячейки')} selected={active}
            tooltip={'Шаблон на ' + n + (n === 6 ? ' ячеек' : ' ячейки')}
            onPress={() => preset(n)} style={[styles.tile, ui.grow, active && styles.active]}>
            <PresetIcon count={n} color={color} />
            <Text style={[ui.label, { color }]}>{n}</Text>
          </Action>;
        })}
      </View>
      <View style={{ gap: 5 }}>
        <View style={ui.row}><MoveVertical size={16} color={c.muted} />
          <Text style={[styles.note, ui.grow]}>До трёх ячеек на каждом борту.</Text></View>
        <View style={ui.row}><MoveHorizontal size={16} color={c.muted} />
          <Text style={[styles.note, ui.grow]}>{body.cells.some(p => axle(p) === 'side')
            ? 'По центру одна поперечная. Нажмите стрелку, чтобы сдвинуть её.'
            : 'Для поперечного колеса нажмите «+» по центру.'}</Text></View>
      </View>
    </View>
  </View>;
}
const styles = StyleSheet.create({
  section: { ...ui.title, fontSize: 16 },
  group: { backgroundColor: '#14181E', borderWidth: 1, borderColor: c.border, borderRadius: 13,
    paddingHorizontal: 14, paddingVertical: 11, gap: 10 },
  tile: { backgroundColor: '#20252E', borderColor: c.border, borderWidth: 1, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center', paddingVertical: 8, gap: 4 },
  active: { backgroundColor: '#38291F', borderColor: '#DD8147' },
  note: { ...ui.small, fontSize: 12, lineHeight: 17 },
  input: { fontVariant: ['tabular-nums'] },
});
