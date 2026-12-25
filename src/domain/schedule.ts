import { addDays, daysBetween, toMin, toTime, weekday } from './time';
import { ranked } from './priority';
import type { Block, CalendarEvent, Commitment, Settings, Task } from './types';

export const DEFAULT_ESTIMATE = 30;

export interface Placement { taskId: string; date: string; start: string; end: string; reason: string; estimated: boolean }
export interface PlanProposal {
  from: string; days: number;
  placements: Placement[];
  removed: Block[];                                   // flexible blocks this plan replaces
  unscheduled: { taskId: string; reason: string }[];
  warnings: string[];
  fingerprint: string;                                // used to reject stale proposals
}

export function eventsOn(events: CalendarEvent[], date: string): CalendarEvent[] {
  return events.filter(e => e.date === date
    || (e.repeat === 'daily' && date > e.date)
    || (e.repeat === 'weekly' && date > e.date && weekday(date) === weekday(e.date)));
}

export const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) =>
  a.start < b.end && b.start < a.end;

export function conflicts(events: CalendarEvent[], blocks: Block[], date: string) {
  const items = [...eventsOn(events, date).map(e => ({ id: e.id, start: e.start, end: e.end })),
    ...blocks.filter(b => b.date === date)].sort((a, b) => a.start.localeCompare(b.start));
  const bad = new Set<string>();
  items.forEach((a, i) => items.slice(i + 1).forEach(b => { if (overlaps(a, b)) { bad.add(a.id); bad.add(b.id); } }));
  return bad;
}

export interface PlanInput {
  tasks: Task[]; events: CalendarEvent[]; blocks: Block[]; commitments: Commitment[]; settings: Settings;
  today: string; nowMinutes: number; from: string; days: number;
}

export const fingerprint = (i: Pick<PlanInput, 'tasks' | 'events' | 'blocks' | 'settings'>) =>
  [...i.tasks, ...i.events, ...i.blocks, i.settings].map(r => `${r.id}:${r.rev}`).sort().join('|');

/** Greedy, deterministic planner. Never moves fixed events or locked blocks. */
export function propose(input: PlanInput): PlanProposal {
  const { tasks, events, blocks, commitments, settings, today, nowMinutes, from, days } = input;
  const last = addDays(from, days - 1);
  const inRange = (b: Block) => b.date >= from && b.date <= last;
  const started = (b: Block) => b.date < today || (b.date === today && toMin(b.start) <= nowMinutes);
  const removed = blocks.filter(b => inRange(b) && !b.locked && !started(b));
  const kept = blocks.filter(b => !removed.includes(b));
  const buffer = settings.bufferMin;

  // free intervals per day
  const free: { date: string; s: number; e: number }[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    if (date < today || !settings.workDays.includes(weekday(date))) continue;
    let cursor = toMin(settings.workStart);
    if (date === today) cursor = Math.max(cursor, Math.ceil(nowMinutes / 5) * 5);
    const end = toMin(settings.workEnd);
    const busy = [...eventsOn(events, date), ...kept.filter(b => b.date === date)]
      .map(x => [toMin(x.start) - buffer, toMin(x.end) + buffer]).sort((a, b) => a[0] - b[0]);
    for (const [s, e] of busy) {
      if (s > cursor) free.push({ date, s: cursor, e: Math.min(s, end) });
      cursor = Math.max(cursor, e);
    }
    if (end > cursor) free.push({ date, s: cursor, e: end });
  }

  const placements: Placement[] = [];
  const unscheduled: PlanProposal['unscheduled'] = [];
  const warnings: string[] = [];
  const finish = new Map<string, string>(); // taskId -> "date time" it ends
  kept.forEach(b => { if (b.date >= today) finish.set(b.taskId, `${b.date} ${b.end}`); });

  let queue = ranked(tasks, commitments, today).filter(r => !['waiting', 'blocked'].includes(r.task.status));
  const hasLaterBlock = (id: string) => kept.some(b => b.taskId === id && (b.date > today || (b.date === today && toMin(b.end) > nowMinutes)));
  queue = queue.filter(r => !hasLaterBlock(r.task.id));

  let progressed = true;
  while (queue.length && progressed) {
    progressed = false;
    for (const r of [...queue]) {
      const t = r.task;
      const open = t.dependsOn.filter(id => tasks.some(x => x.id === id && !['completed', 'cancelled', 'archived'].includes(x.status)));
      if (open.some(id => !finish.has(id))) continue;       // wait for prerequisite placement
      const after = open.map(id => finish.get(id)!).sort().pop();
      const need = t.estimateMin ?? DEFAULT_ESTIMATE;
      const overdue = !!t.dueDate && t.dueDate < today;
      const slot = free.find(f => {
        let s = f.s;
        if (after && `${f.date} ${toTime(s)}` < after) {
          const [d, time] = after.split(' ');
          if (f.date < d) return false;
          s = Math.max(s, toMin(time) + buffer);
        }
        if (t.startDate && f.date < t.startDate) return false;
        const limit = !overdue && t.dueDate === f.date && t.dueTime ? Math.min(f.e, toMin(t.dueTime)) : f.e;
        if (!overdue && t.dueDate && f.date > t.dueDate) return false;
        return limit - s >= need;
      });
      queue = queue.filter(x => x !== r);
      progressed = true;
      if (!slot) {
        unscheduled.push({ taskId: t.id, reason: !free.some(f => f.e - f.s >= need) ? `No free gap of ${need} min. Split it or free up time.` : 'No free time before its start date or deadline allows.' });
        if (t.dueDate && daysBetween(today, t.dueDate) <= days) warnings.push(`"${t.title}" will not fit before its deadline.`);
        continue;
      }
      let s = slot.s;
      if (after && after.startsWith(slot.date)) s = Math.max(s, toMin(after.split(' ')[1]) + buffer);
      placements.push({ taskId: t.id, date: slot.date, start: toTime(s), end: toTime(s + need), reason: `P${r.level}: ${r.reasons[0]}`, estimated: t.estimateMin === undefined });
      finish.set(t.id, `${slot.date} ${toTime(s + need)}`);
      // split the free interval around the new block
      const i = free.indexOf(slot);
      free.splice(i, 1, ...[{ date: slot.date, s: slot.s, e: s - buffer }, { date: slot.date, s: s + need + buffer, e: slot.e }].filter(x => x.e > x.s));
    }
  }
  queue.forEach(r => unscheduled.push({ taskId: r.task.id, reason: 'A task it depends on could not be scheduled.' }));
  placements.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  return { from, days, placements, removed, unscheduled, warnings, fingerprint: fingerprint(input) };
}
