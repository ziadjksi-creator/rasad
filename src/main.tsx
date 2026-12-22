import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

async function main() {
  // Phone build: install the on-device engine before the UI makes its first request
  if (import.meta.env.MODE === 'mobile') await import('./mobile/bootstrap');
  createRoot(document.getElementById('root')!).render(<App />);
}

void main();
