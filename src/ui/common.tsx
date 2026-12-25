import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { getData, subscribe, settings } from '../data/store';
import { completeTask, today } from '../data/services';
import { mins, prettyDate } from '../domain/time';
import type { PriorityResult } from '../domain/priority';
import type { Task } from '../domain/types';

export const useData = () => { const d = useSyncExternalStore(subscribe, getData); return { d, s: settings() }; };

export type Overlay =
  | { kind: 'capture'; text?: string }
  | { kind: 'task'; id: string }
  | { kind: 'plan'; from: string; days: number }
  | { kind: 'focus'; id: string }
  | { kind: 'recovery'; id: string }
  | { kind: 'inbox' }
  | { kind: 'commitment'; id: string }
  | null;

export interface Nav { open: (o: Overlay) => void; go: (view: string) => void; toast: (m: string) => void; run: (p: Promise<unknown>, ok?: string) => void }

const PATHS: Record<string, string> = {
  now: 'M3 11l9-7 9 7v9H3z', flow: 'M4 6h16M4 12h10M4 18h13', atlas: 'M12 9a3 3 0 100 6 3 3 0 000-6zM5 3v2M5 5l5 5M19 5l-5 5M5 19l5-5M19 19l-5-5',
  assistant: 'M4 5h16v11H9l-5 4z', library: 'M5 4h5v16H5zM14 4h5v16h-5z', settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  search: 'M10 4a6 6 0 100 12 6 6 0 000-12zM15 15l5 5', inbox: 'M4 5h16v14H4zM4 13h5l1 2h4l1-2h5', plus: 'M12 5v14M5 12h14',
  play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14', close: 'M6 6l12 12M18 6L6 18', lock: 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3',
};
export const Icon = ({ n }: { n: string }) => <svg viewBox="0 0 24 24" className="icon" aria-hidden="true"><path d={PATHS[n]} /></svg>;

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = ref.current; el?.showModal(); return () => el?.close(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'modal wide' : 'modal'} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }}>
      <header><h2>{title}</h2><button className="ghost" onClick={onClose} aria-label="Close"><Icon n="close" /></button></header>
      {children}
    </dialog>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;
export const Badge = ({ r }: { r: PriorityResult }) => <span className={`badge p${r.level}`} title={r.reasons.join(' · ')}>P{r.level}</span>;

export function TaskRow({ task, nav, priority, blocked }: { task: Task; nav: Nav; priority?: PriorityResult; blocked?: boolean }) {
  const done = task.status === 'completed';
  return (
    <li className="row">
      <input type="checkbox" checked={done} disabled={done} aria-label={`Complete ${task.title}`} onChange={() => nav.run(completeTask(task.id), 'Completed')} />
      <button className="rowtitle" onClick={() => nav.open({ kind: 'task', id: task.id })}>
        <span className={done ? 'done' : ''}>{task.title}</span>
        <small>{[blocked && 'Blocked', task.dueDate && prettyDate(task.dueDate, today()), task.estimateMin && mins(task.estimateMin)].filter(Boolean).join(' · ')}</small>
      </button>
      {priority && <Badge r={priority} />}
    </li>
  );
}
