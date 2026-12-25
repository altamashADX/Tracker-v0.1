import { useEffect, useRef, useState } from 'react';
import { useData, Icon, type Nav } from './common';
import { decide, send, isLocalEndpoint, allowedEndpoint } from '../data/assistant';
import { patch, remove } from '../data/services';
import { download } from '../data/backup';

const IDEAS = ['What should I work on now?', 'Plan my tomorrow', 'Review this week', 'What am I behind on?', 'Show commitments I am waiting on', 'I have 30 minutes free'];

export default function Assistant({ nav }: { nav: Nav }) {
  const { d, s } = useData();
  const [id, setId] = useState<string>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const conv = d.conversations.find(c => c.id === id);
  const model = allowedEndpoint(s.aiMode, s.aiEndpoint) && s.aiModel;
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [conv?.messages.length]);

  const submit = async (value: string) => {
    if (!value.trim() || busy) return;
    setBusy(true); setText('');
    try { setId(await send(id, value.trim(), sessionStorage.getItem('tracker-ai-key') ?? '')); }
    catch (e) { nav.toast((e as Error).message); setText(value); }
    finally { setBusy(false); }
  };
  const voice = () => {
    const SR = (window as never as Record<string, new () => { onresult: (e: { results: { transcript: string }[][] }) => void; onerror: () => void; start: () => void }>).SpeechRecognition ?? (window as never as Record<string, never>).webkitSpeechRecognition;
    if (!SR) return nav.toast('Voice input is not supported in this browser');
    if (!confirm('Your browser may send audio to its own speech service. Continue?')) return;
    const r = new SR();
    r.onresult = e => setText(e.results[0][0].transcript);
    r.onerror = () => nav.toast('Could not hear you');
    r.start();
  };
  const list = d.conversations.filter(c => (c.title + c.messages.map(m => m.text).join(' ')).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

  return (
    <div>
      <header className="viewhead">
        <div><h1>Assistant</h1><p>{model ? `${s.aiModel} · ${isLocalEndpoint(s.aiEndpoint) ? 'runs on this device' : 'CLOUD: task titles, today’s events, saved memories and your messages are sent'}` : 'Built-in offline assistant · nothing leaves this device'}</p></div>
      </header>
      <div className="flowgrid">
        <section className="card chat">
          <div className="messages" aria-live="polite">
            {!conv && <div className="welcome"><div className="orb" /><h2>How can I help today?</h2><div className="actions">{IDEAS.map(i => <button key={i} onClick={() => submit(i)}>{i}</button>)}</div></div>}
            {conv?.messages.map((m, mi) => <div key={mi} className={`msg ${m.role}`}>
              <p>{m.text}</p>
              {m.proposals?.map((p, pi) => <div key={pi} className="proposal">
                <span className="tag ai">{p.state === 'pending' ? 'Needs your approval' : p.state}</span>
                <p>{p.summary}{p.error ? ` — ${p.error}` : ''}</p>
                {p.state === 'pending' && <div className="actions"><button className="primary" onClick={() => nav.run(decide(conv.id, mi, pi, true))}>Approve</button><button onClick={() => nav.run(decide(conv.id, mi, pi, false))}>Reject</button></div>}
              </div>)}
            </div>)}
            {busy && <p className="meta">Thinking…</p>}
            <div ref={end} />
          </div>
          <form className="ask" onSubmit={e => { e.preventDefault(); submit(text); }}>
            <input value={text} onChange={e => setText(e.target.value)} placeholder="Ask anything, or say “remember that …”" aria-label="Message" />
            <button type="button" onClick={voice}>Voice</button>
            <button className="primary" disabled={busy}>Send</button>
          </form>
        </section>
        <aside className="card">
          <header><h3>Threads <small>{d.conversations.length}/{s.retentionCap}</small></h3><button className="ghost" onClick={() => setId(undefined)} aria-label="New conversation"><Icon n="plus" /></button></header>
          <p className="meta">The newest {s.retentionCap} are kept; older ones are deleted. Pinned threads are never auto-deleted and count towards the limit.</p>
          <input placeholder="Search conversations" value={q} onChange={e => setQ(e.target.value)} aria-label="Search conversations" />
          <ul>{list.map(c => <li key={c.id} className="row"><button className="rowtitle" onClick={() => setId(c.id)}>{c.pinned ? '📌 ' : ''}{c.title}</button></li>)}</ul>
          {conv && <div className="actions">
            <button onClick={() => nav.run(patch('conversations', conv.id, { pinned: !conv.pinned }, 'Changed pin'))}>{conv.pinned ? 'Unpin' : 'Pin'}</button>
            <button onClick={() => download(`conversation-${conv.id.slice(0, 8)}.json`, JSON.stringify(conv, null, 2))}>Export</button>
            <button className="danger" onClick={() => confirm('Delete this conversation?') && (nav.run(remove('conversations', conv.id)), setId(undefined))}>Delete</button>
          </div>}
        </aside>
      </div>
    </div>
  );
}
