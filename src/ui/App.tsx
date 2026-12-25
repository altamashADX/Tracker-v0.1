import { useCallback, useEffect, useMemo, useState } from 'react';
import { useData, Icon, type Nav, type Overlay } from './common';
import { undo } from '../data/store';
import { tickReminders } from '../data/reminders';
import Now from './Now';
import Flow from './Flow';
import Atlas from './Atlas';
import Assistant from './Assistant';
import Library from './Library';
import Settings from './Settings';
import Overlays from './Overlays';

const VIEWS = { now: Now, flow: Flow, atlas: Atlas, assistant: Assistant, library: Library, settings: Settings };
type ViewName = keyof typeof VIEWS;
const fromHash = (): ViewName => { const h = location.hash.slice(1); return h in VIEWS ? h as ViewName : 'now'; };

export default function App() {
  const { s } = useData();
  const [view, setView] = useState<ViewName>(fromHash);
  const [overlay, setOverlay] = useState<Overlay>(() => {
    const p = new URLSearchParams(location.search);
    const shared = [p.get('title'), p.get('text')].filter(Boolean).join(' ');
    return shared || p.has('capture') ? { kind: 'capture', text: shared } : null;
  });
  const [message, setMessage] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const [, setTick] = useState(0);

  const toast = useCallback((m: string) => setMessage(m), []);
  const nav: Nav = useMemo(() => ({
    open: setOverlay,
    go: v => { setOverlay(null); location.hash = v; },
    toast,
    run: (p, ok) => { p.then(() => ok && toast(ok), (e: Error) => toast(e?.name === 'QuotaExceededError' ? 'Storage is full. Nothing was saved.' : e?.message ?? 'Something went wrong')); },
  }), [toast]);

  useEffect(() => { document.documentElement.dataset.theme = s.theme; }, [s.theme]);
  useEffect(() => { if (!message) return; const t = setTimeout(() => setMessage(''), 4000); return () => clearTimeout(t); }, [message]);
  useEffect(() => {
    const hash = () => setView(fromHash());
    const net = () => setOnline(navigator.onLine);
    const beat = () => { setTick(n => n + 1); tickReminders().catch(() => {}); };
    const keys = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOverlay({ kind: 'capture' }); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo().then(l => toast(l ? `Undone: ${l}` : 'Nothing to undo')); }
    };
    beat();
    const timer = setInterval(beat, 30000);
    addEventListener('hashchange', hash); addEventListener('online', net); addEventListener('offline', net); addEventListener('keydown', keys); addEventListener('focus', beat);
    return () => { clearInterval(timer); removeEventListener('hashchange', hash); removeEventListener('online', net); removeEventListener('offline', net); removeEventListener('keydown', keys); removeEventListener('focus', beat); };
  }, [toast]);

  const View = VIEWS[view];
  const item = (v: ViewName, label: string) => <a href={`#${v}`} className={view === v ? 'active' : ''} aria-current={view === v ? 'page' : undefined}><Icon n={v} /><span>{label}</span></a>;
  return (
    <div className="app">
      <nav className="side" aria-label="Primary">
        <img src="./logo.png" alt="TRACKER. Personal Intelligence OS" className="logo" />
        {item('now', 'Now')}{item('flow', 'Flow')}{item('atlas', 'Atlas')}{item('assistant', 'Assistant')}
        <div className="spacer" />
        <button onClick={() => setOverlay({ kind: 'capture' })}><Icon n="search" /><span>Capture</span><kbd>Ctrl K</kbd></button>
        <button onClick={() => setOverlay({ kind: 'inbox' })}><Icon n="inbox" /><span>Inbox</span></button>
        {item('library', 'Library')}{item('settings', 'Settings')}
        <p className="status">● {online ? 'Local data · no sync' : 'Offline · all local features work'}</p>
      </nav>
      <header className="mobilebar">
        <img src="./logo.png" alt="TRACKER." className="logo" />
        <button className="ghost" aria-label="Inbox" onClick={() => setOverlay({ kind: 'inbox' })}><Icon n="inbox" /></button>
        <a href="#library" aria-label="Library"><Icon n="library" /></a>
        <a href="#settings" aria-label="Settings"><Icon n="settings" /></a>
      </header>
      <main><View nav={nav} /></main>
      <button className="fab" aria-label="Capture" onClick={() => setOverlay({ kind: 'capture' })}><Icon n="plus" /></button>
      <nav className="bottom" aria-label="Primary mobile">{item('now', 'Now')}{item('flow', 'Flow')}{item('atlas', 'Atlas')}{item('assistant', 'Ask')}</nav>
      <Overlays overlay={overlay} nav={nav} />
      <div className="toast" role="status" aria-live="polite" hidden={!message}>{message}</div>
    </div>
  );
}
