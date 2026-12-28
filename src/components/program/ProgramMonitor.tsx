import { Text, View } from 'react-native';
import { CheckCircle2, CircleAlert, CircleStop, Clock3, LockKeyhole, Pause, Timer } from 'lucide-react-native';
import { format } from '../../model';
import type { Progress } from '../../program/runtime';
import { c, ui } from '../../ui';

export function ProgramMonitor({ id, title, run, ports, warning, busy, full, stacked }: {
  id: string; title: string; run?: Progress; ports: string; warning?: string; busy?: string; full?: boolean; stacked?: boolean;
}) {
  const paused = run?.status === 'paused';
  const running = run?.status === 'running';
  const done = run?.status === 'done';
  const stopped = run?.status === 'stopped';
  const problem = warning || (!busy && run?.error);
  const status = warning ? 'Недоступно' : busy ? 'Привод занят' : problem ? 'Прервано' :
    paused ? 'Пауза' : running ? 'Выполняется' : done ? 'Завершено' : stopped ? 'Остановлено' : 'Готово';
  const color = problem ? c.red : busy || paused ? c.accent : running || done ? c.green : c.muted;
  const Icon = problem ? CircleAlert : busy ? LockKeyhole : paused ? Pause : running ? Timer :
    done ? CheckCircle2 : stopped ? CircleStop : Clock3;
  const line = warning || busy || run?.error || ports || '–';
  // In a narrow row keep the remedy or affected port visible. The expanded
  // panel and accessibility label retain the complete diagnostic.
  const detail = full ? line : warning ? warning.replace(/^«[^»]+» · /, '')
    : !busy && run?.error ? run.error.replace(/^Истекло время ожидания · /, 'Таймаут · ') : line;
  // A previous run's timer must not appear to be the progress of a busy drive.
  const current = busy || warning ? undefined : run;
  const progress = current?.overall ?? 0;
  return <View style={[!stacked && ui.grow, { gap: 3 }]}>
    <View style={[ui.row, { gap: 5 }]}>
      <Icon color={color} size={14} strokeWidth={2.2} />
      <Text testID={'program-status-' + id} numberOfLines={1} style={[ui.micro, ui.grow, { color, fontSize: 13 }]}>{status}</Text>
      <Text style={[ui.micro, { fontVariant: ['tabular-nums'] }]} numberOfLines={1}>{format(current?.elapsed ?? 0, 1)} с</Text>
    </View>
    <Text accessibilityLabel={line} style={[ui.small, { fontSize: 12, lineHeight: 16 }]} numberOfLines={full ? undefined : 1}>{detail}</Text>
    <View accessibilityRole="progressbar" accessibilityLabel={'Прогресс · ' + title}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
      style={{ height: 4, marginTop: 1, overflow: 'hidden', backgroundColor: '#343A45', borderRadius: 3 }}>
      <View style={{ height: 4, borderRadius: 3, backgroundColor: color, width: progress * 100 + '%' as '0%' }} />
    </View>
  </View>;
}
