import { memo, useId, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type GestureResponderEvent, type ViewProps } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Pattern, Polygon, Polyline, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { activeStart, alliances, cellAlliance, type Field } from '../model';
import { cellAt, cells, center, hitCell, inside, isTracking, plan, project, startPose, type Track } from '../odometry';
import { Action, c, fonts } from '../ui';

const balls: Record<string, number> = { A3: 3, D2: 2, C5: 3, F4: 1 };
const locate = (cell: string) => {
  const { x, y } = center(cell);
  return project(x, y);
};
const red = '#FF596B', blue = '#4799FF';
const FieldBase = memo(function FieldBase({ id, axes = true, axisSize = 22 }: { id: string; axes?: boolean; axisSize?: number }) {
  return <>
    <Defs>
      <LinearGradient id={id + 'floor'} x1="0%" y1="0%" x2="95%" y2="100%">
        <Stop offset="0" stopColor="#35404F" /><Stop offset="1" stopColor="#222B37" />
      </LinearGradient>
    </Defs>
    <Rect x={29} y={29} rx={8} width={554} height={554} stroke="#727F91" strokeWidth={2} fill="#11161E" />
    <Rect x={36} y={36} width={540} height={540} fill={'url(#' + id + 'floor)'} stroke="#A0ADBD" strokeWidth={3} />
    {cells.map((cell, i) => {
      const { x, y } = locate(cell);
      const zone = cellAlliance(cell);
      const color = zone === 'red' ? red : zone === 'blue' ? blue : undefined;
      const n = balls[cell] ?? 0;
      return <G key={cell}>
        <Rect x={x - 45} y={y - 45} width={90} height={90} fill={(i + Math.floor(i / 6)) % 2 ? '#0F1722' : '#98ABC6'}
          fillOpacity={0.075} stroke="#626F81" strokeWidth={1.6} />
        {color && <>
          <Rect x={x - 41} y={y - 41} width={82} height={82} rx={3} fill={color} fillOpacity={0.24}
            stroke={color} strokeWidth={4.5} />
          <Rect x={x - 35.5} y={y - 35.5} width={71} height={71} rx={2} stroke={color} strokeOpacity={0.32} strokeWidth={1.5} fill="none" />
          {Array.from({ length: n }, (_, j) => <Circle key={j} cx={x + (j - (n - 1) / 2) * 17}
            cy={y + (n === 3 ? (j === 1 ? 7 : -6) : 0)} r={5.8} fill={color} stroke={color === red ? '#FFABB3' : '#A6DAFF'} strokeWidth={1.4} />)}
        </>}
      </G>;
    })}
    {axes && Array.from({ length: 6 }, (_, i) => {
      const axis = plan.margin + plan.step * (i + 0.5);
      return <G key={i}>
        <SvgText x={axis} y={23} fill="#CDD5E1" textAnchor="middle" fontSize={axisSize} fontFamily={fonts.bold}>{'ABCDEF'[i]}</SvgText>
        <SvgText x={14} y={axis + axisSize * .36} fill="#CDD5E1" textAnchor="middle" fontSize={axisSize} fontFamily={fonts.bold}>{i + 1}</SvgText>
      </G>;
    })}
    {Array.from({ length: 7 }, (_, i) => {
      const v = plan.margin + plan.step * i;
      return <G key={i}>
        {[32, 580].map(edge => <G key={edge}>
          <Rect x={v - 5} y={edge - 3} width={10} height={6} rx={1} fill="#9AA8BE" />
          <Rect x={edge - 3} y={v - 5} width={6} height={10} rx={1} fill="#9AA8BE" />
        </G>)}
      </G>;
    })}
  </>;
});

const Tower = memo(function Tower({ subdued }: { subdued: boolean }) {
  // Orthographic footprint of the centre structure and the two opposing ramps.
  return <G opacity={subdued ? 0.36 : 1}>
    <Rect x={204} y={262} width={204} height={96} rx={5} fill="#070C13" fillOpacity={0.5} />
    {([red, blue] as const).map((color, i) => {
      const x = i ? 350 : 207;
      return <G key={color}>
        <Rect x={x} y={263} width={55} height={86} fill={i ? '#174E85' : '#77313B'} stroke={color} strokeWidth={3.5} />
        {Array.from({ length: 5 }, (_, k) => <Line key={k} x1={x + 9 * (k + 1)} x2={x + 9 * (k + 1)} y1={264} y2={348}
          stroke={color} strokeWidth={1.5} opacity={0.78} />)}
        {Array.from({ length: 8 }, (_, k) => <Line key={k} x1={x} x2={x + 55} y1={272.5 + 9.5 * k} y2={272.5 + 9.5 * k}
          stroke={color} strokeWidth={1.5} opacity={0.78} />)}
      </G>;
    })}
    <Rect x={261} y={261} width={90} height={90} fill="#131A23" stroke="#0B1017" strokeWidth={10} />
    <Rect x={261} y={261} width={90} height={90} fill="none" stroke="#ABB8CD" strokeWidth={4} />
    <Path d="M261 261L351 351M261 351L351 261" stroke="#536070" strokeWidth={3} />
    <Path d="M306 261V351M261 306H351" stroke="#BCC5D2" strokeWidth={4} />
    {[261,306,351].map(x => [261,306,351].map(y =>
      <Circle key={x + '-' + y} cx={x} cy={y} r={4.5} fill="#FCBC51" stroke="#111821" strokeWidth={1.8} />))}
    {[275, 288, 320, 333].map((x, i) => <G key={x}>
      {[267, 340].map(y => <Rect key={y} x={x - 4.5} y={y} width={9} height={5} rx={1} fill={i % 2 ? '#D4DCE9' : '#FFCA4C'} />)}
    </G>)}
    {[blue,red].map((color, i) => <G key={color}>
      <Path d={'M' + (340 + 70 * i) + ' 430v20m-10 -10h20'} stroke="#CBD6E5" strokeWidth={3} />
      <Circle cx={340 + 70 * i} cy={440} r={6} stroke="#141A22" strokeWidth={2} fill={color} />
    </G>)}
  </G>;
});

