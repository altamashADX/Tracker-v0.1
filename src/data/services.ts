import { commit, find, getData, rec, settings, type Op } from './store';
import { parseCapture, type Parsed } from '../domain/parse';
import { propose, fingerprint, type PlanProposal } from '../domain/schedule';
import { addDays, addMonths, dateKey, nowMin } from '../domain/time';
import { isOpen, type Attachment, type Block, type CalendarEvent, type Commitment, type Contact, type Project, type Settings, type Task } from '../domain/types';

export const today = () => dateKey(new Date());

function named<T extends Project | Contact>(c: 'projects' | 'contacts', name: string, ops: Op[]): string {
  const hit = (getData()[c] as T[]).find(x => x.name.toLowerCase() === name.toLowerCase());
  if (hit) return hit.id;
  const r = rec<Project>({ name });
  ops.push({ c, put: r });
  return r.id;
}

export function newTask(f: Partial<Task> & { title: string }): Task {
  return rec<Task>({ status: 'ready', sourceType: 'manual', dependsOn: [], ...f });
}

/** Turns a reviewed capture into records. The original text is always kept. */
export async function saveCapture(p: Parsed, sourceText: string, actor: 'user' | 'ai' = 'user') {
  const ops: Op[] = [];
  const projectId = p.project ? named('projects', p.project, ops) : undefined;
  if (p.kind === 'event' && p.dueDate && p.dueTime && p.endTime) {
    ops.push({ c: 'events', put: rec<CalendarEvent>({ title: p.title, date: p.dueDate, start: p.dueTime, end: p.endTime, projectId, repeat: p.repeat === 'monthly' ? undefined : p.repeat }) });
  } else if (p.kind === 'commitment') {
    const contactId = p.contact ? named('contacts', p.contact, ops) : undefined;
    ops.push({ c: 'commitments', put: rec<Commitment>({ title: p.title, status: p.direction === 'owed_to_me' ? 'waiting' : 'open', direction: p.direction ?? 'i_owe', contactId, projectId, dueDate: p.dueDate, followUpDate: p.dueDate, sourceText, history: [] }) });
  } else {
    ops.push({ c: 'tasks', put: newTask({ title: p.title, sourceText, sourceType: actor === 'ai' ? 'assistant' : 'manual', status: p.dueDate || p.priority !== undefined ? 'ready' : 'inbox', projectId, dueDate: p.dueDate, dueTime: p.dueTime, estimateMin: p.estimateMin, priorityOverride: p.priority, repeat: p.repeat }) });
  }
  await commit(`Captured "${p.title}"`, ops, { actor });
  return p;
}
export const capture = (text: string) => saveCapture(parseCapture(text), text);

export async function completeTask(id: string) {
  const t = find('tasks', id);
  if (!t || !isOpen(t)) return;
  const ops: Op[] = [{ c: 'tasks', put: { ...t, status: 'completed', completedAt: new Date().toISOString() } as Task }];
  // Completing removes future planned time (and therefore its reminders).
  getData().blocks.filter(b => b.taskId === id && (b.date > today())).forEach(b => ops.push({ c: 'blocks', del: b.id }));
  if (t.repeat) {
    const base = t.dueDate ?? today();
    const next = t.repeat === 'monthly' ? addMonths(base, 1) : addDays(base, t.repeat === 'weekly' ? 7 : 1);
    const key = `${t.occurrenceKey?.split('@')[0] ?? t.id}@${next}`;
    if (!getData().tasks.some(x => x.occurrenceKey === key)) {
      ops.push({ c: 'tasks', put: newTask({ ...t, ...rec<Task>({} as Task), title: t.title, status: 'ready', dueDate: next, completedAt: undefined, sourceType: 'recurrence', occurrenceKey: key }) });
    }
  }
  await commit(`Completed "${t.title}"`, ops);
}

export async function patch<K extends keyof ReturnType<typeof getData>>(c: K, id: string, changes: Partial<ReturnType<typeof getData>[K][number]>, label: string) {
  const cur = find(c, id);
  if (cur) await commit(label, [{ c, put: { ...cur, ...changes } }]);
}
export const saveSettings = (changes: Partial<Settings>) => commit('Changed settings', [{ c: 'settings', put: { ...settings(), ...changes } }], { undoable: false });

/** Delete a record and clean up every reference to it, so nothing is orphaned. */
export async function remove(c: 'tasks' | 'projects' | 'events' | 'blocks' | 'commitments' | 'contacts' | 'goals' | 'habits' | 'notes' | 'memory' | 'conversations' | 'attachments', id: string) {
  const d = getData();
  const ops: Op[] = [{ c, del: id }];
  const unlink = (cc: 'tasks' | 'projects' | 'events' | 'commitments' | 'notes', key: string) =>
    (d[cc] as unknown as Record<string, unknown>[]).filter(r => r[key] === id).forEach(r => ops.push({ c: cc, put: { ...r, [key]: undefined } as never }));
  if (c === 'tasks') {
    d.blocks.filter(x => x.taskId === id).forEach(x => ops.push({ c: 'blocks', del: x.id }));
    d.attachments.filter(x => x.taskId === id).forEach(x => ops.push({ c: 'attachments', del: x.id }));
    d.sessions.filter(x => x.taskId === id).forEach(x => ops.push({ c: 'sessions', del: x.id }));
    d.tasks.filter(x => x.id !== id && (x.parentId === id || x.dependsOn.includes(id))).forEach(x => ops.push({ c: 'tasks', put: { ...x, parentId: x.parentId === id ? undefined : x.parentId, dependsOn: x.dependsOn.filter(y => y !== id) } as Task }));
    unlink('commitments', 'taskId'); unlink('notes', 'taskId');
  }
  if (c === 'projects') { unlink('tasks', 'projectId'); unlink('events', 'projectId'); unlink('commitments', 'projectId'); unlink('notes', 'projectId'); }
  if (c === 'contacts') { unlink('commitments', 'contactId'); unlink('notes', 'contactId'); }
  if (c === 'goals') { unlink('tasks', 'goalId'); unlink('projects', 'goalId'); unlink('notes', 'goalId'); }
  await commit('Deleted a record', ops);
}

export function planInput(from = today(), days = 1) {
  const d = getData();
  return { tasks: d.tasks, events: d.events, blocks: d.blocks, commitments: d.commitments, settings: settings(), today: today(), nowMinutes: nowMin(), from, days };
}
export const proposePlan = (from?: string, days?: number) => propose(planInput(from, days));

export async function applyPlan(p: PlanProposal) {
  if (p.fingerprint !== fingerprint(planInput(p.from, p.days))) throw new Error('Your tasks or calendar changed since this plan was made. Plan again.');
  const ops: Op[] = p.removed.map(b => ({ c: 'blocks', del: b.id }));
  for (const x of p.placements) {
    ops.push({ c: 'blocks', put: rec<Block>({ taskId: x.taskId, date: x.date, start: x.start, end: x.end, locked: false }) });
    const t = find('tasks', x.taskId);
    if (t && (t.status === 'ready' || t.status === 'inbox')) ops.push({ c: 'tasks', put: { ...t, status: 'scheduled' } as Task });
  }
  await commit('Applied a new plan', ops);
}

export async function attach(taskId: string, file: File) {
  if (file.size > 10 * 1024 * 1024) throw new Error('Attachments are limited to 10 MB.');
  await commit(`Attached ${file.name}`, [{ c: 'attachments', put: rec<Attachment>({ taskId, name: file.name.replace(/[/\\]/g, '_'), mime: file.type || 'application/octet-stream', size: file.size, data: await file.arrayBuffer() }) }]);
}
