import { useMemo, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Check, Grid2X2, LayoutDashboard, PanelLeft, SlidersHorizontal, Tablet } from 'lucide-react-native';
import { arrange, type Bounds } from '../layout';
import type { Board } from '../model';
import type { Arrangement, Orientation } from '../tiling';
import { Action, Button, c, ChoiceList, Dialog, fonts, Segments, ui, type Choice } from '../ui';
import { icons, moduleColors } from './Panel';

type Mode = 'auto' | Arrangement['mode'];
type Props = {
  board: Board;
  viewport: Bounds;
  orientation: Orientation;
  section: string;
  current?: Arrangement;
  save: (value?: Arrangement) => void;
  close: () => void;
};
const descriptions = {
  auto: 'Размеры зависят от содержимого модулей. Коснитесь модуля на схеме, чтобы увеличить его.',
  grid: 'Делит экран на равные ячейки. Неполный ряд занимает всю ширину.',
  focus: 'Выделяет больше места одному модулю. Выберите его на схеме или в списке.',
  manual: 'Сохраняет границы, которые вы настроили вручную.',
};

export function LayoutEditor({ board, viewport, section, orientation, current, save, close }: Props) {
  const [mode, setMode] = useState<Mode>(current?.mode ?? 'auto');
  const [primary, setPrimary] = useState(current?.mode === 'focus' ? current.primary : Math.max(0, board.findIndex(m => m.kind === 'field')));
  const layout = useMemo<Arrangement | undefined>(() => {
    if (mode === 'focus') return { mode, primary };
    if (mode === 'grid') return { mode };
    if (mode === 'manual') return current;
  }, [mode, primary, current]);
  const { width, height } = useWindowDimensions();
  const options: Choice<Mode>[] = [
    { value: 'auto', title: 'Авто', icon: LayoutDashboard },
    { value: 'grid', title: 'Сетка', icon: Grid2X2 },
    { value: 'focus', title: 'Акцент', icon: PanelLeft },
  ];
  if (current?.mode === 'manual') options.push({ value: 'manual', title: 'Вручную', icon: SlidersHorizontal });
  if (width < 490) options.forEach(item => { item.icon = undefined; });
  const result = useMemo(() => arrange(board, viewport.width, viewport.height, true, layout), [board, layout, viewport]);
  const zoom = Math.min((Math.min(526, width - 68)) / Math.max(1, viewport.width),
    Math.min(330, Math.max(145, height - 456)) / Math.max(1, viewport.height));
  const vertical = orientation === 'portrait';
  return <Dialog compactBody title="Раскладка" width={602} onClose={close}
    header={<View style={ui.row}>
      <Tablet size={17} color={c.muted} style={{ transform: [{ rotate: vertical ? '0deg' : '90deg' }] }} />
      <Text style={ui.small}>{vertical ? 'Книжная' : 'Альбомная'}</Text>
    </View>}
    footer={<><Button title="Отмена" tone="plain" onPress={close} />
      <Button title="Применить" icon={Check} onPress={() => save(layout)} /></>}>
    <Segments items={options} value={mode} onChange={setMode} wide small={width < 490} />
    <View style={[ui.center, ss.frame]}>
      <View testID="layout-preview" style={{ width: viewport.width * zoom, height: viewport.height * zoom }}>
        {result.boxes.map((box, i) => {
          const card = board[i]!;
          const Icon = icons[card.kind];
          const selected = mode === 'focus' && primary === i;
          const shownWidth = box.width * zoom, shownHeight = box.height * zoom;
          const showName = shownWidth >= 82 && shownHeight >= 18;
          const showIcon = !showName || shownHeight >= 58;
          const twoLines = shownHeight >= (showIcon ? 62 : 31);
          const small = shownWidth < 114;
          return <Action key={card.id} testID={'layout-preview-' + card.id} label={'Увеличить · ' + card.title} tooltip={card.title}
            selected={selected} onPress={() => { setPrimary(i); setMode('focus'); }}
            style={[ss.tile, ui.center, selected && ss.selected, {
              left: box.x * zoom, top: box.y * zoom, width: shownWidth, height: shownHeight,
            }]}>
            {showIcon && <Icon size={Math.max(4, Math.min(20, shownHeight - 4, shownWidth - 4))}
              color={selected ? c.accent : moduleColors[card.kind]} strokeWidth={1.9} />}
            {showName && <Text numberOfLines={twoLines ? 2 : 1}
              style={[ss.name, small && { fontSize: 11, lineHeight: 13 }, selected && { color: c.accent }]}>{card.title}</Text>}
          </Action>;
        })}
      </View>
    </View>
    {mode === 'focus' && <ChoiceList label="Главный модуль" value={primary} onChange={setPrimary}
      items={board.map((m, value) => ({ value, title: m.title }))} />}
    <View style={{ gap: 5 }}>
      <Text style={ui.body}>{descriptions[mode]}</Text>
      <Text style={ui.small}>Раскладка сохранится для раздела «{section}» в этой ориентации. В редакторе можно потянуть за границу или угол модуля.</Text>
    </View>
  </Dialog>;
}

const ss = StyleSheet.create({
  frame: { backgroundColor: c.ground, padding: 12, borderWidth: 1, borderColor: c.line, borderRadius: 13 },
  tile: { position: 'absolute', gap: 5, borderColor: '#495364', borderWidth: 1, backgroundColor: c.panel2, borderRadius: 8, overflow: 'hidden' },
  selected: { backgroundColor: c.tint, borderColor: c.accent },
  name: { maxWidth: '94%', fontFamily: fonts.bold, fontSize: 12, lineHeight: 14, textAlign: 'center', color: c.text },
});
