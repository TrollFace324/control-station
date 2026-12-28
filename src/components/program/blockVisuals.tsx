import { useMemo, useState, type PropsWithChildren, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { Clock3, CornerDownRight, Cpu, Fan, GitBranch, Hourglass, Repeat2, Rotate3D, Split, Square, type LucideIcon } from 'lucide-react-native';
import { format } from '../../model';
import type { Device } from '../../devices';
import type { Block, Op } from '../../program/blocks';
import { branchCount, numberText, unitFor } from '../../program/display';
import { Action, c, ui } from '../../ui';
import { blockOutline, branchIndent, joint, spineWidth, strokePad, tabDepth, type Edges } from './geometry';

export const blockColors: Record<Op, string> = {
  servo: '#087D85', dc: '#2866C1', bldc: '#6046B7', stop: '#AE4159',
  wait: '#975617', repeat: '#B2581D', parallel: '#187653', if: '#6E49B1', until: '#336C93',
};
export const blockIcons: Record<Op, LucideIcon> = {
  servo: Rotate3D, dc: Cpu, bldc: Fan, stop: Square, wait: Clock3, repeat: Repeat2, parallel: Split, if: GitBranch, until: Hourglass,
};
export const paletteTitles: Record<Op, string> = {
  servo: 'Сервопривод', dc: 'Мощность мотора', bldc: 'Обороты БЛДС', stop: 'Стоп привода',
  wait: 'Ждать', repeat: 'Повторить', parallel: 'Параллельно', if: 'Если / иначе', until: 'Ждать условия',
};

function outline(selected?: boolean) {
  return { stroke: selected ? '#FFBF92' : '#FFFFFF36', strokeWidth: selected ? 2 : 1 };
}

export function Shape({ children, color, selected, compact, inlet, outlet, depth, minHeight, dashed, stretch }: PropsWithChildren<Edges & {
  color: string; selected?: boolean; compact?: boolean; minHeight?: number; dashed?: boolean; stretch?: boolean;
}>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const path = useMemo(() => size.width && size.height ? blockOutline(size.width, size.height, { inlet, outlet, depth }) : '',
    [size, inlet, outlet, depth]);
  return <View style={{ minHeight: minHeight ?? (compact ? 43 : 50), justifyContent: 'center', flexGrow: stretch ? 1 : 0 }}
    onLayout={e => {
      const { width, height } = e.nativeEvent.layout;
      setSize(old => old.width === width && old.height === height ? old : { width, height });
    }}>
    {!!path && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { top: -strokePad, bottom: -tabDepth - strokePad, overflow: 'hidden' }]}>
      <Svg width="100%" height="100%">
        <Path d={path} fill={color} {...(dashed
          ? { stroke: selected ? c.accent : '#515867', strokeWidth: 1, strokeDasharray: [4, 3] }
          : outline(selected))} />
      </Svg>
    </View>}
    {children}
  </View>;
}

type FrameStyle = { color: string; depth: number; selected: boolean };

export function BranchBody({ color, depth, selected, children, stretch }: PropsWithChildren<FrameStyle & { stretch?: boolean }>) {
  const width = spineWidth(depth);
  return <View style={{ flexGrow: stretch ? 1 : 0, paddingLeft: branchIndent(depth), zIndex: 1 }}>
    {/* Stop the outline at the neighbouring tab and stroke. Paint the solid
        centre last so fractional SVG edges cannot tint a row of pixels. */}
    <View pointerEvents="none" style={{ position: 'absolute', top: tabDepth + strokePad, bottom: strokePad,
      left: 0, width: width + 2 * strokePad, overflow: 'hidden' }}>
      <Svg width="100%" height="100%">
        <Rect x={strokePad} width={width} y="-5%" height="110%" fill={color} {...outline(selected)} />
      </Svg>
    </View>
    <View pointerEvents="none" style={{ position: 'absolute', top: -strokePad, bottom: -strokePad, left: 2 * strokePad,
      width: width - 2 * strokePad }}>
      <Svg width="100%" height="100%">
        <Rect width="100%" height="100%" fill={color} {...(Platform.OS === 'web' && { shapeRendering: 'crispEdges' })} />
      </Svg>
    </View>
    {children}
  </View>;
}

