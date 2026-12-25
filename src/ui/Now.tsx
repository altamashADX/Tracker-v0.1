import { useData, Badge, TaskRow, Empty, Icon, type Nav } from './common';
import { today } from '../data/services';
import { commit } from '../data/store';
import { ranked } from '../domain/priority';
import { conflicts, eventsOn } from '../domain/schedule';
import { addDays, mins, nowMin, prettyDate, toMin } from '../domain/time';
import { isLive, isOpen } from '../domain/types';

export default function Now({ nav }: { nav: Nav }) {
  const { d, s } = useData();
  const t = today(), now = nowMin();
  const order = ranked(d.tasks, d.commitments, t).filter(r => !['waiting', 'blocked'].includes(r.task.status));
  const agenda = [
    ...eventsOn(d.events, t).map(e => ({ id: e.id, start: e.start, end: e.end, title: e.title, fixed: true })),
    ...d.blocks.filter(b => b.date === t).map(b => ({ id: b.id, start: b.start, end: b.end, title: d.tasks.find(x => x.id === b.taskId)?.title ?? '', fixed: false, taskId: b.taskId })),
  ].sort((a, b) => a.start.localeCompare(b.start));
  const current = agenda.find(a => 'taskId' in a && toMin(a.start) <= now && toMin(a.end) > now);
  const mission = order.find(r => !r.blocked && current && 'taskId' in current && r.task.id === current.taskId) ?? order.find(r => !r.blocked);
  const next = agenda.find(a => toMin(a.start) > now);
  const done = d.tasks.filter(x => x.completedAt && new Date(x.completedAt).toDateString() === new Date().toDateString()).length;
  const dueToday = order.filter(r => r.task.dueDate && r.task.dueDate <= t);
  const total = done + dueToday.length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const overdue = order.filter(r => r.task.dueDate && r.task.dueDate < t);
  const missed = d.blocks.filter(b => (b.date < t || (b.date === t && toMin(b.end) <= now)) && d.tasks.some(x => x.id === b.taskId && isOpen(x)));
  const review = [...new Set([...overdue.map(r => r.task.id), ...missed.map(b => b.taskId)])];
  const owed = d.commitments.filter(c => isLive(c) && (c.followUpDate ?? c.dueDate ?? '9999') <= addDays(t, 1));
  const clash = conflicts(d.events, d.blocks, t).size;
  const capacity = Math.max(0, toMin(s.workEnd) - Math.max(now, toMin(s.workStart)) - agenda.filter(a => toMin(a.end) > now).reduce((n, a) => n + toMin(a.end) - Math.max(toMin(a.start), now), 0));
  const load = dueToday.reduce((n, r) => n + (r.task.estimateMin ?? 30), 0);
  const hour = new Date().getHours();
  const reminders = d.reminders.filter(r => r.state !== 'acknowledged').slice(-3).reverse();
  const backupOld = d.tasks.length > 5 && (!s.lastBackupAt || Date.now() - Date.parse(s.lastBackupAt) > 7 * 86400000);

  return (
    <div className="now">
      <header className="hero">
        <div>
          <h1>Good {hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening'}{s.name ? `, ${s.name}` : ''}.</h1>
          <p>Here’s what matters right now.</p>
        </div>
        <time className="datechip">{new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</time>
      </header>
      <div className="grid">
        <div className="stack">
          <section className="mission">
            <span className="tag">CURRENT MISSION</span>
            {mission ? <>
              <h2>{mission.task.title}</h2>
              <p className="meta"><Badge r={mission} /> {mission.reasons.join(' · ')}</p>
              <div className="actions">
                <button className="primary" onClick={() => nav.open({ kind: 'focus', id: mission.task.id })}><Icon n="play" /> Focus {mins(mission.task.estimateMin ?? 25)}</button>
                <button onClick={() => nav.open({ kind: 'task', id: mission.task.id })}>Details</button>
                <button onClick={() => nav.open({ kind: 'recovery', id: mission.task.id })}>Defer</button>
              </div>
            </> : <>
              <h2>Nothing on your plate yet.</h2>
              <p className="meta">Try: “Send quotation tomorrow 5pm 45 min #work”</p>
              <div className="actions"><button className="primary" onClick={() => nav.open({ kind: 'capture' })}><Icon n="plus" /> Capture something</button></div>
            </>}
          </section>
          <div className="tiles">
            <section><div className="ring" style={{ ['--p' as string]: pct }}>{pct}%</div><div><b>Today’s progress</b><span>{done} of {total} done</span></div></section>
            <section><div><b>Next up</b><span>{next ? `${next.title} · ${next.start}` : 'Nothing scheduled'}</span></div></section>
            <section className={load > capacity ? 'warn' : ''}><div><b>Time left</b><span>{mins(capacity)} free · {mins(load)} due{load > capacity ? ' · Overloaded' : ''}</span></div></section>
          </div>
          {(review.length > 0 || owed.length > 0 || clash > 0 || reminders.length > 0 || backupOld) && <section className="card">
            <h3>Attention</h3>
            <ul>
              {reminders.map(r => <li key={r.id} className="row"><span className="rowtitle">⏰ {r.title}</span><button onClick={() => nav.run(commit('Acknowledged reminder', [{ c: 'reminders', put: { ...r, state: 'acknowledged' } as never }], { undoable: false }))}>OK</button></li>)}
              {clash > 0 && <li className="row"><span className="rowtitle">⚠ Overlapping items in today’s schedule</span><button onClick={() => nav.go('flow')}>Fix</button></li>}
              {review.slice(0, 4).map(id => <li key={id} className="row"><span className="rowtitle">↻ Unfinished: {d.tasks.find(x => x.id === id)?.title}</span><button onClick={() => nav.open({ kind: 'recovery', id })}>Review</button></li>)}
              {owed.map(c => <li key={c.id} className="row"><span className="rowtitle">⚡ {c.title} · {prettyDate(c.followUpDate ?? c.dueDate!, t)}</span><button onClick={() => nav.open({ kind: 'commitment', id: c.id })}>Open</button></li>)}
              {backupOld && <li className="row"><span className="rowtitle">💾 Your last backup is more than a week old</span><button onClick={() => nav.go('settings')}>Back up</button></li>}
            </ul>
          </section>}
        </div>
        <section className="card today">
          <header><div><h3>Today</h3><small>{order.length} open</small></div><button className="ghost" aria-label="Capture task" onClick={() => nav.open({ kind: 'capture' })}><Icon n="plus" /></button></header>
          {order.length ? <ul>{order.slice(0, 7).map(r => <TaskRow key={r.task.id} task={r.task} priority={r} blocked={r.blocked} nav={nav} />)}</ul> : <Empty>No open tasks. Press Ctrl+K to add one.</Empty>}
          {order.length > 7 && <button className="link" onClick={() => nav.go('library')}>All {order.length} tasks →</button>}
        </section>
      </div>
      <section className="card">
        <header><h3>Today’s flow</h3><button className="outline" onClick={() => nav.open({ kind: 'plan', from: now >= toMin(s.workEnd) ? addDays(t, 1) : t, days: 1 })}>Auto Plan</button></header>
        {agenda.length ? <div className="ribbon">{agenda.map(a => <button key={a.id} className={a.fixed ? 'chip fixed' : 'chip'} onClick={() => nav.go('flow')}><time>{a.start}</time>{a.title}</button>)}</div> : <Empty>No time planned yet. Auto Plan proposes a schedule for you to approve.</Empty>}
      </section>
    </div>
  );
}
