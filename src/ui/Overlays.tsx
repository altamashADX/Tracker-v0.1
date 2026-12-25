import { useEffect, useMemo, useState } from 'react';
import { useData, Modal, TaskRow, Empty, Icon, type Nav, type Overlay } from './common';
import { applyPlan, attach, completeTask, newTask, patch, proposePlan, remove, saveCapture, today } from '../data/services';
import { commit, rec, find } from '../data/store';
import { parseCapture } from '../domain/parse';
import { priorityOf } from '../domain/priority';
import { addDays, mins, prettyDate } from '../domain/time';
import { isOpen, type Attachment, type Commitment, type Session, type Task, type Priority } from '../domain/types';

export default function Overlays({ overlay, nav }: { overlay: Overlay; nav: Nav }) {
  if (!overlay) return null;
  const close = () => nav.open(null);
  switch (overlay.kind) {
    case 'capture': return <Capture nav={nav} initial={overlay.text} close={close} />;
    case 'task': return <TaskEditor key={overlay.id} id={overlay.id} nav={nav} close={close} />;
    case 'plan': return <PlanDiff from={overlay.from} days={overlay.days} nav={nav} close={close} />;
    case 'focus': return <Focus id={overlay.id} nav={nav} close={close} />;
    case 'recovery': return <Recovery id={overlay.id} nav={nav} close={close} />;
    case 'commitment': return <CommitmentEditor id={overlay.id} nav={nav} close={close} />;
    case 'inbox': return <Inbox nav={nav} close={close} />;
  }
}
type P = { nav: Nav; close: () => void };

function Capture({ nav, close, initial = '' }: P & { initial?: string }) {
  const { d } = useData();
  const [text, setText] = useState(initial);
  const p = text.trim() ? parseCapture(text) : undefined;
  const q = text.trim().toLowerCase();
  const hits = q.length > 1 ? d.tasks.filter(t => isOpen(t) && t.title.toLowerCase().includes(q)).slice(0, 5) : [];
  const save = () => { if (p) { nav.run(saveCapture(p, text), 'Saved. Ctrl+Z to undo'); close(); } };
  return (
    <Modal title="Capture or search" onClose={close}>
      <form onSubmit={e => { e.preventDefault(); save(); }}>
        <input autoFocus className="big" value={text} onChange={e => setText(e.target.value)} placeholder="e.g. Call supplier tomorrow 4pm 15 min #work" aria-label="Capture text" />
        {p && <div className="preview" aria-live="polite">
          <span className="tag">{p.kind}</span> <b>{p.title}</b>
          <p className="meta">{[p.dueDate ? `${prettyDate(p.dueDate, today())} (${p.dueDate})` : 'No date', p.dueTime && (p.endTime ? `${p.dueTime}–${p.endTime}` : p.dueTime), p.estimateMin && mins(p.estimateMin), p.priority !== undefined && `P${p.priority}`, p.repeat && `repeats ${p.repeat}`, p.project && `project: ${p.project}`, p.contact && `person: ${p.contact}`].filter(Boolean).join(' · ')}</p>
          {p.questions.map(x => <p key={x} className="error">{x}</p>)}
        </div>}
        <div className="actions"><button className="primary" disabled={!p}>Save ↵</button><button type="button" onClick={() => { close(); nav.go('assistant'); }}>Ask assistant</button></div>
      </form>
      {hits.length > 0 && <><h3>Existing</h3><ul>{hits.map(t => <TaskRow key={t.id} task={t} nav={nav} />)}</ul></>}
    </Modal>
  );
}

