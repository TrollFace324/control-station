import { useCallback, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import type { Board, Camera, CameraInfo } from '../model';
import { isCamera } from '../devices';
import type { Workspace } from '../sections';
import { idleCam, sampleCam, type CameraState } from './CameraPanel';

// Playback belongs to a video module. Two previews can use the same physical
// source with different overlays and can be paused independently.
export function useCameraViews(panel: Workspace, shown: Board) {
  const [states, setStates] = useState(() => new Map<string, CameraState>());
  const sources = useMemo(() => new Map(panel.devices?.filter(isCamera).map(d => [d.id, d])), [panel.devices]);
  const videos = useMemo(() => new Map(panel.modules.filter(m => m.kind === 'camera').map(m => [m.id, m])), [panel.modules]);
  const reset = useCallback(() => setStates(new Map()), []);
  const report = useCallback((id: string, value: CameraState, local: boolean) => {
    setStates(old => {
      if (old.get(id) === value) return old;
      const next = new Map(old);
      // The native capture view owns the physical camera exclusively.
      if (Platform.OS !== 'web' && local && value.enabled) {
        for (const [other, state] of old) {
          if (other !== id && state.enabled && state.local) next.delete(other);
        }
      }
      next.set(id, local ? { ...value, local } : value);
      return next;
    });
  }, []);
  const keepVisible = useCallback((board: Board) => {
    const visible = new Set(board.map(m => m.id));
    setStates(old => new Map([...old].filter(([id]) => visible.has(id) || videos.get(id)?.source === 'sample')));
  }, [videos]);
  const stateFor = (m: Camera) => states.get(m.id) ?? (m.source === 'sample' ? sampleCam : idleCam);
  // A readout can follow one exact preview or be pinned to a camera port.
  const byDevice = useMemo(() => {
    const current = new Map<string, CameraState>();
    for (const m of shown) {
      if (m.kind !== 'camera' || !m.deviceId) continue;
      const state = states.get(m.id) ?? (m.source === 'sample' ? sampleCam : idleCam);
      const old = current.get(m.deviceId);
      if (!old || (old.status !== 'ready' && state.enabled)) current.set(m.deviceId, state);
    }
    return current;
  }, [shown, states]);
  const infoFor = (m: CameraInfo) => {
    const config = m.deviceId ? sources.get(m.deviceId) : undefined;
    const video = m.cameraId ? videos.get(m.cameraId) : undefined;
    const camera = video ? stateFor(video) : (m.deviceId && byDevice.get(m.deviceId)) ||
      (config?.source === 'sample' ? sampleCam : idleCam);
    return { camera, config };
  };
  return { report, reset, stateFor, infoFor, keepVisible };
}
