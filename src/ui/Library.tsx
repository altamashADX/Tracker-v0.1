import { useState, type FormEvent } from 'react';
import { useData, TaskRow, Empty, type Nav } from './common';
import { patch, remove, today } from '../data/services';
import { commit, rec, uid } from '../data/store';
import { ranked } from '../domain/priority';
import { addDays, fromKey } from '../domain/time';
import { isOpen, isLive, type Commitment, type Contact, type Goal, type Habit, type Note, type Project, type MemoryItem } from '../domain/types';

const TABS = ['Tasks', 'Projects', 'Commitments', 'Goals', 'Habits', 'Notes', 'People', 'Memory', 'History'];
const values = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; e.currentTarget.reset(); return f; };

export default function Library({ nav }: { nav: Nav }) {
  const { d } = useData();
  const [tab, setTab] = useState('Tasks');
  const [q, setQ] = useState('');
  const t = today();
  const match = (x: string) => x.toLowerCase().includes(q.toLowerCase());
  const del = (c: Parameters<typeof remove>[0], id: string) => <button className="ghost" aria-label="Delete" onClick={() => confirm('Delete this record?') && nav.run(remove(c, id), 'Deleted. Ctrl+Z to undo')}>✕</button>;
  const add = (label: string, placeholder: string, make: (v: string) => Promise<unknown>) => (
    <form className="inline" onSubmit={e => { const f = values(e); if (f.v.trim()) nav.run(make(f.v.trim()), `${label} added`); }}>
      <input name="v" placeholder={placeholder} aria-label={placeholder} required /><button className="primary">Add {label.toLowerCase()}</button>
    </form>
  );

  return (
    <div>
      <header className="viewhead"><div><h1>Library</h1><p>Every record, searchable.</p></div><input placeholder="Search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search library" /></header>
      <div className="seg wrap" role="group" aria-label="Record type">{TABS.map(x => <button key={x} aria-pressed={tab === x} onClick={() => setTab(x)}>{x}</button>)}</div>
      <section className="card">
        {tab === 'Tasks' && <>
          <button className="primary" onClick={() => nav.open({ kind: 'capture' })}>New task</button>
          <ul>{ranked(d.tasks, d.commitments, t).filter(r => match(r.task.title + (r.task.notes ?? ''))).map(r => <TaskRow key={r.task.id} task={r.task} priority={r} blocked={r.blocked} nav={nav} />)}</ul>
          <details><summary>Completed and closed ({d.tasks.filter(x => !isOpen(x)).length})</summary><ul>{d.tasks.filter(x => !isOpen(x) && match(x.title)).slice(-100).reverse().map(x => <TaskRow key={x.id} task={x} nav={nav} />)}</ul></details>
        </>}
        {tab === 'Projects' && <>
          {add('Project', 'Project name', name => commit('Added project', [{ c: 'projects', put: rec<Project>({ name }) }]))}
          {d.projects.filter(p => match(p.name)).map(p => <div key={p.id} className="group">
            <div className="row"><h3 className="rowtitle">{p.name}</h3>
              <select value={p.goalId ?? ''} aria-label={`Goal for ${p.name}`} onChange={e => nav.run(patch('projects', p.id, { goalId: e.target.value || undefined }, 'Linked project'))}><option value="">No goal</option>{d.goals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select>{del('projects', p.id)}</div>
            <ul>{d.tasks.filter(x => x.projectId === p.id && isOpen(x)).map(x => <TaskRow key={x.id} task={x} nav={nav} />)}</ul>
          </div>)}
        </>}
        {tab === 'Commitments' && <>
          {add('Commitment', 'What did you promise, or what are you waiting for?', title => commit('Added commitment', [{ c: 'commitments', put: rec<Commitment>({ title, status: 'open', direction: 'i_owe', history: [] }) }]))}
          <ul>{d.commitments.filter(c => match(c.title)).sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || (a.followUpDate ?? '9').localeCompare(b.followUpDate ?? '9')).map(c => <li key={c.id} className="row">
            <button className="rowtitle" onClick={() => nav.open({ kind: 'commitment', id: c.id })}><span className={isLive(c) ? '' : 'done'}>{c.title}</span><small>{[c.status, d.contacts.find(x => x.id === c.contactId)?.name, c.followUpDate && `follow up ${c.followUpDate}`].filter(Boolean).join(' · ')}</small></button></li>)}</ul>
        </>}
        {tab === 'Goals' && <>
          {add('Goal', 'Goal', title => commit('Added goal', [{ c: 'goals', put: rec<Goal>({ title, milestones: [] }) }]))}
          {d.goals.filter(g => match(g.title)).map(g => <div key={g.id} className="group">
            <div className="row"><h3 className="rowtitle">{g.title}<small>{g.milestones.filter(m => m.done).length}/{g.milestones.length} milestones · {d.tasks.filter(x => x.goalId === g.id && isOpen(x)).length} open tasks</small></h3>
              <input type="date" value={g.targetDate ?? ''} aria-label="Target date" onChange={e => nav.run(patch('goals', g.id, { targetDate: e.target.value || undefined }, 'Set target date'))} />{del('goals', g.id)}</div>
            <ul>{g.milestones.map(m => <li key={m.id} className="row"><input type="checkbox" checked={m.done} aria-label={m.title} onChange={() => nav.run(patch('goals', g.id, { milestones: g.milestones.map(x => x.id === m.id ? { ...x, done: !x.done } : x) }, 'Updated milestone'))} /><span className="rowtitle">{m.title}</span></li>)}</ul>
            {add('Milestone', 'Next milestone', title => patch('goals', g.id, { milestones: [...g.milestones, { id: uid(), title, done: false }] }, 'Added milestone'))}
          </div>)}
        </>}
        {tab === 'Habits' && <>
          {add('Habit', 'Habit, e.g. Revise for 30 minutes', title => commit('Added habit', [{ c: 'habits', put: rec<Habit>({ title, days: [] }) }]))}
          <ul>{d.habits.filter(h => match(h.title)).map(h => <li key={h.id} className="row"><span className="rowtitle">{h.title}<small>{h.days.filter(x => x > addDays(t, -30)).length} of last 30 days</small></span>
            {Array.from({ length: 7 }, (_, i) => addDays(t, i - 6)).map(day => <button key={day} className="habit" aria-pressed={h.days.includes(day)} aria-label={`${h.title} on ${day}`} onClick={() => nav.run(patch('habits', h.id, { days: h.days.includes(day) ? h.days.filter(x => x !== day) : [...h.days, day] }, 'Updated habit'))}>{fromKey(day).toLocaleDateString(undefined, { weekday: 'narrow' })}</button>)}
            {del('habits', h.id)}</li>)}</ul>
        </>}
        {tab === 'Notes' && <>
          <form className="form" onSubmit={e => { const f = values(e); nav.run(commit('Added a note', [{ c: 'notes', put: rec<Note>({ title: f.title, body: f.body, kind: f.kind as Note['kind'], projectId: f.projectId || undefined }) }]), 'Saved'); }}>
            <div className="two"><label>Title<input name="title" required /></label><label>Type<select name="kind"><option value="note">Note</option><option value="decision">Decision</option></select></label></div>
            <label>Text<textarea name="body" rows={3} /></label>
            <label>Project<select name="projectId"><option value="">None</option>{d.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <button className="primary">Save note</button>
          </form>
          {d.notes.filter(n => match(n.title + n.body)).reverse().map(n => <article key={n.id} className="group"><div className="row"><h3 className="rowtitle">{n.title}<small>{n.kind} · {n.createdAt.slice(0, 10)}</small></h3>{del('notes', n.id)}</div><p className="pre">{n.body}</p></article>)}
        </>}
        {tab === 'People' && <>
          {add('Person', 'Name', name => commit('Added contact', [{ c: 'contacts', put: rec<Contact>({ name }) }]))}
          <ul>{d.contacts.filter(c => match(c.name)).map(c => <li key={c.id} className="row"><span className="rowtitle">{c.name}<small>{d.commitments.filter(x => x.contactId === c.id && isLive(x)).length} open commitments{c.note ? ` · ${c.note}` : ''}</small></span><button onClick={() => { const note = prompt('Note', c.note ?? ''); if (note !== null) nav.run(patch('contacts', c.id, { note }, 'Edited contact')); }}>Note</button>{del('contacts', c.id)}</li>)}</ul>
        </>}
        {tab === 'Memory' && <>
          <p className="meta">What Tracker remembers. Only things you add here or say with “remember that …”.</p>
          {add('Memory', 'A fact to remember', text => commit('Added memory', [{ c: 'memory', put: rec<MemoryItem>({ text, confirmed: true }) }]))}
          <ul>{d.memory.filter(m => match(m.text)).map(m => <li key={m.id} className="row"><span className="rowtitle">{m.text}<small>{m.conversationId ? 'From a conversation' : 'Added by you'} · {m.createdAt.slice(0, 10)}</small></span><button onClick={() => { const text = prompt('Edit memory', m.text); if (text?.trim()) nav.run(patch('memory', m.id, { text }, 'Edited memory')); }}>Edit</button>{del('memory', m.id)}</li>)}</ul>
        </>}
        {tab === 'History' && <ul>{[...d.audit].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).filter(a => match(a.action)).slice(0, 100).map(a => <li key={a.id} className="row"><time>{new Date(a.createdAt).toLocaleString()}</time><span className="rowtitle">{a.action}</span><span className="badge">{a.actor}</span></li>)}</ul>}
        {tab !== 'Tasks' && tab !== 'History' && !({ Projects: d.projects, Commitments: d.commitments, Goals: d.goals, Habits: d.habits, Notes: d.notes, People: d.contacts, Memory: d.memory } as Record<string, unknown[]>)[tab].length && <Empty>Nothing here yet.</Empty>}
      </section>
    </div>
  );
}
