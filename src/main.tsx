import './zod-config';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/jetbrains-mono/400.css';
import './ui/styles.css';
import App from './ui/App';
import { openStore } from './data/store';

const root = createRoot(document.getElementById('root')!);
openStore().then(() => {
  root.render(<StrictMode><App /></StrictMode>);
  navigator.storage?.persist?.();
  if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js');
}).catch(e => root.render(<div className="fatal"><h1>Tracker cannot open its local database</h1><p>{String(e?.message ?? e)}</p><p>Your data has not been deleted. Close other Tracker tabs, check that storage is allowed (not private browsing), then reload. If it persists, restore your latest backup in a fresh browser profile.</p></div>));
