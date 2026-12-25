import { useRef, useState } from 'react';
import { useData, Empty, type Nav } from './common';
import { isLive, isOpen, type Data } from '../domain/types';

interface Node { id: string; type: string; label: string; x: number; y: number; parent: string }

/** The graph is derived from the records' own links; nothing is stored twice. */
export function buildGraph(d: Data) {
  const items: Omit<Node, 'x' | 'y' | 'parent'>[] = [
    ...d.goals.map(g => ({ id: g.id, type: 'goal', label: g.title })),
    ...d.projects.filter(p => !p.archived).map(p => ({ id: p.id, type: 'project', label: p.name })),
    ...d.tasks.filter(isOpen).map(t => ({ id: t.id, type: 'task', label: t.title })),
    ...d.commitments.filter(isLive).map(c => ({ id: c.id, type: 'commitment', label: c.title })),
    ...d.contacts.map(c => ({ id: c.id, type: 'contact', label: c.name })),
    ...d.notes.map(n => ({ id: n.id, type: n.kind, label: n.title })),
  ];
  const ids = new Set(items.map(i => i.id));
  const edges: [string, string, string][] = [];
  const link = (a: string, b: string | undefined, rel: string) => { if (b && ids.has(a) && ids.has(b)) edges.push([a, b, rel]); };
  d.projects.forEach(p => link(p.id, p.goalId, 'serves'));
  d.tasks.forEach(t => { link(t.id, t.projectId, 'part of'); link(t.id, t.goalId, 'serves'); link(t.id, t.parentId, 'subtask of'); t.dependsOn.forEach(x => link(t.id, x, 'depends on')); });
  d.commitments.forEach(c => { link(c.id, c.contactId, 'with'); link(c.id, c.taskId, 'fulfilled by'); link(c.id, c.projectId, 'part of'); });
  d.notes.forEach(n => [n.projectId, n.taskId, n.contactId, n.goalId].forEach(x => link(n.id, x, 'about')));
  return { items, edges };
}

