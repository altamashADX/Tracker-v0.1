import { commit, getData, rec, settings } from './store';
import { eventsOn } from '../domain/schedule';
import { addDays, dateKey, fromKey, toMin } from '../domain/time';
import { isLive, isOpen, type Data, type ReminderLog, type Settings } from '../domain/types';

export interface Due { key: string; at: Date; title: string; body: string }

const at = (date: string, time: string, leadMin = 0) => { const d = fromKey(date); d.setMinutes(toMin(time) - leadMin); return d; };

/** Logical reminders are derived from records, so completed or deleted items vanish automatically. */
export function logicalReminders(d: Data, s: Settings, now: Date): Due[] {
  const out: Due[] = [];
  const today = dateKey(now);
  for (const t of d.tasks.filter(isOpen)) {
    if (t.dueDate && t.dueTime) out.push({ key: `due:${t.id}:${t.dueDate}T${t.dueTime}`, at: at(t.dueDate, t.dueTime, s.reminderLeadMin), title: t.title, body: `Due at ${t.dueTime}` });
    else if (t.dueDate) out.push({ key: `day:${t.id}:${t.dueDate}`, at: at(t.dueDate, s.workStart), title: t.title, body: 'Due today' });
  }
  for (const b of d.blocks) {
    const t = d.tasks.find(x => x.id === b.taskId);
    if (t && isOpen(t)) out.push({ key: `block:${t.id}:${b.date}T${b.start}`, at: at(b.date, b.start, s.reminderLeadMin), title: t.title, body: `Planned at ${b.start}` });
  }
  for (const date of [today, addDays(today, 1)]) {
    for (const e of eventsOn(d.events, date)) out.push({ key: `event:${e.id}:${date}T${e.start}`, at: at(date, e.start, s.reminderLeadMin), title: e.title, body: `Starts at ${e.start}` });
  }
  for (const c of d.commitments.filter(isLive)) {
    const date = c.followUpDate ?? c.dueDate;
    if (date) out.push({ key: `follow:${c.id}:${date}`, at: at(date, s.workStart), title: c.title, body: 'Follow-up due' });
  }
  return out;
}

export function inQuietHours(s: Settings, now: Date) {
  const m = now.getHours() * 60 + now.getMinutes(), a = toMin(s.quietStart), b = toMin(s.quietEnd);
  return a === b ? false : a < b ? m >= a && m < b : m >= a || m < b;
}

export function pendingReminders(d: Data, s: Settings, now: Date): Due[] {
  if (inQuietHours(s, now)) return [];       // delivered when quiet hours end
  const seen = new Set(d.reminders.map(r => r.key));
  return logicalReminders(d, s, now).filter(r => !seen.has(r.key) && r.at <= now && now.getTime() - r.at.getTime() < 2 * 86400000);
}

let running = false;
export async function tickReminders(now = new Date()) {
  if (running) return;
  running = true;
  try {
    for (const due of pendingReminders(getData(), settings(), now)) {
      let state: ReminderLog['state'] = 'in_app';
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          const reg = await navigator.serviceWorker?.getRegistration();
          if (reg) await reg.showNotification(due.title, { body: due.body, tag: due.key, icon: './icon-192.png' });
          else new Notification(due.title, { body: due.body, tag: due.key });
          state = 'delivered';
        } catch { /* keep the in-app record */ }
      }
      await commit('Reminder', [{ c: 'reminders', put: rec<ReminderLog>({ key: due.key, state, title: `${due.title} · ${due.body}`, firedAt: now.toISOString() }) }], { actor: 'system', undoable: false });
    }
  } finally { running = false; }
}
