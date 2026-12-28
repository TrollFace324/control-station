import { memo, useId } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Pattern, Rect, Stop } from 'react-native-svg';
import { chassis, robotGeometry } from '../wheels';
import { axle, rowAt, type Chassis, type Outline } from '../chassis';
import { c, fonts } from '../ui';

function Bolt({ x, y }: { x: number; y: number }) {
  return <G transform={'translate(' + x + ' ' + y + ')'}>
    <Circle r={5.2} fill="#11161E" stroke="#667285" strokeWidth={0.9} />
    <Circle r={3.3} fill="#939DAB" />
    <Path d="M-1.7 0H1.7 M0 -1.7V1.7" stroke="#303743" strokeWidth={1.4} />
  </G>;
}

// A common contour is used for the shape picker and the adjustable baseplate.
export function outlinePath(style: Outline, x: number, y: number, w: number, h: number) {
  const x1 = x + w, y1 = y + h, mx = x + w / 2;
  const r = Math.min(w, h) * (style === 'box' ? .035 : .117);
  if (style === 'oval') return 'M' + mx + ' ' + y + 'A' + w / 2 + ' ' + h / 2 + ' 0 1 1 ' + mx + ' ' + y1 +
    'A' + w / 2 + ' ' + h / 2 + ' 0 1 1 ' + mx + ' ' + y + 'Z';
  return 'M' + (x + r) + ' ' + y + 'H' + (x1 - r) + 'L' + x1 + ' ' + (y + r) + 'V' + (y1 - r) +
    'L' + (x1 - r) + ' ' + y1 + 'H' + (x + r) + 'L' + x + ' ' + (y1 - r) + 'V' + (y + r) + 'Z';
}

export const RobotUnderside = memo(function RobotUnderside({ scale, body, editing = false }: {
  scale: number; body: Chassis; editing?: boolean;
}) {
  const id = 'base' + useId().replace(/[^a-z0-9]/gi, '');
  const { width, height, cx, cy, rail, step, compact, box } = robotGeometry(body, editing);
  const x = cx - width / 2, y = cy - height / 2;
  const inset = (k: number) => outlinePath(body.shape, x + k, y + k, width - k * 2, height - k * 2);
  const oval = body.shape === 'oval';
  const innerW = width * (oval ? .46 : .55);
  const innerH = height * .37;
  const arrowVisible = !editing && !body.cells.includes('sideFront') &&
    (compact || !body.cells.includes('side') || height >= 198);
  const caption = (text: string, mid: number, top: number, w: number) =>
    <View key={text} style={{ position: 'absolute', alignItems: 'center', left: (mid - w / 2) * scale, top: top * scale, width: w * scale }}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.label, { fontSize: Math.max(10, 12 * scale),
        lineHeight: Math.max(13, 16 * scale) }]}>{text}</Text>
    </View>;
  return <View style={[StyleSheet.absoluteFill, styles.plate]} pointerEvents="none" accessibilityElementsHidden aria-hidden>
    <Svg width="100%" height="100%" viewBox={'0 0 ' + chassis.width + ' ' + chassis.height}>
      <Defs>
        <Pattern id={id + 'dots'} width={14} height={14} patternUnits="userSpaceOnUse">
          <Circle cx={7} cy={7} r={0.9} fill={editing ? '#354353' : '#29313D'} />
        </Pattern>
        <LinearGradient id={id + 'metal'} x1={0} x2={0} y1={0} y2="100%">
          <Stop offset="0" stopColor="#3D4755" />
          <Stop offset="1" stopColor="#232B36" />
        </LinearGradient>
      </Defs>
      <Rect width={380} height={320} fill={'url(#' + id + 'dots)'} />
      <Path d="M13 25V14H25 M355 14H367V25 M13 295V306H25 M355 306H367V295"
        stroke="#536070" strokeWidth={1.5} fill="none" />
      <Path d="M110 22H53 M270 22H327" stroke="#394454" strokeWidth={1.2} />
      <Path d={inset(0)} fill="#06090D" stroke="#11141A" strokeWidth={8} />
      <Path d={inset(0)} fill={'url(#' + id + 'metal)'} stroke="#788595" strokeWidth={1.7} strokeLinejoin="round" />
      <Path d={inset(8)} fill="none" stroke="#171E26" strokeWidth={2} />
      <Path d={'M190 ' + (y + 10) + 'V' + (cy + height / 2 - 10) + ' M' + x + ' 156H' + (380 - x)}
        stroke="#8291A3" strokeWidth={1.3} strokeDasharray="4 5" opacity={0.65} />
      <Rect x={cx - innerW / 2} y={cy - innerH / 2} width={innerW} height={innerH} rx={14}
        fill="#1A212B" stroke="#566475" strokeWidth={1.4} />
      <G transform={'translate(190 ' + (y + (oval ? 24 : 12)) + ') scale(' + Math.min(width / 260, height / 226) + ')'}>
        <Path d="M-65 0H65V18L55 28H-55L-65 18Z" fill="#19202A" stroke="#526072" strokeWidth={1.3} />
        {Array.from({ length: 10 }, (_, n) =>
          <Rect key={n} x={-51 + 10.7 * n} y={5} width={5.5} height={16} rx={2.75}
            fill="#0B1017" stroke="#394451" strokeWidth={0.8} />)}
      </G>
      {[false, true].map(mirror => <G key={String(mirror)} transform={mirror ? 'translate(380 0) scale(-1 1)' : undefined}>
        <Bolt x={cx - width * (oval ? .245 : .36)} y={cy - height * (oval ? .33 : .4)} />
        <Bolt x={cx - width * (oval ? .245 : .36)} y={cy + height * (oval ? .33 : .4)} />
        <Bolt x={cx - innerW * .42} y={cy - innerH * .5 - 9} />
        <Bolt x={cx - innerW * .42} y={cy + innerH * .5 + 9} />
        <Path d={'M' + (cx - width * .31) + ' ' + (cy + height * .355) + 'h10'}
          stroke="#FF9958" strokeWidth={3} strokeLinecap="round" />
      </G>)}
      {arrowVisible && <G transform={'translate(190 ' + (cy + height / 2 - 27) + ')'}>
        <Path d="M-13 0L0 9L13 0 M-13 11L0 20L13 11" fill="none"
          stroke={c.accent} strokeWidth={3.6} strokeLinecap="round" strokeLinejoin="round" />
      </G>}
      {body.cells.filter(p => axle(p) !== 'side').map(p => {
        const yy = cy + step * rowAt(p);
        const shaft = rail - innerW / 2 + 5;
        return <G key={p} transform={(axle(p) === 'right' ? 'translate(380 0) scale(-1 1) ' : '') +
          'translate(' + (cx - rail) + ' ' + yy + ')'}>
          <Rect x={5} y={-21} width={shaft - 8} height={42} rx={6} fill="#19212B" stroke="#667386" strokeWidth={1.2} />
          <Rect x={8} y={-6} width={shaft - 8} height={12} rx={2} fill="#8491A0" stroke="#131923" strokeWidth={2} />
          <Path d={'M' + (shaft - 9) + ' -6V6 M' + (shaft - 15) + ' -6V6'} stroke="#3C4652" strokeWidth={1.6} />
        </G>;
      })}
      <Path d="M143 292H106 M237 292H274" stroke="#515C6A" strokeWidth={1.2} />
      <Path d="M153 289l5 4 5-4 M217 289l5 4 5-4" stroke={c.accent} fill="none" strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
    <Text style={[styles.legend, { top: 13 * scale }]}>ВИД СНИЗУ</Text>
    {!compact && body.cells.map(p => {
      const area = box(p);
      const side = axle(p);
      return caption(side === 'left' ? 'Левое' : side === 'right' ? 'Правое' : 'Поперечное',
        area.left + area.width / 2, area.top + area.height + 5, side === 'side' ? 117 : 94);
    })}
    <Text style={[styles.legend, { top: 282 * scale, color: c.accent }]}>ПЕРЁД</Text>
  </View>;
});

