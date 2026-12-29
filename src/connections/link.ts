import { commandFreshnessMs, parsePacket, type Link, type LinkKind, type Uuids } from './protocol';
import type { Sample } from '../simulation';

export interface Session { link: Link; first: Sample }
type Sink = { receive: (s: string) => void; fail: (message: string) => void; closed: () => boolean };
type Transport = { send?: (s: string) => void; close: () => void };
type Open = (sink: Sink) => Transport | Promise<Transport>;

// Only a valid packet completes the connection. Handshake timeout and cancellation own
// the transport until the controller takes it over.
export function handshake(kind: LinkKind, name: string, signal: AbortSignal, open: Open): Promise<Session> {
  return new Promise((resolve, reject) => {
    let first: Sample | undefined;
    let channel: Transport | undefined;
    let closed = false, delivered = false;
    let onPacket: ((s: Sample) => void) | undefined;
    let onLost: ((s: string) => void) | undefined;
    const abort = () => fail('Подключение отменено.');
    const timer = setTimeout(() => fail('Нет телеметрии. Проверьте адрес и формат данных.'), 12000);
    function done() {
      signal.removeEventListener('abort', abort);
      clearTimeout(timer);
    }
    function close() {
      if (closed) return;
      closed = true;
      done();
      channel?.close();
    }
    function fail(message: string) {
      if (closed) return;
      close();
      if (delivered) onLost?.(message);
      else reject(new Error(message));
    }
    function ready() {
      if (closed || delivered || !first || !channel) return;
      delivered = true;
      done();
      const link: Link = {
        kind, name, canWrite: !!channel.send, close,
        send(text) {
          if (closed || !channel?.send) throw new Error('Нет канала команд.');
          channel.send(text);
        },
        listen(packet, lost) {
          onPacket = packet;
          onLost = lost;
          if (closed) lost('Соединение было закрыто.');
        },
      };
      resolve({ link, first });
    }
    function receive(text: string) {
      if (closed) return;
      const frame = parsePacket(text);
      if (!frame) return;
      if (onPacket) onPacket(frame);
      else { first = frame; ready(); }
    }
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort);
    try {
      Promise.resolve(open({ receive, fail, closed: () => closed })).then(result => {
        if (closed) result.close();
        else { channel = result; ready(); }
      }).catch(e => fail(e instanceof Error ? e.message : 'Не удалось подключиться.'));
    } catch (e) { fail(e instanceof Error ? e.message : 'Не удалось подключиться.'); }
  });
}

export function connectWebSocket(url: string, signal: AbortSignal) {
  const endpoint = url.trim();
  if (!/^wss?:\/\/[^\s/#?]+(\/[^\s#]*)?$/i.test(endpoint)) throw new Error('Адрес должен начинаться с ws:// или wss://');
  return handshake('Wi-Fi', endpoint, signal, ({ receive, fail }) => {
    const socket = new WebSocket(endpoint);
    socket.onmessage = event => { if (typeof event.data === 'string') receive(event.data); };
    socket.onclose = () => fail('Соединение с роботом закрыто.');
    socket.onerror = () => fail('Не удалось установить соединение WebSocket.');
    return {
      send: s => {
        if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 4096) throw new Error('Канал команд недоступен.');
        socket.send(s);
      },
      close: () => {
        socket.onmessage = socket.onclose = socket.onerror = null;
        socket.close();
      },
    };
  });
}
export function normalizeId(value: string) {
  const id = value.trim().toLowerCase();
  if (/^[0-9a-f]{4}$/.test(id)) return '0000' + id + '-0000-1000-8000-00805f9b34fb';
  if (/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)) return id;
  throw new Error('UUID должен содержать 4 или 32 шестнадцатеричные цифры с разделителями.');
}
export function normalizeIds(ids: Uuids) {
  return { service: normalizeId(ids.service), notify: normalizeId(ids.notify), write: ids.write.trim() ? normalizeId(ids.write) : '' };
}

// Small MCUs may split a JSON line into multiple BLE notifications, including at the LF boundary.
// Only numeric values and ASCII identifiers are used on this wire.
export function lines(receive: Sink['receive']) {
  let buf = '', overflow = false;
  return (bytes: ArrayLike<number>) => {
    for (let i = 0; i < bytes.length; i++) {
      const n = bytes[i];
      if (n === 10) {
        if (!overflow && buf.trim()) receive(buf.trim());
        buf = ''; overflow = false;
      } else if (buf.length >= 16384) overflow = true;
      else if (!overflow) buf += String.fromCharCode(n!);
    }
  };
}
// Both BLE clients share one writer. Speeds are replaceable, individual taps are not.
export function writer(write: (bytes: Uint8Array) => Promise<void>, sink: Sink) {
  let busy = false, lastWasButton = false;
  let drive = '', stop = '';
  const buttons: { raw: string; at: number }[] = [];
  function next() {
    if (stop) {
      const raw = stop;
      stop = '';
      return raw;
    }
    // Alternate when both are pending so bursts cannot starve the drive heartbeat.
    if (buttons.length && (!drive || !lastWasButton)) {
      const button = buttons.shift()!;
      if (Date.now() - button.at > commandFreshnessMs) throw new Error('Команда устарела.');
      lastWasButton = true;
      return button.raw;
    }
    const raw = drive;
    drive = '';
    lastWasButton = false;
    return raw;
  }
  async function send() {
    busy = true;
    try {
      while (!sink.closed() && (stop || drive || buttons.length)) {
        const raw = next();
        const data = Uint8Array.from((raw + '\n').split('').map(ch => ch.charCodeAt(0)));
        await write(data);
      }
    } catch { sink.fail('Не удалось записать команду BLE.'); }
    finally { busy = false; }
  }
  return (raw: string) => {
    if (sink.closed()) throw new Error('Канал команд BLE закрыт.');
    const type = raw.startsWith('{') ? JSON.parse(raw).type : raw;
    if (type === 'stop') {
      buttons.length = 0;
      drive = '';
      stop = raw;
    } else if (type === 'button') {
      const at = Date.now();
      if (buttons[0] && at - buttons[0].at > commandFreshnessMs) throw new Error('Очередь команд BLE устарела.');
      buttons.push({ raw, at });
    } else drive = raw;
    if (!busy) void send();
  };
}