function TaskEditor({ id, nav, close }: P & { id: string }) {
  const { d } = useData();
  const task = d.tasks.find(t => t.id === id);
  const [f, setF] = useState<Task | undefined>(task);
  if (!task || !f) return null;
  const r = priorityOf(task, d.tasks, d.commitments, today());
  const set = <K extends keyof Task>(k: K, v: Task[K]) => setF({ ...f, [k]: v });
  const reaches = (from: string, seen = new Set<string>()): boolean => from === id || (!seen.has(from) && !!seen.add(from) && !!d.tasks.find(t => t.id === from)?.dependsOn.some(x => reaches(x, seen)));
  const subs = d.tasks.filter(t => t.parentId === id);
  const files = d.attachments.filter(a => a.taskId === id);
  const openFile = (a: Attachment) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([a.data], { type: 'application/octet-stream' }));
    link.download = a.name; link.click();
  };
  const save = () => { if (!f.title.trim()) return nav.toast('A task needs a title'); const completing = f.status === 'completed' && task.status !== 'completed';
    nav.run(patch('tasks', id, completing ? { ...f, status: task.status } : f, `Edited "${f.title}"`).then(() => completing ? completeTask(id) : undefined), 'Saved'); close(); };
  return (
    <Modal title="Task" onClose={close}>
      <div className="form">
        <label>Title<input value={f.title} onChange={e => set('title', e.target.value)} /></label>
        <p className="meta">Suggested priority P{r.level}: {r.reasons.join(' · ')}</p>
        <div className="two">
          <label>Status<select value={f.status} onChange={e => set('status', e.target.value as Task['status'])}>{['inbox', 'ready', 'scheduled', 'in_progress', 'waiting', 'blocked', 'completed', 'cancelled', 'archived'].map(x => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</select></label>
          <label>Priority<select value={f.priorityOverride ?? ''} onChange={e => set('priorityOverride', e.target.value === '' ? undefined : Number(e.target.value) as Priority)}><option value="">Automatic</option>{[0, 1, 2, 3, 4].map(x => <option key={x} value={x}>P{x}</option>)}</select></label>
          <label>Due date<input type="date" value={f.dueDate ?? ''} onChange={e => set('dueDate', e.target.value || undefined)} /></label>
          <label>Due time<input type="time" value={f.dueTime ?? ''} onChange={e => set('dueTime', e.target.value || undefined)} /></label>
          <label>Start date<input type="date" value={f.startDate ?? ''} onChange={e => set('startDate', e.target.value || undefined)} /></label>
          <label>Estimate (min)<input type="number" min={5} step={5} value={f.estimateMin ?? ''} onChange={e => set('estimateMin', e.target.value ? Number(e.target.value) : undefined)} /></label>
          <label>Importance<select value={f.importance ?? ''} onChange={e => set('importance', e.target.value ? Number(e.target.value) as 1 | 2 | 3 : undefined)}><option value="">Not set</option><option value="1">Low</option><option value="2">Normal</option><option value="3">High</option></select></label>
          <label>Repeat<select value={f.repeat ?? ''} onChange={e => set('repeat', (e.target.value || undefined) as Task['repeat'])}><option value="">Never</option><option>daily</option><option>weekly</option><option>monthly</option></select></label>
          <label>Project<select value={f.projectId ?? ''} onChange={e => set('projectId', e.target.value || undefined)}><option value="">None</option>{d.projects.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>Goal<select value={f.goalId ?? ''} onChange={e => set('goalId', e.target.value || undefined)}><option value="">None</option>{d.goals.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
        </div>
        <label>Depends on<select value="" onChange={e => e.target.value && set('dependsOn', [...f.dependsOn, e.target.value])}><option value="">Add a prerequisite…</option>{d.tasks.filter(t => isOpen(t) && t.id !== id && !f.dependsOn.includes(t.id) && !reaches(t.id)).map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></label>
        <div className="actions">{f.dependsOn.map(x => <button key={x} onClick={() => set('dependsOn', f.dependsOn.filter(y => y !== x))}>{d.tasks.find(t => t.id === x)?.title} ✕</button>)}</div>
        <label>Notes<textarea rows={3} value={f.notes ?? ''} onChange={e => set('notes', e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={!!f.private} onChange={e => set('private', e.target.checked)} /> Private: never send to a cloud AI</label>
        {task.sourceText && <p className="meta">Captured as: “{task.sourceText}”</p>}
        <h3>Subtasks</h3>
        <ul>{subs.map(t => <TaskRow key={t.id} task={t} nav={nav} />)}</ul>
        <input placeholder="Add a subtask and press Enter" aria-label="New subtask" onKeyDown={e => { const v = e.currentTarget.value.trim(); if (e.key === 'Enter' && v) { nav.run(commit('Added subtask', [{ c: 'tasks', put: newTask({ title: v, parentId: id, projectId: task.projectId }) }])); e.currentTarget.value = ''; } }} />
        <h3>Attachments</h3>
        <ul>{files.map(a => <li key={a.id} className="row"><button className="rowtitle" onClick={() => openFile(a)}>{a.name}<small>{(a.size / 1024).toFixed(0)} KB · download</small></button><button className="ghost" aria-label={`Remove ${a.name}`} onClick={() => nav.run(remove('attachments', a.id))}>✕</button></li>)}</ul>
        <input type="file" aria-label="Attach a file" onChange={e => { const file = e.target.files?.[0]; if (file) nav.run(attach(id, file), 'Attached'); e.target.value = ''; }} />
        <div className="actions">
          <button className="primary" onClick={save}>Save</button>
          {isOpen(task) && <button onClick={() => nav.open({ kind: 'focus', id })}>Focus</button>}
          <button className="danger" onClick={() => { if (confirm('Delete this task permanently?')) { nav.run(remove('tasks', id), 'Deleted. Ctrl+Z to undo'); close(); } }}>Delete</button>
        </div>
      </div>
    </Modal>
  );
}

function PlanDiff({ from, days, nav, close }: P & { from: string; days: number }) {
  const [n, setN] = useState(0);
  const plan = useMemo(() => proposePlan(from, days), [from, days, n]);
  const { d } = useData();
  const name = (id: string) => d.tasks.find(t => t.id === id)?.title ?? 'Task';
  const lastDay = addDays(from, days - 1);
  const current = d.blocks.filter(b => b.date >= from && b.date <= lastDay).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const kept = current.filter(b => !plan.removed.some(r => r.id === b.id));
  const label = (taskId: string, date: string, start: string) => {
    const old = plan.removed.find(b => b.taskId === taskId);
    return !old ? 'New' : old.date === date && old.start === start ? 'Same' : `Moved from ${old.date === date ? old.start : `${old.date} ${old.start}`}`;
  };
  return (
    <Modal title="Plan Diff" onClose={close} wide>
      <p className="meta">Proposal for {prettyDate(from)}{days > 1 ? ` + ${days - 1} days` : ''}. Fixed events and locked blocks do not move.</p>
      <div className="two diff">
        <section><h3>Current plan</h3>{current.length ? <ul>{current.map(b => <li key={b.id} className="row"><time>{days > 1 && `${b.date.slice(5)} `}{b.start}</time><span className="rowtitle">{name(b.taskId)}<small>{b.locked ? 'Locked, stays' : plan.removed.includes(b) ? '' : 'Stays'}</small></span></li>)}</ul> : <Empty>Nothing scheduled.</Empty>}</section>
        <section><h3>Proposed plan</h3><ul>
          {kept.map(b => <li key={b.id} className="row"><time>{days > 1 && `${b.date.slice(5)} `}{b.start}</time><span className="rowtitle">{name(b.taskId)}<small>Kept</small></span></li>)}
          {plan.placements.map(x => <li key={x.taskId} className="row"><time>{days > 1 && `${x.date.slice(5)} `}{x.start}</time><span className="rowtitle">{name(x.taskId)}<small>{label(x.taskId, x.date, x.start)} · {x.reason}{x.estimated ? ' · 30 min assumed' : ''}</small></span></li>)}
        </ul>{!plan.placements.length && !kept.length && <Empty>Nothing to place. Check your working days and hours in Settings.</Empty>}</section>
      </div>
      {plan.unscheduled.length > 0 && <><h3>Left unscheduled</h3><ul>{plan.unscheduled.map(u => <li key={u.taskId} className="row"><span className="rowtitle">{name(u.taskId)}<small>{u.reason}</small></span></li>)}</ul></>}
      {plan.warnings.map(w => <p key={w} className="error">{w}</p>)}
      <div className="actions">
        <button className="primary" disabled={!plan.placements.length && !plan.removed.length} onClick={() => applyPlan(plan).then(() => { nav.toast('Plan applied. Ctrl+Z to undo'); close(); }, e => { nav.toast(e.message); setN(n + 1); })}>✓ Apply plan</button>
        <button onClick={close}>Keep current</button>
      </div>
    </Modal>
  );
}

function Focus({ id, nav, close }: P & { id: string }) {
  const { d } = useData();
  const task = d.tasks.find(t => t.id === id);
  const length = (task?.estimateMin ?? 25) * 60;
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(true);
  const [pauses, setPauses] = useState(0);
  const [started] = useState(() => new Date().toISOString());
  useEffect(() => {
    if (!running) return;
    let last = Date.now();
    const timer = setInterval(() => { const now = Date.now(); setElapsed(e => e + (now - last) / 1000); last = now; }, 500);
    return () => clearInterval(timer);
  }, [running]);
  if (!task) return null;
  const left = Math.max(0, Math.round(length - elapsed));
  const finish = async (complete: boolean) => {
    if (elapsed >= 10) await commit('Focus session', [{ c: 'sessions', put: rec<Session>({ taskId: id, date: today(), startedAt: started, seconds: Math.round(elapsed), interruptions: pauses }) }]);
    if (complete) await completeTask(id);
    close();
  };
  const subs = d.tasks.filter(t => t.parentId === id);
  return (
    <Modal title="Focus Cocoon" onClose={() => nav.run(finish(false))} wide>
      <div className="focus">
        <div>
          <div className="timer" role="timer">{String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</div>
          <h2>{task.title}</h2>
          {task.notes && <p className="pre">{task.notes}</p>}
          {!left && <p className="tag">Time is up. Finish, or keep going.</p>}
          <div className="actions">
            <button className="primary" onClick={() => { if (running) setPauses(pauses + 1); setRunning(!running); }}><Icon n={running ? 'pause' : 'play'} /> {running ? 'Pause' : 'Resume'}</button>
            <button onClick={() => nav.run(finish(true), 'Completed')}>Complete task</button>
            <button onClick={() => nav.run(finish(false), 'Session saved')}>Exit</button>
          </div>
        </div>
        {(subs.length > 0 || d.attachments.some(a => a.taskId === id)) && <section><h3>Checklist</h3><ul>{subs.map(t => <TaskRow key={t.id} task={t} nav={nav} />)}</ul>{d.attachments.filter(a => a.taskId === id).map(a => <p key={a.id}>📎 {a.name}</p>)}</section>}
      </div>
    </Modal>
  );
}

function Recovery({ id, nav, close }: P & { id: string }) {
  const { d } = useData();
  const task = d.tasks.find(t => t.id === id);
  const [date, setDate] = useState(addDays(today(), 1));
  const [parts, setParts] = useState('');
  if (!task) return null;
  const owed = d.commitments.some(c => c.taskId === id);
  const unplan = () => d.blocks.filter(b => b.taskId === id && b.date <= today()).map(b => ({ c: 'blocks' as const, del: b.id }));
  const done = (p: Promise<unknown>, m: string) => { nav.run(p, m); close(); };
  const split = () => {
    const steps = parts.split('\n').map(x => x.trim()).filter(Boolean).map(title => newTask({ title, parentId: id, projectId: task.projectId, dueDate: task.dueDate }));
    // The original stays open and is blocked until its steps are done.
    done(commit(`Split "${task.title}"`, [...unplan(), ...steps.map(put => ({ c: 'tasks' as const, put })), { c: 'tasks', put: { ...task, status: 'ready', dependsOn: [...task.dependsOn, ...steps.map(x => x.id)] } as Task }]), 'Split into steps');
  };
  return (
    <Modal title="Recovery Loop" onClose={close}>
      <h3>{task.title}</h3>
      <div className="form">
        <button onClick={() => done(commit('Kept the plan', unplan()), 'Kept. Plan it when ready')}>Keep: same deadline, free the old slot</button>
        <div className="inline"><input type="date" value={date} min={today()} onChange={e => setDate(e.target.value)} aria-label="New date" /><button disabled={!date} onClick={() => done(commit(`Moved "${task.title}"`, [...unplan(), { c: 'tasks', put: { ...task, dueDate: date, status: 'ready' } as Task }]), 'Moved')}>Move deadline</button></div>
        <textarea rows={3} value={parts} onChange={e => setParts(e.target.value)} placeholder="Split: one smaller step per line" aria-label="Smaller steps" />
        <button disabled={!parts.trim()} onClick={split}>Split</button>
        <button className="danger" onClick={() => { const why = prompt(`${owed ? 'WARNING: someone is relying on this (it has a commitment). ' : ''}Why are you dropping it?`); if (why !== null) done(commit(`Dropped "${task.title}": ${why || 'no reason given'}`, [...unplan(), { c: 'tasks', put: { ...task, status: 'cancelled', notes: [task.notes, why && `Dropped: ${why}`].filter(Boolean).join('\n') } as Task }]), 'Dropped'); }}>Drop</button>
      </div>
    </Modal>
  );
}

function CommitmentEditor({ id, nav, close }: P & { id: string }) {
  const { d } = useData();
  const c = d.commitments.find(x => x.id === id);
  if (!c) return null;
  const set = (changes: Partial<Commitment>, note: string) => nav.run(patch('commitments', id, { ...changes, history: [...(find('commitments', id)?.history ?? []), { at: new Date().toISOString(), note }] }, note));
  return (
    <Modal title="Commitment" onClose={close}>
      <div className="form">
        <label>What<input defaultValue={c.title} onBlur={e => e.target.value.trim() && e.target.value !== c.title && set({ title: e.target.value }, 'Renamed')} /></label>
        <div className="two">
          <label>Direction<select value={c.direction} onChange={e => set({ direction: e.target.value as Commitment['direction'] }, 'Direction changed')}><option value="i_owe">I owe this</option><option value="owed_to_me">Owed to me</option></select></label>
          <label>Person<select value={c.contactId ?? ''} onChange={e => set({ contactId: e.target.value || undefined }, 'Person changed')}><option value="">None</option>{d.contacts.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>Due<input type="date" value={c.dueDate ?? ''} onChange={e => set({ dueDate: e.target.value || undefined }, `Renegotiated due date from ${c.dueDate ?? 'none'} to ${e.target.value || 'none'}`)} /></label>
          <label>Follow up<input type="date" value={c.followUpDate ?? ''} onChange={e => set({ followUpDate: e.target.value || undefined }, 'Follow-up date changed')} /></label>
          <label>Linked task<select value={c.taskId ?? ''} onChange={e => set({ taskId: e.target.value || undefined }, 'Task linked')}><option value="">None</option>{d.tasks.filter(isOpen).map(x => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
          <label>Status<select value={c.status} onChange={e => set({ status: e.target.value as Commitment['status'] }, `Status: ${e.target.value}`)}><option value="open">Open</option><option value="waiting">Waiting for response</option><option value="fulfilled">Fulfilled</option><option value="cancelled">Cancelled</option></select></label>
        </div>
        <label>Next action<input defaultValue={c.nextAction ?? ''} onBlur={e => e.target.value !== (c.nextAction ?? '') && set({ nextAction: e.target.value }, 'Next action updated')} /></label>
        <ul>{c.history.slice(-6).reverse().map((h, i) => <li key={i} className="meta">{new Date(h.at).toLocaleString()} · {h.note}</li>)}</ul>
        <div className="actions">
          <button className="primary" onClick={() => { set({ status: 'fulfilled' }, 'Fulfilled'); close(); }}>Mark fulfilled</button>
          <button className="danger" onClick={() => { if (confirm('Delete this record? Use status Cancelled to keep history.')) { nav.run(remove('commitments', id)); close(); } }}>Delete</button>
        </div>
      </div>
    </Modal>
  );
}

function Inbox({ nav, close }: P) {
  const { d } = useData();
  const items = d.tasks.filter(t => t.status === 'inbox');
  const planned = d.blocks.filter(b => b.date === today()).reduce((n, b) => n + (Number(b.end.slice(0, 2)) - Number(b.start.slice(0, 2))) * 60 + Number(b.end.slice(3)) - Number(b.start.slice(3)), 0);
  const sessions = d.sessions.filter(s => s.date === today());
  const doneMin = d.tasks.filter(t => t.completedAt && new Date(t.completedAt).toDateString() === new Date().toDateString()).reduce((n, t) => n + (t.estimateMin ?? 0), 0);
  return (
    <Modal title="Inbox and Day Replay" onClose={close}>
      <h3>Inbox ({items.length})</h3>
      {items.length ? <ul>{items.map(t => <TaskRow key={t.id} task={t} nav={nav} />)}</ul> : <Empty>Inbox is clear.</Empty>}
      <h3>Day Replay</h3>
      <dl className="replay">
        <dt>Planned</dt><dd>{mins(planned)}</dd>
        <dt>Completed (estimates)</dt><dd>{mins(doneMin)}</dd>
        <dt>Tracked focus</dt><dd>{mins(Math.round(sessions.reduce((n, s) => n + s.seconds, 0) / 60))}</dd>
        <dt>Pauses</dt><dd>{sessions.reduce((n, s) => n + s.interruptions, 0)}</dd>
      </dl>
      <p className="meta">Only what you record in Tracker. No device monitoring.</p>
    </Modal>
  );
}