export default function Atlas({ nav }: { nav: Nav }) {
  const { d, s } = useData();
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [mode, setMode] = useState<'map' | 'list'>(() => matchMedia('(max-width:760px)').matches ? 'list' : 'map');
  const [sel, setSel] = useState<string>();
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const drag = useRef<{ x: number; y: number }>(undefined);
  const { items, edges } = buildGraph(d);
  const shown = items.filter(i => (type === 'all' || i.type === type) && i.label.toLowerCase().includes(q.toLowerCase())).slice(0, 120);

  // Radial layout: Me → type hubs → records.
  const types = [...new Set(shown.map(i => i.type))];
  const nodes: Node[] = [];
  types.forEach((ty, i) => {
    const a = (i / types.length) * Math.PI * 2 - Math.PI / 2;
    const hx = Math.cos(a) * 170, hy = Math.sin(a) * 170;
    nodes.push({ id: `hub:${ty}`, type: 'hub', label: ty, x: hx, y: hy, parent: 'me' });
    const kids = shown.filter(x => x.type === ty);
    kids.forEach((k, j) => {
      const ring = Math.floor(j / 7), inRing = Math.min(7, kids.length - ring * 7);
      const b = a + ((j % 7) - (inRing - 1) / 2) * (0.2 - ring * 0.02);
      const r = 310 + ring * 80;
      nodes.push({ ...k, x: Math.cos(b) * r, y: Math.sin(b) * r, parent: `hub:${ty}` });
    });
  });
  const at = (id: string) => nodes.find(n => n.id === id);
  const picked = items.find(i => i.id === sel);
  const related = edges.filter(e => e[0] === sel || e[1] === sel);
  const openRecord = (i: { id: string; type: string }) => i.type === 'task' ? nav.open({ kind: 'task', id: i.id }) : i.type === 'commitment' ? nav.open({ kind: 'commitment', id: i.id }) : nav.go('library');
  const zoom = (f: number) => setView(v => ({ ...v, k: Math.min(3, Math.max(0.4, v.k * f)) }));

  return (
    <div>
      <header className="viewhead">
        <div><h1>Atlas</h1><p>Your world, connected.</p></div>
        <div className="actions">
          <input placeholder="Search the map" value={q} onChange={e => setQ(e.target.value)} aria-label="Search records" />
          <select value={type} onChange={e => setType(e.target.value)} aria-label="Record type">{['all', 'goal', 'project', 'task', 'commitment', 'contact', 'note', 'decision'].map(x => <option key={x}>{x}</option>)}</select>
          <div className="seg" role="group" aria-label="Atlas layout">{(['map', 'list'] as const).map(m => <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{m}</button>)}</div>
          {mode === 'map' && <><button onClick={() => zoom(1.25)} aria-label="Zoom in">+</button><button onClick={() => zoom(0.8)} aria-label="Zoom out">−</button><button onClick={() => setView({ x: 0, y: 0, k: 1 })}>Reset</button></>}
        </div>
      </header>
      {!items.length ? <section className="card"><Empty>Your map fills in as you add goals, projects, tasks, people and notes.</Empty></section> :
        <div className="flowgrid">
          <section className="card">
            {mode === 'list' ? <ul>{shown.map(i => <li key={i.id} className="row"><span className="badge">{i.type}</span><button className="rowtitle" onClick={() => setSel(i.id)}>{i.label}</button></li>)}</ul> :
              <svg className="map" viewBox="-480 -430 960 860" aria-label="Relationship map. Use list layout for a text alternative."
                onPointerDown={e => { if ((e.target as Element).tagName === 'svg') { drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); } }}
                onPointerUp={() => { drag.current = undefined; }}
                onPointerMove={e => { const p = drag.current; if (!p) return; const f = 960 / e.currentTarget.clientWidth; const dx = (e.clientX - p.x) * f, dy = (e.clientY - p.y) * f; drag.current = { x: e.clientX, y: e.clientY }; setView(v => ({ ...v, x: v.x + dx, y: v.y + dy })); }}
                onWheel={e => zoom(e.deltaY < 0 ? 1.1 : 0.9)}>
                <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
                  {nodes.map(n => { const p = at(n.parent); return <line key={n.id} x1={p?.x ?? 0} y1={p?.y ?? 0} x2={n.x} y2={n.y} className="spoke" />; })}
                  {edges.map(([a, b, rel], i) => { const x = at(a), y = at(b); return x && y ? <line key={i} x1={x.x} y1={x.y} x2={y.x} y2={y.y} className={a === sel || b === sel ? 'edge hot' : 'edge'}><title>{rel}</title></line> : null; })}
                  <g className="node me"><circle r="46" /><text dy="5">{s.name || 'Me'}</text></g>
                  {nodes.map(n => <g key={n.id} className={`node ${n.type} ${sel === n.id ? 'sel' : ''}`} transform={`translate(${n.x} ${n.y})`} tabIndex={0} role="button" aria-label={`${n.type}: ${n.label}`}
                    onClick={() => (n.type === 'hub' ? setType(n.label) : setSel(n.id))} onKeyDown={e => e.key === 'Enter' && (n.type === 'hub' ? setType(n.label) : setSel(n.id))}>
                    <circle r={n.type === 'hub' ? 40 : 14} />
                    <text dy={n.type === 'hub' ? 5 : 30}>{n.label.length > 16 ? n.label.slice(0, 15) + '…' : n.label}</text>
                  </g>)}
                </g>
              </svg>}
          </section>
          <aside className="card">
            {picked ? <>
              <span className="tag">{picked.type}</span>
              <h3>{picked.label}</h3>
              <ul>{related.map(([a, b, rel], i) => { const other = items.find(x => x.id === (a === sel ? b : a))!; return <li key={i} className="row"><button className="rowtitle" onClick={() => setSel(other.id)}>{a === sel ? rel : `${rel} ←`} · {other.label}</button></li>; })}</ul>
              {!related.length && <Empty>No links yet.</Empty>}
              <button className="primary" onClick={() => openRecord(picked)}>Open record</button>
            </> : <Empty>Select a node to see its connections.</Empty>}
          </aside>
        </div>}
    </div>
  );
}
