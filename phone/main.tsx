import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import './theme.css';
import { App } from './app/App';
import { api } from './app/bridge';
import { closeTopLayer } from './app/layers';
import type { Snapshot } from './engine/api';
import { answerJob } from './job';
import { ask, isJob, ready } from './net';
import { startUpdates } from './updates';

if (!isJob) {
  if (Capacitor.isNativePlatform()) {
    void StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
    void StatusBar.setBackgroundColor({ color: '#1B1C3E' }).catch(() => undefined);
    void NativeApp.addListener('backButton', () => { if (!closeTopLayer()) void NativeApp.minimizeApp(); });
  }
  answerJob(() => ask('POST', '/api/due', {}));
  createRoot(document.getElementById('root')!).render(<App />);
  startUpdates(ready, async () => (await api<{ status: Snapshot }>('/api/status')).status.running);
  Object.assign(window, { __rasadBack: closeTopLayer, __rasadAsk: ask }); // for the automated tests
}