function SelectedCell({ point, alliance, heading }: { point: { x: number; y: number }; alliance: Field['alliance']; heading?: number }) {
  const color = alliance === 'blue' ? blue : red;
  return <G>
    <Rect x={point.x - 41.5} y={point.y - 41.5} width={83} height={83} rx={4}
      fill={c.accent} stroke={color} strokeWidth={7} />
    <Rect x={point.x - 37} y={point.y - 37} width={74} height={74} rx={1}
      fill="none" stroke="#1A202B" strokeWidth={2} />
    {heading !== undefined && <Polygon points="0,-23 17,17 0,9 -17,17" fill={c.onAccent} stroke={c.onAccent}
      strokeWidth={3} strokeLinejoin="round" transform={'translate(' + point.x + ' ' + point.y + ') rotate(' + heading + ')'} />}
  </G>;
}

function StartFlag({ field }: { field: Field }) {
  const { x, y } = locate(activeStart(field).cell);
  return <G transform={'translate(' + x + ' ' + y + ')'}>
    <Circle r={29} fill="#111A26" stroke={field.alliance === 'blue' ? blue : red} strokeWidth={4} />
    <Path d="M-10 15V-15" stroke={c.text} strokeWidth={4} strokeLinecap="round" />
    <Path d="M-10-14C-2-20 5-9 14-14V3C5 8-2-3-10 3Z" fill={c.text} />
  </G>;
}

// Both editors put the same eight buttons over the playable square. The
// settings view crops the coordinate axes while the dashboard keeps them.
const startCells = cells.flatMap(cell => {
  const alliance = cellAlliance(cell);
  return alliance ? [{ cell, alliance, ...center(cell) }] : [];
});
function StartTargets({ selected, onCell, margin }: { selected: string; onCell: (key: string) => void; margin: number }) {
  const side = plan.side - 2 * (plan.margin - margin);
  const pct = (v: number): `${number}%` => `${100 * v / side}%`;
  const step = pct(plan.step);
  return <View style={StyleSheet.absoluteFill} testID="start-targets">
    {startCells.map(({ cell, alliance, x, y }) =>
      <Action key={cell} label={'Ячейка ' + cell} hint={alliances[alliance] + ' союз'} selected={cell === selected}
        style={{ position: 'absolute', left: pct(margin + (x - 0.5) * plan.step), top: pct(margin + (y - 0.5) * plan.step),
          width: step, height: step }} onPress={() => onCell(cell)} />)}
  </View>;
}

const rim = 10;
const extent = plan.side - 2 * (plan.margin - rim);
export function StartMap({ field, onCell }: { field: Field; onCell?: (key: string) => void }) {
  const id = 'start' + useId().replace(/[^a-z0-9]/gi, '');
  const selected = activeStart(field).cell;
  return <View testID="start-map" style={{ width: '100%', aspectRatio: 1 }}>
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden aria-hidden>
      <Svg width="100%" height="100%" viewBox={[plan.margin - rim, plan.margin - rim, extent, extent].join(' ')}>
        <FieldBase id={id} axes={false} />
        {field.showTower && <Tower subdued={false} />}
        <SelectedCell alliance={field.alliance} point={locate(selected)} heading={activeStart(field).heading} />
      </Svg>
    </View>
    {onCell && <StartTargets selected={selected} onCell={onCell} margin={rim} />}
  </View>;
}