// A container starts on its parent's track, connects to the indented children
// and finally returns to its parent's track.
export function BranchFrame({ color, depth, selected, header, children, alternate, pickElse }: PropsWithChildren<FrameStyle & {
  header: ReactNode; alternate?: ReactNode; pickElse?: () => void;
}>) {
  const indent = branchIndent(depth);
  const frame = { color, depth, selected };
  const caption = <View style={[ui.row, { paddingHorizontal: 14, paddingTop: 5, minHeight: 38 }]}>
    <CornerDownRight color="white" size={15} /><Text style={[ui.label, { color: '#FFF' }]}>Иначе</Text>
  </View>;
  return <>
    <Shape {...frame} outlet={indent}>{header}</Shape>
    <BranchBody {...frame}>{children}</BranchBody>
    {alternate != null && <>
      <Shape {...frame} inlet={indent} outlet={indent} minHeight={38}>
        {pickElse ? <Action label="Выбрать ветку «Иначе»" onPress={pickElse}>{caption}</Action> : caption}
      </Shape>
      <BranchBody {...frame}>{alternate}</BranchBody>
    </>}
    <Shape {...frame} inlet={indent} minHeight={16} />
  </>;
}

export function JoinMarker({ hover }: { hover: boolean }) {
  // Overlay the actual contour without changing the height or the drop target.
  return <View pointerEvents="none" style={{ position: 'absolute', top: -4, left: 0, right: 0, height: tabDepth + 10 }}>
    <Svg width="100%" height="100%">
      <Path d={'M1 5 ' + joint(5) + ' H1000'} stroke={c.accent} strokeWidth={hover ? 4 : 2} fill="none" />
    </Svg>
    <View style={{ position: 'absolute', left: -5, top: 0, width: 10, height: 10, borderRadius: 5, backgroundColor: c.accent }} />
  </View>;
}

function Piece({ value }: { value: string }) {
  return <View style={{ maxWidth: '100%', backgroundColor: '#F3F7FC', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 9 }}>
    <Text numberOfLines={1} style={[ui.micro, { color: '#202431', fontSize: 13 }]}>{value}</Text>
  </View>;
}
const Word = ({ value }: { value: string }) => <Text style={[ui.label, { maxWidth: '100%', fontSize: 13, color: '#FFF' }]}>{value}</Text>;

function Duration({ word, value }: { word: string; value: number }) {
  return <View style={[ui.row, ui.wrap, { gap: 5, maxWidth: '100%' }]}>
    <Word value={word} /><Piece value={numberText(value) + ' с'} />
  </View>;
}

export function CommandText({ b, d }: { b: Block; d?: Device }) {
  const port = <Piece value={d?.port ?? 'Выбрать'} />;
  switch (b.op) {
    case 'servo': return <>{port}<Word value="на" /><Piece value={format(b.angle) + '°'} /><Word value="со скоростью" />
      <Piece value={format(b.speed) + ' °/с'} />{!b.wait && <Word value="без ожидания" />}</>;
    case 'dc': case 'bldc': return <>{port}<Word value={b.op === 'dc' ? 'мощность' : 'обороты'} />
      <Piece value={format(b.value) + (b.op === 'dc' ? ' %' : ' об/мин')} />
      {b.ramp > 0 && <Duration word="за" value={b.ramp} />}
      {b.seconds > 0 && <Duration word="на" value={b.seconds} />}</>;
    case 'stop': return <><Word value="Остановить" />{port}</>;
    case 'wait': return <><Word value="Ждать" /><Piece value={numberText(b.seconds) + ' с'} /></>;
    case 'repeat': return <><Word value="Повторить" /><Piece value={'× ' + format(b.count)} /></>;
    case 'parallel': return <><Word value="Параллельно" /><Piece value={branchCount(b.branches.length)} /></>;
    case 'if': case 'until': return <><Word value={b.op === 'if' ? 'Если' : 'Ждать, пока'} />{port}
      <Word value={b.operator} /><Piece value={(numberText(b.value) + ' ' + unitFor(d)).trim()} />
      {b.op === 'if' ? <Word value="то" /> : <Word value={'до ' + numberText(b.timeout) + ' с'} />}</>;
  }
}
