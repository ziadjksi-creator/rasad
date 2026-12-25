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
import { closeTopLayer } from './app/layers';
import { answerJob } from './job';
import { ask, isJob, ready } from './net';
import { readPage } from './shop-page';
import { startUpdates } from './updates';

if (!isJob) {
  if (Capacitor.isNativePlatform()) {
    void StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
    void StatusBar.setBackgroundColor({ color: '#1B1C3E' }).catch(() => undefined);
    void NativeApp.addListener('backButton', () => { if (!closeTopLayer()) void NativeApp.minimizeApp(); });
  }
  answerJob(async () => { await ask('POST', '/api/due', {}); return ((await ask('GET', '/api/summary')).body as { reachedNames: string[] }).reachedNames; });
  createRoot(document.getElementById('root')!).render(<App />);
  startUpdates(ready);
  Object.assign(window, { __rasadBack: closeTopLayer, __rasadAsk: ask, __rasadRead: readPage.toString() }); // for the automated tests
}
