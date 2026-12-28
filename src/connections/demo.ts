// UI-only session. It has no transport, control authority or saved credentials.
export type DemoMethod = 'Bluetooth' | 'Wi-Fi';
export type DemoLink = {
  method: DemoMethod;
  phase: 'offline' | 'searching' | 'connecting' | 'connected';
};
export type DemoAction =
  | { type: 'choose'; method: DemoMethod }
  | { type: 'connect' | 'disconnect' }
  | { type: 'advance'; request: DemoLink };

export const offline: DemoLink = { method: 'Bluetooth', phase: 'offline' };

export function demoLink(state: DemoLink, action: DemoAction): DemoLink {
  switch (action.type) {
    case 'choose':
      if (state.method === action.method) return state;
      return { method: action.method, phase: state.phase === 'offline' ? 'offline' : 'searching' };
    case 'connect':
      return state.phase === 'offline' ? { ...state, phase: 'searching' } : state;
    case 'disconnect':
      return { ...state, phase: 'offline' };
    case 'advance':
      // A late timer cannot reconnect a cancelled attempt or switch channels.
      if (action.request !== state) return state;
      if (state.phase === 'searching') return { ...state, phase: 'connecting' };
      if (state.phase === 'connecting') return { ...state, phase: 'connected' };
      return state;
  }
}