interface Props {
  field: Field; track?: Track; editing?: boolean; selected?: string | null; onCell?: (cell: string) => void;
}
export const Arena = memo(function Arena({ field, track, selected, editing, onCell }: Props) {
  const id = 'arena' + useId().replace(/[^a-z0-9]/gi, '');
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const od = field.odometry;
  const tracking = isTracking(od);
  const pose = (editing || !track) ? startPose(field) : track.pose;
  const point = inside(pose, od.tile);
  const pos = project(point.x, point.y);
  const angle = pose.angle * 180 / Math.PI;
  const isOff = !cellAt(pose.x, pose.y, od.tile);
  const color = isOff ? c.accent : field.alliance === 'blue' ? '#287DF7' : '#F74559';
  const activeCell = editing ? activeStart(field).cell : selected;
  const focus = activeCell ? locate(activeCell) : null;
  const pick = (event: GestureResponderEvent) => {
    let { locationX: x, locationY: y } = event.nativeEvent;
    let { width, height } = dimensions;
    if (Platform.OS === 'web') {
      const rect = (event.currentTarget as unknown as HTMLElement).getBoundingClientRect();
      const pointer = event.nativeEvent as unknown as MouseEvent;
      x = pointer.clientX - rect.left;
      y = pointer.clientY - rect.top;
      width = rect.width;
      height = rect.height;
    }
    const cell = hitCell({ x, y }, width, height);
    if (cell) onCell?.(cell);
  };
  const path = !editing && tracking && od.trail && track?.path.length ? track.path.map(q => {
    const t = inside(q, od.tile);
    return project(t.x, t.y);
  }) : [];
  const underTower = (a: { x: number; y: number }) => Math.abs(a.x - 306) < 121 && Math.abs(a.y - 306) < 65;
  const canPick = !!onCell && field.interactive;
  const side = Math.min(dimensions.width, dimensions.height);
  const axisSize = Math.max(19, Math.min(28, Math.round(6800 / Math.max(1, side))));
  const arrows: ViewProps['onKeyDown'] = e => {
    if (!canPick) return;
    const key = e.nativeEvent.key;
    const dx = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
    const dy = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    const { x, y } = center(selected || activeStart(field).cell);
    const next = cellAt(x + dx, y + dy);
    if (next) onCell(next);
  };
  // Modal handles Escape on keyup. Clear a pending selection first and
  // let the next Escape close the enlarged map.
  const clearSelection: ViewProps['onKeyUp'] = e => {
    if (e.nativeEvent.key !== 'Escape' || !selected || !canPick) return;
    e.stopPropagation();
    onCell(selected);
  };
  return <View testID="arena" style={[StyleSheet.absoluteFill, { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }]}
    onLayout={({ nativeEvent: { layout } }) => setDimensions({ width: layout.width, height: layout.height })}>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg height="100%" width="100%">
        <Defs><Pattern id={id + 'grid'} width={19} height={19} patternUnits="userSpaceOnUse">
          <Circle cx={2} cy={2} r={0.82} fill="#505B6D" opacity={0.48} />
        </Pattern></Defs>
        <Rect width="100%" height="100%" fill={'url(#' + id + 'grid)'} />
      </Svg>
    </View>
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden aria-hidden>
      <Svg width="100%" height="100%" viewBox={'0 0 ' + plan.side + ' ' + plan.side} preserveAspectRatio="xMidYMid meet">
        <FieldBase id={id} axisSize={axisSize} />
        {field.showTower && <Tower subdued={!!((focus && underTower(focus)) || (tracking && underTower(pos)))} />}
        {focus && activeCell && <SelectedCell alliance={cellAlliance(activeCell) ?? field.alliance} point={focus}
          heading={editing ? activeStart(field).heading : undefined} />}
        {!editing && !tracking && <StartFlag field={field} />}
        {path.length > 1 && <Polyline points={[...path, pos].map(t => t.x + ',' + t.y).join(' ')}
          stroke={field.alliance === 'red' ? '#FF8B90' : '#83CBFF'} strokeWidth={5} fill="none" strokeDasharray="9 7" strokeLinecap="round" />}
        {!editing && tracking && <G>
          <Circle cx={pos.x} cy={pos.y} r={41} fill={color} fillOpacity={0.28} />
          <Circle cx={pos.x} cy={pos.y} r={30} stroke="#101726" strokeWidth={8} fill={color} />
          <Circle cx={pos.x} cy={pos.y} r={30} stroke="#F0F6FF" strokeWidth={3.5} fill={color} />
          <Polygon points="0,-20 15,14 0,7 -15,14" fill="white" stroke="white" strokeWidth={2.5} strokeLinejoin="round"
            transform={'translate(' + pos.x + ' ' + pos.y + ') rotate(' + angle + ')'} />
        </G>}
      </Svg>
    </View>
    {editing && onCell ? <View style={{ width: side, height: side }}>
      <StartTargets selected={activeStart(field).cell} onCell={onCell} margin={plan.margin} />
    </View> : <Pressable
      accessibilityLabel={canPick ? 'Интерактивная карта, 6 на 6' : 'Карта поля'} accessibilityRole={canPick ? 'button' : 'image'}
      accessibilityHint={canPick ? 'Коснитесь клетки или выберите её стрелками клавиатуры.' : undefined}
      {...(Platform.OS === 'web' && canPick ? { onKeyDown: arrows, onKeyUp: clearSelection, tabIndex: 0 as const } : {})}
      style={[StyleSheet.absoluteFill, Platform.OS === 'web' && canPick && { cursor: 'pointer' }]}
      onPress={canPick ? pick : undefined} />}
  </View>;
});
