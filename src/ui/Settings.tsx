import { useEffect, useState } from 'react';
import { useData, type Nav } from './common';
import { saveSettings } from '../data/services';
import { exportBackup, restoreBackup } from '../data/backup';
import { allowedEndpoint } from '../data/assistant';
import type { Settings as S } from '../domain/types';

export default function Settings({ nav }: { nav: Nav }) {
  const { s } = useData();
  const [storage, setStorage] = useState('Checking…');
  const [perm, setPerm] = useState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  useEffect(() => {
    (async () => {
      const e = await navigator.storage?.estimate?.(), kept = await navigator.storage?.persisted?.();
      if (!e) return setStorage('Storage information is not available.');
      const low = (e.quota ?? 0) - (e.usage ?? 0) < 50e6;
      setStorage(`${((e.usage ?? 0) / 1e6).toFixed(1)} MB used of about ${((e.quota ?? 0) / 1e9).toFixed(1)} GB. ${kept ? 'Persistent storage granted.' : 'The browser may evict data under pressure; keep backups.'}${low ? ' LOW SPACE.' : ''}`);
    })();
  }, []);
  const set = (k: keyof S) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const v = e.target.type === 'number' ? Number(e.target.value) : e.target.value;
    if (e.target.type === 'number' && !e.target.value) return;
    nav.run(saveSettings({ [k]: v }));
  };
  const time = (k: 'workStart' | 'workEnd' | 'quietStart' | 'quietEnd', label: string) => <label>{label}<input type="time" value={s[k]} onChange={e => e.target.value && set(k)(e)} /></label>;

  return (
    <div>
      <header className="viewhead"><div><h1>Settings</h1><p>Your data stays on this device.</p></div></header>
      <div className="cols">
        <section className="card form">
          <h3>You</h3>
          <label>Name<input defaultValue={s.name} onBlur={set('name')} /></label>
          <label>Theme<select value={s.theme} onChange={set('theme')}><option value="dark">Obsidian (dark)</option><option value="light">Bone (light)</option></select></label>
          <p className="meta">Timezone: {Intl.DateTimeFormat().resolvedOptions().timeZone} (from this device)</p>
        </section>
        <section className="card form">
          <h3>Availability</h3>
          <div className="actions">{['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((n, i) => <button key={n} aria-pressed={s.workDays.includes(i)} onClick={() => nav.run(saveSettings({ workDays: s.workDays.includes(i) ? s.workDays.filter(x => x !== i) : [...s.workDays, i] }))}>{n}</button>)}</div>
          <div className="two">{time('workStart', 'Day starts')}{time('workEnd', 'Day ends')}</div>
          <label>Buffer between blocks (minutes)<input type="number" min={0} max={60} value={s.bufferMin} onChange={set('bufferMin')} /></label>
        </section>
        <section className="card form">
          <h3>Notifications</h3>
          <p className="meta">Permission: {perm}. Reminders fire only while Tracker is open or running in a background tab. A closed app cannot notify you; missed ones appear when you reopen it.</p>
          {perm === 'default' && <button className="primary" onClick={() => Notification.requestPermission().then(setPerm)}>Allow notifications</button>}
          <label>Remind me before (minutes)<input type="number" min={0} max={240} value={s.reminderLeadMin} onChange={set('reminderLeadMin')} /></label>
          <div className="two">{time('quietStart', 'Quiet from')}{time('quietEnd', 'Quiet until')}</div>
        </section>
        <section className="card form">
          <h3>AI model (optional)</h3>
          <label>Processing<select value={s.aiMode} onChange={set('aiMode')}><option value="off">Off: built-in assistant only</option><option value="local">Local model on this computer</option><option value="cloud">Cloud provider (sends tasks, events, memories)</option></select></label>
          {s.aiMode !== 'off' && <>
            <label>OpenAI-compatible endpoint<input defaultValue={s.aiEndpoint} onBlur={set('aiEndpoint')} placeholder={s.aiMode === 'local' ? 'http://localhost:11434/v1' : 'https://…/v1'} /></label>
            <label>Model name<input defaultValue={s.aiModel} onBlur={set('aiModel')} /></label>
            <label>API key (kept only until this tab closes)<input type="password" autoComplete="off" defaultValue={sessionStorage.getItem('tracker-ai-key') ?? ''} onBlur={e => sessionStorage.setItem('tracker-ai-key', e.target.value)} /></label>
            {s.aiEndpoint && !allowedEndpoint(s.aiMode, s.aiEndpoint) && <p className="error">This endpoint is blocked: local mode allows only localhost; cloud mode requires https.</p>}
          </>}
        </section>
        <section className="card form">
          <h3>Conversations</h3>
          <label>Keep the newest (threads)<input type="number" min={10} max={500} defaultValue={s.retentionCap} onBlur={e => { const n = Math.min(500, Math.max(10, Number(e.target.value) || 100)); e.target.value = String(n); nav.run(saveSettings({ retentionCap: n })); }} /></label>
          <p className="meta">Applied when the next message is sent.</p>
        </section>
        <section className="card form">
          <h3>Data and backup</h3>
          <p className="meta">{storage}</p>
          <p className="meta">Last backup: {s.lastBackupAt ? new Date(s.lastBackupAt).toLocaleString() : 'never'}. Backups are plain, unencrypted JSON, so store them somewhere private. The local database is not encrypted either.</p>
          <button className="primary" onClick={() => nav.run(exportBackup(), 'Backup downloaded')}>Export backup</button>
          <label>Restore from backup<input type="file" accept=".json,application/json" onChange={e => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (f && confirm('Restoring replaces everything in this app with the backup. Continue?')) nav.run(f.text().then(restoreBackup), 'Restored and verified');
          }} /></label>
        </section>
      </div>
    </div>
  );
}
