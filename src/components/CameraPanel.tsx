import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Aperture, CameraOff, CircleGauge, Expand, Focus, Monitor, Pause, Play, Radio, Timer, Video, X } from 'lucide-react-native';
import { cameraFields, cameraSources, format, type Camera, type CameraInfo, type CameraProperty } from '../model';
import { Button, c, Dot, IconButton, ui } from '../ui';
import type { Sample } from '../simulation';
import { Header, type PanelProps } from './Panel';

export interface CameraState {
  local?: boolean;
  enabled: boolean;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error?: string;
  width?: number;
  height?: number;
  fps?: number;
  delay?: number;
}
type Report = (s: CameraState) => void;
export const idleCam: CameraState = { enabled: false, status: 'idle' };
const ready: CameraState = { enabled: true, status: 'ready' };
export const sampleCam: CameraState = { ...ready, width: 1672, height: 941 };
function error(message: string): CameraState { return { enabled: false, status: 'error', error: message }; }

function DeviceFeed({ config, report }: { config: Camera; report: Report }) {
  const [permission, ask] = useCameraPermissions();
  const started = useRef(false);
  useEffect(() => {
    if (!permission || permission.granted || started.current) return;
    started.current = true;
    if (!permission.canAskAgain) {
      report(error('Разрешите доступ к камере в настройках устройства.'));
      return;
    }
    let live = true;
    ask().then(p => {
      if (live && !p.granted) report(error('Для видеотеста нужен доступ к камере.'));
    }).catch(() => { if (live) report(error('Камера недоступна. Проверьте разрешения.')); });
    return () => { live = false; };
  }, [permission?.granted, permission?.canAskAgain]);
  if (!permission?.granted) return null;
  return <CameraView style={StyleSheet.absoluteFill} facing={config.facing} mirror={config.mirror} mute
    onCameraReady={() => report(ready)} onMountError={() => report(error('Не удалось запустить камеру. Проверьте доступ.'))} />;
}

// Fit every source inside the same viewport, including portrait frames.
const webFrame = (mirror: boolean) => ({
  position: 'absolute', inset: 0, width: '100%', height: '100%',
  objectFit: 'contain', objectPosition: 'center', transform: mirror ? 'scaleX(-1)' : 'none',
} as const);

// The web preview can display the actual track size and frame rate reported by getUserMedia.
function BrowserFeed({ config, report }: { config: Camera; report: Report }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let closed = false;
    let feed: MediaStream | undefined;
    let detach: (() => void) | undefined;
    const stop = () => {
      detach?.();
      feed?.getTracks().forEach(t => t.stop());
    };
    async function open() {
      try {
        feed = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: config.facing === 'front' ? 'user' : 'environment' } });
        const el = video.current;
        if (closed || !el) { stop(); return; }
        el.srcObject = feed;
        await el.play();
        const t = feed.getVideoTracks()[0]!;
        const { width, height, frameRate } = t.getSettings();
        if (!closed) {
          const dimensions = () => report({ ...ready, width: el.videoWidth || width, height: el.videoHeight || height, fps: frameRate });
          dimensions();
          el.addEventListener('resize', dimensions);
          t.onended = () => { if (!closed) report(error('Камера отключена.')); };
          detach = () => { el.removeEventListener('resize', dimensions); t.onended = null; };
        }
      } catch {
        if (!closed) report(error('Проверьте камеру и разрешения браузера.'));
        stop();
      }
    }
    void open();
    return () => { closed = true; stop(); };
  }, [config.facing, report]);
  return <video ref={video} muted autoPlay playsInline style={webFrame(config.mirror)} />;
}

