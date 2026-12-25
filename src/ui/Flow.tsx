import { useState } from 'react';
import { useData, Empty, Icon, TaskRow, type Nav } from './common';
import { patch, remove, today } from '../data/services';
import { commit, rec } from '../data/store';
import { conflicts, eventsOn, DEFAULT_ESTIMATE } from '../domain/schedule';
import { ranked } from '../domain/priority';
import { addDays, addMonths, fromKey, mins, toMin, toTime, weekday, prettyDate } from '../domain/time';
import type { Block, CalendarEvent } from '../domain/types';

const PX = 1.1; // pixels per minute
type View = 'day' | 'week' | 'month' | 'agenda';

export default function Flow({ nav }: { nav: Nav }) {
  const { d, s } = useData();
  const [view, setView] = useState<View>('day');
  const [date, setDate] = useState(today());
  const [sel, setSel] = useState<string>();
  const monday = addDays(date, -((weekday(date) + 6) % 7));
  const step = (n: number) => setDate(view === 'month' ? addMonths(date, n) : addDays(date, view === 'week' ? 7 * n : n));
  const first = Math.min(toMin(s.workStart), ...d.blocks.map(b => toMin(b.start)), ...d.events.map(e => toMin(e.start)));
  const lo = Math.floor(first / 60) * 60;
  const hi = Math.min(1440, Math.ceil(Math.max(toMin(s.workEnd), ...d.blocks.map(b => toMin(b.end)), ...d.events.map(e => toMin(e.end))) / 60) * 60);
  const title = (b: Block) => d.tasks.find(t => t.id === b.taskId)?.title ?? '';
  const block = d.blocks.find(b => b.id === sel), event = d.events.find(e => e.id === sel);
  const scheduled = new Set(d.blocks.filter(b => b.date >= today()).map(b => b.taskId));
  const unscheduled = ranked(d.tasks, d.commitments, today()).filter(r => !scheduled.has(r.task.id));

  const place = (taskId: string, day: string, start: number) => {
    const len = d.tasks.find(t => t.id === taskId)?.estimateMin ?? DEFAULT_ESTIMATE;
    const from = Math.min(start, 1439 - len);
    nav.run(commit('Scheduled a task', [{ c: 'blocks', put: rec<Block>({ taskId, date: day, start: toTime(from), end: toTime(from + len), locked: true }) }]), 'Scheduled and locked');
  };
  const move = (id: string, day: string, start: number) => {
    const b = d.blocks.find(x => x.id === id);
    if (!b) return;
    const len = toMin(b.end) - toMin(b.start), from = Math.max(0, Math.min(start, 1439 - len));
    nav.run(patch('blocks', id, { date: day, start: toTime(from), end: toTime(from + len), locked: true }, 'Moved a block'), 'Moved and locked');
  };
  const resize = (b: Block, by: number) => {
    const end = Math.min(1439, Math.max(toMin(b.start) + 15, toMin(b.end) + by));
    nav.run(patch('blocks', b.id, { end: toTime(end), locked: true }, 'Resized a block'));
  };

  const column = (day: string) => {
    const bad = conflicts(d.events, d.blocks, day);
    const items = [...eventsOn(d.events, day).map(e => ({ ...e, kind: 'event' as const, label: e.title })), ...d.blocks.filter(b => b.date === day).map(b => ({ ...b, kind: 'block' as const, label: title(b) }))];
    return (
      <div key={day} className="column" style={{ height: (hi - lo) * PX }}
        onDragOver={e => e.preventDefault()}
        onDrop={e => {
          e.preventDefault();
          const start = lo + Math.round((e.clientY - e.currentTarget.getBoundingClientRect().top) / PX / 15) * 15;
          const [kind, id] = e.dataTransfer.getData('text').split(':');
          if (kind === 'block') move(id, day, start);
          if (kind === 'task') place(id, day, start);
        }}>
        {items.map(it => (
          <button key={it.id} draggable={it.kind === 'block'} onDragStart={e => e.dataTransfer.setData('text', `block:${it.id}`)} onClick={() => setSel(it.id)}
            className={`slot ${it.kind} ${bad.has(it.id) ? 'clash' : ''} ${sel === it.id ? 'sel' : ''}`}
            style={{ top: (toMin(it.start) - lo) * PX, height: Math.max(22, (toMin(it.end) - toMin(it.start)) * PX - 2) }}>
            <b>{it.kind === 'event' || it.locked ? <Icon n="lock" /> : null}{it.label}</b>
            <time>{it.start}–{it.end}{bad.has(it.id) ? ' · Conflict' : ''}{it.kind === 'event' ? ' · Fixed' : it.locked ? ' · Locked' : ' · Flexible'}</time>
          </button>
        ))}
      </div>
    );
  };

  const addEvent = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (f.start >= f.end) return nav.toast('End time must be after start time');
    nav.run(commit('Added a fixed event', [{ c: 'events', put: rec<CalendarEvent>({ title: f.title, date: f.date, start: f.start, end: f.end, repeat: (f.repeat || undefined) as CalendarEvent['repeat'] }) }]), 'Event added');
    e.currentTarget.reset();
  };

  const dayItems = (day: string) => [...eventsOn(d.events, day).map(e => ({ id: e.id, start: e.start, label: e.title })), ...d.blocks.filter(b => b.date === day).map(b => ({ id: b.id, start: b.start, label: title(b) }))].sort((a, b) => a.start.localeCompare(b.start));
  const hours = Array.from({ length: (hi - lo) / 60 }, (_, i) => lo + i * 60);
  const days = view === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(monday, i)) : [date];
  const monthStart = date.slice(0, 8) + '01';
  const gridStart = addDays(monthStart, -((weekday(monthStart) + 6) % 7));

  return (
    <div>
      <header className="viewhead">
        <div><h1>Flow</h1><p>Your time, organised.</p></div>
        <div className="actions">
          <div className="seg" role="group" aria-label="Calendar view">{(['day', 'week', 'month', 'agenda'] as View[]).map(v => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{v}</button>)}</div>
          <button onClick={() => step(-1)} aria-label="Previous">‹</button>
          <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} aria-label="Date" />
          <button onClick={() => step(1)} aria-label="Next">›</button>
          <button className="primary" onClick={() => nav.open({ kind: 'plan', from: date < today() ? today() : date, days: view === 'week' ? 7 : 1 })}>Auto Plan</button>
        </div>
      </header>
      <div className="flowgrid">
        <section className="card scroll">
          {(view === 'day' || view === 'week') && <div className="timeline">
            <div className="hours">{view === 'week' && <div className="colhead">&nbsp;</div>}{hours.map(h => <div key={h} style={{ height: 60 * PX }}><time>{toTime(h)}</time></div>)}</div>
            {days.map(day => <div key={day} className="daywrap">{view === 'week' && <button className="colhead" onClick={() => { setDate(day); setView('day'); }}>{fromKey(day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}</button>}{column(day)}</div>)}
          </div>}
          {view === 'month' && <div className="month">{Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)).map(day => (
            <button key={day} className={`${day.slice(0, 7) !== date.slice(0, 7) ? 'dim' : ''} ${day === today() ? 'today' : ''}`} onClick={() => { setDate(day); setView('day'); }}>
              <b>{Number(day.slice(8))}</b>{dayItems(day).slice(0, 3).map(x => <span key={x.id}>{x.label}</span>)}
              {d.tasks.some(t => t.dueDate === day && t.status !== 'completed') && <em>● deadline</em>}
            </button>))}</div>}
          {view === 'agenda' && <div>{Array.from({ length: 14 }, (_, i) => addDays(date, i)).map(day => {
            const items = dayItems(day), due = d.tasks.filter(t => t.dueDate === day && t.status !== 'completed');
            return items.length || due.length ? <div key={day}><h3>{prettyDate(day)}</h3><ul>{items.map(x => <li key={x.id} className="row"><time>{x.start}</time><button className="rowtitle" onClick={() => setSel(x.id)}>{x.label}</button></li>)}{due.map(t => <TaskRow key={t.id} task={t} nav={nav} />)}</ul></div> : null;
          })}<Empty>Showing the next 14 days.</Empty></div>}
        </section>
        <aside className="stack">
          {(block || event) && <section className="card" aria-live="polite">
            <h3>{block ? title(block) : event!.title}</h3>
            {block ? <>
              <p className="meta">{block.date} · {block.start}–{block.end}</p>
              <div className="actions">
                <button onClick={() => move(block.id, block.date, toMin(block.start) - 15)}>↑ 15m</button>
                <button onClick={() => move(block.id, block.date, toMin(block.start) + 15)}>↓ 15m</button>
                <button onClick={() => move(block.id, addDays(block.date, 1), toMin(block.start))}>Next day</button>
                <button onClick={() => resize(block, -15)}>Shorter</button>
                <button onClick={() => resize(block, 15)}>Longer</button>
                <button onClick={() => nav.run(patch('blocks', block.id, { locked: !block.locked }, 'Changed lock'))}>{block.locked ? 'Unlock' : 'Lock'}</button>
                <button onClick={() => nav.open({ kind: 'task', id: block.taskId })}>Task</button>
                <button onClick={() => nav.run(remove('blocks', block.id), 'Removed from schedule')}>Unschedule</button>
              </div>
            </> : <>
              <p className="meta">Fixed event · {event!.start}–{event!.end}{event!.repeat ? ` · repeats ${event!.repeat} from ${event!.date}` : ''}. The planner never moves it.</p>
              <button className="danger" onClick={() => confirm(event!.repeat ? 'Delete the whole repeating series?' : 'Delete this event?') && nav.run(remove('events', event!.id), 'Event deleted')}>Delete event</button>
            </>}
          </section>}
          <section className="card">
            <h3>Unscheduled <small>({unscheduled.length})</small></h3>
            <p className="meta">Drag onto the timeline, or press Place.</p>
            <ul>{unscheduled.slice(0, 12).map(r => <li key={r.task.id} className="row" draggable onDragStart={e => e.dataTransfer.setData('text', `task:${r.task.id}`)}>
              <button className="rowtitle" onClick={() => nav.open({ kind: 'task', id: r.task.id })}>{r.task.title}<small>{mins(r.task.estimateMin ?? DEFAULT_ESTIMATE)}{r.task.estimateMin ? '' : ' (estimate)'}</small></button>
              <button onClick={() => { const t = prompt(`Start time on ${date} (HH:MM)`, s.workStart); if (t && /^([01]?\d|2[0-3]):[0-5]\d$/.test(t)) place(r.task.id, date, toMin(t)); }}>Place</button>
            </li>)}</ul>
          </section>
          <form className="card form" onSubmit={addEvent}>
            <h3>Add fixed event</h3>
            <label>Title<input name="title" required /></label>
            <label>Date<input name="date" type="date" defaultValue={date} key={date} required /></label>
            <div className="two"><label>From<input name="start" type="time" required /></label><label>To<input name="end" type="time" required /></label></div>
            <label>Repeat<select name="repeat"><option value="">Never</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>
            <button className="primary">Add event</button>
          </form>
        </aside>
      </div>
    </div>
  );
}