export const Tyre = memo(function Tyre({ length = 52, sideways = false }: { length?: number; sideways?: boolean }) {
  const thickness = length * 0.55;
  return <Svg width={sideways ? length : thickness} height={sideways ? thickness : length}
    viewBox={sideways ? '0 0 80 44' : '0 0 44 80'} aria-hidden>
    <G transform={sideways ? 'translate(80 0) rotate(90)' : undefined}>
      <Rect x={1.5} y={1.5} width={41} height={77} rx={10} fill="#10151B" stroke="#8794A5" strokeWidth={2} />
      <Rect x={6.5} y={3} width={31} height={74} rx={7} fill="#353E49" />
      {Array.from({ length: 8 }, (_, j) => <G key={j} transform={'translate(0 ' + (5 + j * 9) + ')'}>
        <Path d="M5 0L17 4V9L5 5Z M39 0L27 4V9L39 5Z" fill="#6A7685" stroke="#151D28" strokeWidth={1.3} />
        <Rect x={19} y={0} width={6} height={7} rx={1.5} fill="#526070" stroke="#18212C" strokeWidth={0.8} />
      </G>)}
      <Path d="M9 4H35 M9 76H35" stroke="#A8B4C0" strokeWidth={1.3} opacity={0.7} />
    </G>
  </Svg>;
});

const styles = StyleSheet.create({
  plate: { backgroundColor: '#0F1319', overflow: 'hidden', borderRadius: 14 },
  label: { color: '#E1E6ED', textAlign: 'center', fontFamily: fonts.bold, paddingHorizontal: 5, paddingVertical: 1,
    backgroundColor: '#151B23', borderRadius: 5, overflow: 'hidden' },
  legend: { position: 'absolute', left: 0, right: 0, fontFamily: fonts.heavy, fontSize: 11,
    lineHeight: 16, letterSpacing: 1.5, textAlign: 'center', color: '#A5AFBD' },
});