function UrlFeed({ config, report }: { config: Camera; report: Report }) {
  // Fetch still images sequentially. Keep the last complete frame visible while loading the next one.
  const [index, setIndex] = useState(0);
  const [urls, setUrls] = useState(['', '']);
  const [front, setFront] = useState(-1);
  const start = useRef(0);
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = index % 2;
  useEffect(() => {
    const url = config.url.trim();
    start.current = Date.now();
    const src = url + (url.includes('?') ? '&' : '?') + 'station_frame=' + start.current;
    setUrls(prev => prev.map((v, i) => i === current ? src : v));
    timeout.current = setTimeout(() => report(error('Нет ответа от камеры. Проверьте адрес кадра.')), 8000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      if (timeout.current) clearTimeout(timeout.current);
    };
  }, [index, config.url, report]);
  function loaded(i: number, width?: number, height?: number) {
    if (i !== current) return;
    if (timeout.current) clearTimeout(timeout.current);
    const now = Date.now();
    report({ ...ready, width, height, delay: now - start.current, fps: last.current ? 1000 / Math.max(1, now - last.current) : undefined });
    last.current = now;
    setFront(i);
    timer.current = setTimeout(() => setIndex(n => n + 1), Math.max(16, config.refresh - (now - start.current)));
  }
  const failed = () => report(error('Не удалось получить кадр с камеры робота.'));
  return <>{urls.map((uri, i) => {
    if (!uri) return null;
    const opacity = front === i ? 1 : 0;
    if (Platform.OS === 'web') return <img key={i} src={uri} alt="Кадр с камеры робота" draggable={false}
      style={{ ...webFrame(config.mirror), opacity }}
      onLoad={e => loaded(i, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} onError={failed} />;
    return <Image key={i} style={[StyleSheet.absoluteFill, { width: '100%', height: '100%', opacity, transform: [{ scaleX: config.mirror ? -1 : 1 }] }]}
      resizeMode="contain" source={{ uri }} onError={failed}
      onLoad={e => loaded(i, e.nativeEvent.source?.width, e.nativeEvent.source?.height)} />;
  })}</>;
}

function Crosshair() {
  return <View style={[StyleSheet.absoluteFill, ui.center]} pointerEvents="none">
    <View style={{ width: 40, height: 40, opacity: 0.9 }}>
      {[0, 90, 180, 270].map(deg => <View key={deg} style={[StyleSheet.absoluteFill, { alignItems: 'center', transform: [{ rotate: deg + 'deg' }] }]}>
        <View style={{ width: 2, height: 13, backgroundColor: 'white', boxShadow: '0px 0px 2px #142231' }} />
      </View>)}
      <View style={[StyleSheet.absoluteFill, ui.center]}><Dot color="white" size={3} /></View>
    </View>
  </View>;
}

export const CameraPanel = memo(function CameraPanel({ module: m, width, height, edit, camera, onState, expand, full, inactive }: PanelProps<Camera> & {
  height: number; camera: CameraState; onState: (id: string, state: CameraState, local: boolean) => void; expand?: (id: string) => void; full?: boolean; inactive?: boolean;
}) {
  const report = useCallback((s: CameraState) => onState(m.id, s, m.source === 'device'), [onState, m.id, m.source]);
  const state = edit ? (m.source === 'sample' ? sampleCam : idleCam) : camera;
  const sample = m.source === 'sample';
  const compact = width < 345;
  const short = height < 213;
  const loading = state.status === 'loading';
  const statusColor = sample || loading ? c.accent : c.green;
  const toggle = () => report(state.enabled ? idleCam : sample ? sampleCam : { enabled: true, status: 'loading' });
  return <View style={ui.grow}>
    <Header edit={edit} width={width} module={m}>
      <View style={[ui.row, { gap: 5 }]}>
        {state.enabled && <View style={[ui.row, { gap: 6, paddingHorizontal: compact ? 7 : 10, height: 30,
          borderRadius: 8, backgroundColor: statusColor + '19' }]}>
          <Dot color={statusColor} size={6} />
          <Text style={[ui.micro, { color: statusColor }]}>{sample ? compact ? 'Тест' : 'Тестовый кадр' : loading ? 'Запуск' : 'Видео'}</Text>
        </View>}
        <IconButton icon={state.enabled ? Pause : Play} label={state.enabled ? 'Остановить камеру' : 'Запустить камеру'} size={18} onPress={toggle} />
        {expand && <IconButton label={full ? 'Закрыть' : 'Развернуть камеру'} onPress={() => expand(m.id)} icon={full ? X : Expand} size={full ? 21 : 18} />}
      </View>
    </Header>
    <View testID="camera-viewport" style={[ui.grow, ui.center, { backgroundColor: '#0A0C10', borderRadius: full ? 0 : 10,
      marginHorizontal: full ? 0 : 12, marginBottom: full ? 0 : 12 }]}>
      {!inactive && state.enabled && (sample ?
        <Image source={require('../../assets/field-camera.png')} resizeMode="contain"
          style={[StyleSheet.absoluteFill, { width: '100%', height: '100%', transform: [{ scaleX: m.mirror ? -1 : 1 }] }]} accessibilityLabel="Тестовый вид поля с робота" />
        : m.source === 'url' ? <UrlFeed config={m} report={report} />
        : Platform.OS === 'web' ? <BrowserFeed config={m} report={report} /> : <DeviceFeed config={m} report={report} />)}
      {!state.enabled ? <View style={[ui.center, { gap: short ? 6 : 12, paddingHorizontal: 10 }]}>
        {!short && <CameraOff color={state.error ? c.red : c.muted} size={26} />}
        <Text style={[ui.small, { textAlign: 'center', color: state.error ? c.red : c.muted }]}>{state.error ?? (edit ? cameraSources[m.source] : 'Камера отключена')}</Text>
        {!edit && <Button title={state.error ? 'Повторить' : 'Включить'} icon={Video} small={short} tone="light" onPress={toggle} />}
      </View> : loading ? <View style={ui.row}>
        <ActivityIndicator size="small" color={c.accent} />
        <Text style={ui.small}>Подключение к камере…</Text>
      </View> : m.crosshair && <Crosshair />}
    </View>
  </View>;
});

const infoIcons = { source: Aperture, resolution: Focus, state: Radio, fps: CircleGauge, delay: Timer };
export const CameraInfoPanel = memo(function CameraInfoPanel({ width, module: m, edit, camera, config, telemetry }: PanelProps<CameraInfo> & {
  camera: CameraState; config?: Pick<Camera, 'source'> & { port?: string }; telemetry?: Sample['camera'];
}) {
  const state = !config ? idleCam : edit ? (config.source === 'sample' ? sampleCam : idleCam) : camera;
  const remote = config?.source === 'url' && state.status === 'ready' ? telemetry : undefined;
  const w = remote?.width ?? state.width;
  const h = remote?.height ?? state.height;
  const fps = remote?.fps ?? state.fps;
  const delay = remote?.delay ?? state.delay;
  const isReady = state.status === 'ready';
  const statuses = { idle: 'Отключена', ready: config?.source === 'sample' ? 'Демо' : 'Активна', error: 'Ошибка', loading: 'Запуск' };
  const display: Record<CameraProperty, string> = {
    source: !config ? 'Нет модуля' : config.source === 'sample' ? 'Симулятор' : config.source === 'device' ? 'Устройство' : 'Робот',
    resolution: w && h ? w + ' × ' + h : '–',
    state: statuses[state.status],
    fps: fps == null ? '–' : format(fps, 1) + ' к/с',
    delay: delay == null ? '–' : format(delay) + ' мс',
  };
  const count = m.properties.length;
  // Round the scaled width so floating-point error cannot wrap a 290 px row.
  const columns = Math.max(1, Math.min(count, Math.floor((Math.round(width) - 14) / 92)));
  const perRow = Math.ceil(count / Math.ceil(count / columns));
  const statusColor = isReady ? config?.source === 'sample' ? c.accent : c.green : state.status === 'error' ? c.red : c.muted;
  return <View style={ui.grow} accessibilityLabel={m.title}>
    {edit ? <View style={ui.grow}>
      <Header module={m} width={width} edit={edit} />
      <Text style={[ui.micro, { paddingHorizontal: 15, marginBottom: 6, lineHeight: 16 }]} numberOfLines={1}>
        {m.properties.map(k => cameraFields[k]).join('   ·   ')}
      </Text>
    </View> : <View style={[ui.grow, ui.row, ui.wrap, { gap: 0, paddingHorizontal: 6, alignContent: 'center', justifyContent: 'center' }]}>
      {m.properties.map((prop, i) => {
        const Icon = infoIcons[prop] ?? Monitor;
        const cols = Math.min(perRow, count - Math.floor(i / perRow) * perRow);
        const cell = (width - 14) / cols;
        const spacious = cell > 222;
        const withIcon = cell > 160;
        const withPort = prop === 'source' && config?.port && config.port.length <= 6 && cell > 176;
        return <View key={prop} style={[ui.row, { width: (100 / cols) + '%' as '0%', justifyContent: 'center', gap: 10, marginVertical: 4,
          borderLeftWidth: i % perRow === 0 ? 0 : 1, borderColor: '#383E48' }]}>
          {withIcon && <Icon size={spacious ? 23 : 19} color={c.muted} strokeWidth={1.8} />}
          <View style={{ gap: 3, maxWidth: withIcon ? '79%' : '98%', alignItems: withIcon ? 'flex-start' : 'center' }}>
            <Text style={ui.micro} numberOfLines={1}>{cameraFields[prop]}{withPort ? ' · ' + config.port : ''}</Text>
            <View style={[ui.row, { gap: 6 }]}>
              {prop === 'state' && <Dot size={7} color={statusColor} />}
              <Text style={[ui.num, { flexShrink: 1, fontSize: spacious ? 19 : cell < 108 ? 12 : cell < 140 ? 13 : 15,
                color: prop === 'state' ? statusColor : c.text }]} numberOfLines={1}>{display[prop]}</Text>
            </View>
          </View>
        </View>;
      })}
    </View>}
  </View>;
});
