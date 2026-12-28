import { useEffect, useReducer } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Bluetooth, Bot, Link2, Tablet, Unlink, Wifi, X } from 'lucide-react-native';
import { demoLink, offline, type DemoLink, type DemoMethod } from '../connections/demo';
import { Button, c, Dot, Segments, ui } from '../ui';

// Owned by Station so navigating between modes keeps the same session.
// Panel edits, undo and profile export never include a live connection.
export function useDemoLink() {
  const [link, dispatch] = useReducer(demoLink, offline);
  useEffect(() => {
    if (link.phase !== 'searching' && link.phase !== 'connecting') return;
    const timer = setTimeout(() => dispatch({ type: 'advance', request: link }),
      link.phase === 'searching' ? 800 : 650);
    return () => clearTimeout(timer);
  }, [link]);
  return { link, dispatch };
}

export type DemoSession = ReturnType<typeof useDemoLink>;

export function linkStatus({ method, phase }: DemoLink) {
  switch (phase) {
    case 'connected': return { text: 'Подключено по ' + method, color: c.green };
    case 'connecting': return { text: 'Подключение…', color: c.accent };
    case 'searching': return { text: 'Поиск робота…', color: c.accent };
    case 'offline': return { text: 'Нет подключения', color: c.muted };
  }
}

function LinkDiagram({ link, compact }: { link: DemoLink; compact: boolean }) {
  const Method = link.method === 'Bluetooth' ? Bluetooth : Wifi;
  const online = link.phase === 'connected';
  const color = online ? c.green : c.accent;
  const line = <View style={[ui.grow, ui.row, { justifyContent: 'space-evenly', gap: 0 }]}>
    {[0, 1, 2].map(i => <Dot key={i} size={compact ? 3 : 5} color={link.phase === 'offline' ? c.faint : color} />)}
  </View>;
  const tile = [styles.endpoint, ui.center, compact && styles.smallEndpoint];
  const size = compact ? 28 : 40;
  return <View style={[ui.row, styles.diagram]} aria-hidden importantForAccessibility="no-hide-descendants">
    <View style={tile}><Tablet size={size} strokeWidth={1.7} color={c.text} /></View>
    {line}
    <View style={[ui.center, styles.channel, compact && styles.smallChannel, { backgroundColor: online ? '#1D332F' : c.tint }]}>
      <Method color={color} size={compact ? 20 : 26} />
    </View>
    {line}
    <View style={tile}><Bot size={size + 4} strokeWidth={1.7} color={c.text} /></View>
  </View>;
}

export function RobotLink({ width, short, session }: { width: number; short: boolean; session: DemoSession }) {
  const { link, dispatch } = session;
  const { method, phase } = link;
  const connected = phase === 'connected';
  const busy = phase === 'searching' || phase === 'connecting';
  const status = linkStatus(link);
  const compact = width < 360;
  const tiny = width < 254;
  return <View style={[ui.block, ui.grow, { overflow: 'hidden' }]} testID="robot-link">
    <ScrollView contentContainerStyle={[ui.center, { flexGrow: 1, padding: tiny ? 10 : short || compact ? 16 : 28 }]}>
      <View style={[styles.content, { gap: short ? 14 : compact ? 22 : 32 }]}>
        {!short && <LinkDiagram link={link} compact={compact} />}
        <View style={[ui.center, { gap: 8 }]}>
          <Text style={[ui.heading, { textAlign: 'center', fontSize: tiny ? 17 : compact || short ? 20 : 24 }]}>Связь с роботом</Text>
          <View style={[ui.row, ui.wrap, { justifyContent: 'center', minHeight: 24 }, compact && { flexDirection: 'column', gap: 6 }]}>
            <View style={[ui.row, { minHeight: 20 }]}>
              {busy ? <ActivityIndicator size="small" color={status.color} /> : <Dot color={status.color} size={7} />}
              <Text accessibilityLiveRegion="polite" style={[ui.label, { color: status.color, fontSize: compact ? 12 : 14 }]}>{status.text}</Text>
            </View>
            <View style={styles.demo}><Text style={ui.micro}>Имитация</Text></View>
          </View>
        </View>
        <View style={{ gap: short ? 10 : 14 }}>
          <Segments<DemoMethod> primary wide small={compact} value={method}
            onChange={value => dispatch({ type: 'choose', method: value })}
            items={[
              { value: 'Bluetooth', title: 'Bluetooth', icon: tiny ? undefined : Bluetooth },
              { value: 'Wi-Fi', title: 'Wi-Fi', icon: tiny ? undefined : Wifi },
            ]} />
          <Button title={connected ? 'Отключиться' : busy ? 'Прервать' : 'Подключиться'}
            icon={connected ? Unlink : busy ? X : Link2}
            tone={connected ? 'danger' : busy ? 'light' : 'accent'} style={{ minHeight: 48 }}
            onPress={() => dispatch({ type: phase === 'offline' ? 'connect' : 'disconnect' })} />
        </View>
      </View>
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 414 },
  diagram: { width: '100%', maxWidth: 328, alignSelf: 'center', gap: 2 },
  endpoint: { width: 76, height: 76, borderRadius: 22, backgroundColor: c.panel2, borderWidth: 1, borderColor: c.border },
  smallEndpoint: { width: 46, height: 46, borderRadius: 14 },
  channel: { width: 54, height: 54, borderRadius: 27 },
  smallChannel: { width: 36, height: 36, borderRadius: 18 },
  demo: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: c.control },
});
