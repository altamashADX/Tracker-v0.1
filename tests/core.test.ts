import 'fake-indexeddb/auto';
import { describe, expect, it, beforeEach } from 'vitest';
import { parseCapture } from '../src/domain/parse';
import { priorityOf } from '../src/domain/priority';
import { propose } from '../src/domain/schedule';
import { DEFAULT_SETTINGS, type CalendarEvent, type Settings, type Task } from '../src/domain/types';
import { openStore, getData, rec, commit, undo, settings } from '../src/data/store';
import { capture, completeTask, proposePlan, applyPlan, newTask, remove, today } from '../src/data/services';
import { makeBackup, readBackup, restoreBackup } from '../src/data/backup';
import { allowedEndpoint, proposal, overCap, localReply } from '../src/data/assistant';
import { pendingReminders, tickReminders } from '../src/data/reminders';
import { addDays } from '../src/domain/time';

const NOW = new Date(2026, 11, 24, 8, 0); // Thursday
const s = rec<Settings>({ ...DEFAULT_SETTINGS });
const task = (f: Partial<Task>) => newTask({ title: 't', ...f });
const ev = (start: string, end: string) => rec<CalendarEvent>({ title: 'e', date: '2026-12-24', start, end });
const plan = (tasks: Task[], events: CalendarEvent[] = []) => propose({ tasks, events, blocks: [], commitments: [], settings: s, today: '2026-12-24', nowMinutes: 480, from: '2026-12-24', days: 1 });

describe('capture parsing', () => {
  it('extracts date, time, duration, project', () => {
    expect(parseCapture('Send quotation tomorrow at 5pm 45 min #ADG', NOW)).toMatchObject({ title: 'Send quotation', dueDate: '2026-12-25', dueTime: '17:00', estimateMin: 45, project: 'ADG' });
  });
  it('never invents ambiguous dates or times', () => {
    for (const x of ['call bank next week', 'pay rent 5/6', 'meet Sam at 5']) {
      const p = parseCapture(x, NOW);
      expect(p.dueDate).toBeUndefined();
      expect(p.questions.length).toBe(1);
    }
  });
  it('detects events and commitments', () => {
    expect(parseCapture('Class friday 10am-12pm', NOW)).toMatchObject({ kind: 'event', dueDate: '2026-12-25', dueTime: '10:00', endTime: '12:00' });
    expect(parseCapture('I promised Riya the drawings by monday', NOW)).toMatchObject({ kind: 'commitment', contact: 'Riya', dueDate: '2026-12-28' });
  });
});

describe('priority and scheduling', () => {
  it('override wins', () => {
    expect(priorityOf(task({ dueDate: '2026-12-01', priorityOverride: 4 }), [], [], '2026-12-24').level).toBe(4);
  });
  it('never overlaps fixed events and respects dependencies', () => {
    const a = task({ title: 'a', estimateMin: 60 }), b = task({ title: 'b', estimateMin: 60, dependsOn: [a.id], dueDate: '2026-12-24' });
    const p = plan([b, a], [ev('09:00', '11:00')]);
    expect(p.placements.map(x => x.taskId)).toEqual([a.id, b.id]);
    expect(p.placements[0].start >= '11:00').toBe(true);
    expect(p.placements[1].start >= p.placements[0].end).toBe(true);
  });
  it('reports insufficient capacity', () => {
    const p = plan([task({ estimateMin: 120 })], [ev('09:00', '21:00')]);
    expect(p.placements).toHaveLength(0);
    expect(p.unscheduled).toHaveLength(1);
  });
});

describe('app services', () => {
  let n = 0;
  beforeEach(async () => { await openStore(`test-${n++}`); });

  it('persists across reopen, completes and recurs once', async () => {
    await capture('water plants every day');
    const id = getData().tasks[0].id;
    await completeTask(id); await completeTask(id);
    await openStore(`test-${n - 1}`);
    expect(getData().tasks).toHaveLength(2);
    expect(getData().tasks.filter(t => t.status === 'completed')).toHaveLength(1);
  });
  it('rejects a stale plan', async () => {
    await capture('write report tomorrow 1h');
    const p = proposePlan(addDays(today(), 1), 1);
    await capture('another thing tomorrow');
    await expect(applyPlan(p)).rejects.toThrow(/changed/);
  });
  it('undo and delete leave no orphans', async () => {
    await capture('a');
    const a = getData().tasks[0];
    await commit('b', [{ c: 'tasks', put: newTask({ title: 'b', dependsOn: [a.id] }) }]);
    await remove('tasks', a.id);
    expect(getData().tasks[0].dependsOn).toEqual([]);
    await undo();
    expect(getData().tasks).toHaveLength(2);
  });
  it('backs up, detects tampering, restores', async () => {
    await capture('keep me');
    const b = await makeBackup();
    await expect(readBackup(b.replace('Keep me', 'Kept me'))).rejects.toThrow(/integrity/);
    await openStore(`test-${n++}`);
    await restoreBackup(b);
    expect(getData().tasks[0].title).toBe('Keep me');
  });
  it('delivers each reminder once and none after completion', async () => {
    await capture('submit form');
    const t = getData().tasks[0];
    await commit('due', [{ c: 'tasks', put: { ...t, dueDate: today() } as Task }]);
    const later = new Date(); later.setHours(12, 0, 0, 0);
    await tickReminders(later); await tickReminders(later);
    expect(getData().reminders).toHaveLength(1);
    await completeTask(t.id);
    expect(pendingReminders({ ...getData(), reminders: [] }, settings(), later)).toHaveLength(0);
  });
  it('enforces cloud-off, tool validation and retention', () => {
    expect(allowedEndpoint('off', 'http://localhost:11434/v1')).toBe(false);
    expect(allowedEndpoint('local', 'https://api.example.com/v1')).toBe(false);
    expect(allowedEndpoint('local', 'http://localhost.evil.com/v1')).toBe(false);
    expect(proposal('delete_everything', {}).state).toBe('failed');
    expect(proposal('create_task', { title: 'x', sql: 'drop' }).state).toBe('failed');
    const list = Array.from({ length: 101 }, (_, i) => ({ id: `${i}`, updatedAt: String(1000 + i), pinned: i === 0 })) as never;
    expect(overCap(list, 100, '100')).toEqual(['1']);
    expect(localReply('what did I decide about zebras?').text).toMatch(/no record/);
  });
});

describe('regressions', () => {
  it('keeps date words inside a title', () => {
    expect(parseCapture('Review tomorrow plan today', NOW)).toMatchObject({ title: 'Review tomorrow plan', dueDate: '2026-12-24' });
  });
  it('treats task-like messages as captures, not questions', async () => {
    await openStore('regress');
    for (const x of ['Call mom next monday', 'Review drawings tomorrow', 'Finish report 2h', 'Postpone rent talk friday']) expect(localReply(x).proposals?.[0].tool, x).toBe('create_task');
  });
});
