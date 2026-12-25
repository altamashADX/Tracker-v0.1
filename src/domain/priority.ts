import { daysBetween, prettyDate } from './time';
import { isLive, isOpen, type Commitment, type Priority, type Task } from './types';

export interface PriorityResult { level: Priority; score: number; reasons: string[] }

/** Deterministic, explainable priority. P0 is highest. A manual override always wins. */
export function priorityOf(t: Task, tasks: Task[], commitments: Commitment[], today: string): PriorityResult {
  let score = 0;
  const reasons: string[] = [];
  const add = (n: number, why: string) => { score += n; reasons.push(why); };

  if (t.dueDate) {
    const d = daysBetween(today, t.dueDate);
    if (d < 0) add(60, `Overdue by ${-d} day${d === -1 ? '' : 's'}`);
    else if (d === 0) add(45, 'Due today');
    else if (d === 1) add(30, 'Due tomorrow');
    else if (d <= 7) add(15, `Due ${prettyDate(t.dueDate, today)}`);
  }
  if (t.importance === 3) add(30, 'Marked high importance');
  if (t.importance === 1) add(-10, 'Marked low importance');
  const blocking = tasks.filter(x => isOpen(x) && x.dependsOn.includes(t.id)).length;
  if (blocking) add(Math.min(30, blocking * 15), `Unblocks ${blocking} other task${blocking > 1 ? 's' : ''}`);
  if (commitments.some(c => isLive(c) && c.taskId === t.id)) add(20, 'Someone is relying on it (commitment)');
  if (t.status === 'in_progress') add(10, 'Already in progress');

  let level: Priority = score >= 75 ? 0 : score >= 45 ? 1 : score >= 25 ? 2 : score >= 0 ? 3 : 4;
  if (!reasons.length) reasons.push('No deadline or importance set');
  if (t.priorityOverride !== undefined) {
    level = t.priorityOverride;
    score = 100 - level * 25 + score / 1000;
    reasons.unshift('You set this priority manually');
  }
  return { level, score, reasons };
}

export const isBlocked = (t: Task, tasks: Task[]) =>
  t.dependsOn.some(id => { const d = tasks.find(x => x.id === id); return !!d && isOpen(d); });

export function ranked(tasks: Task[], commitments: Commitment[], today: string) {
  return tasks
    .filter(isOpen)
    .map(task => ({ task, ...priorityOf(task, tasks, commitments, today), blocked: isBlocked(task, tasks) }))
    .sort((a, b) => Number(a.blocked) - Number(b.blocked) || a.level - b.level || b.score - a.score
      || (a.task.dueDate ?? '9999').localeCompare(b.task.dueDate ?? '9999') || a.task.createdAt.localeCompare(b.task.createdAt));
}
