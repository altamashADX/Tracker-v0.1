export interface Base { id: string; createdAt: string; updatedAt: string; rev: number }

export type TaskStatus = 'inbox' | 'ready' | 'scheduled' | 'in_progress' | 'waiting' | 'blocked' | 'completed' | 'cancelled' | 'archived';
export type Priority = 0 | 1 | 2 | 3 | 4;
export type Repeat = 'daily' | 'weekly' | 'monthly';

export interface Task extends Base {
  title: string;
  status: TaskStatus;
  notes?: string;
  sourceText?: string;          // original captured text, never rewritten
  sourceType: 'manual' | 'assistant' | 'import' | 'recurrence';
  projectId?: string;
  goalId?: string;
  parentId?: string;
  dependsOn: string[];
  dueDate?: string;             // YYYY-MM-DD (date-only, no invented midnight)
  dueTime?: string;             // HH:mm
  startDate?: string;
  estimateMin?: number;
  importance?: 1 | 2 | 3;
  priorityOverride?: Priority;
  repeat?: Repeat;
  occurrenceKey?: string;
  private?: boolean;            // never sent to a cloud provider
  completedAt?: string;
}

export interface Project extends Base { name: string; goalId?: string; archived?: boolean }
export interface CalendarEvent extends Base {
  title: string; date: string; start: string; end: string;
  repeat?: 'daily' | 'weekly'; projectId?: string;
}
export interface Block extends Base { taskId: string; date: string; start: string; end: string; locked: boolean }
export type CommitmentStatus = 'open' | 'waiting' | 'fulfilled' | 'cancelled';
export interface Commitment extends Base {
  title: string; status: CommitmentStatus; contactId?: string; taskId?: string; projectId?: string;
  direction: 'i_owe' | 'owed_to_me';
  dueDate?: string; followUpDate?: string; nextAction?: string; sourceText?: string;
  history: { at: string; note: string }[];
}
export interface Contact extends Base { name: string; note?: string }
export interface Goal extends Base { title: string; targetDate?: string; milestones: { id: string; title: string; done: boolean }[] }
export interface Habit extends Base { title: string; days: string[] }
export interface Note extends Base { kind: 'note' | 'decision'; title: string; body: string; projectId?: string; taskId?: string; contactId?: string; goalId?: string }
export interface Session extends Base { taskId: string; date: string; startedAt: string; seconds: number; interruptions: number }
export interface Attachment extends Base { taskId: string; name: string; mime: string; size: number; data: ArrayBuffer }
export interface ReminderLog extends Base { key: string; state: 'delivered' | 'in_app' | 'acknowledged'; firedAt: string; title: string }
export interface Conversation extends Base { title: string; pinned?: boolean; messages: Message[] }
export interface Message { role: 'user' | 'assistant'; text: string; at: string; proposals?: Proposal[] }
export interface Proposal { tool: string; args: Record<string, unknown>; summary: string; state: 'pending' | 'applied' | 'rejected' | 'failed'; error?: string }
export interface MemoryItem extends Base { text: string; confirmed: boolean; conversationId?: string }
export interface Audit extends Base { actor: 'user' | 'system' | 'ai'; action: string }

export interface Settings extends Base {
  name: string;
  theme: 'dark' | 'light';
  workDays: number[];           // 0 = Sunday
  workStart: string;
  workEnd: string;
  bufferMin: number;
  quietStart: string;
  quietEnd: string;
  reminderLeadMin: number;
  aiMode: 'off' | 'local' | 'cloud';
  aiEndpoint: string;
  aiModel: string;
  retentionCap: number;
  lastBackupAt?: string;
}

export interface Collections {
  tasks: Task; projects: Project; events: CalendarEvent; blocks: Block; commitments: Commitment;
  contacts: Contact; goals: Goal; habits: Habit; notes: Note; sessions: Session; attachments: Attachment;
  reminders: ReminderLog; conversations: Conversation; memory: MemoryItem; audit: Audit; settings: Settings;
}
export type CollectionName = keyof Collections;
export type Data = { [K in CollectionName]: Collections[K][] };
export const COLLECTIONS: CollectionName[] = ['tasks', 'projects', 'events', 'blocks', 'commitments', 'contacts', 'goals', 'habits', 'notes', 'sessions', 'attachments', 'reminders', 'conversations', 'memory', 'audit', 'settings'];

export const DEFAULT_SETTINGS: Omit<Settings, keyof Base> = {
  name: '', theme: 'dark', workDays: [1, 2, 3, 4, 5, 6], workStart: '09:00', workEnd: '21:00', bufferMin: 10,
  quietStart: '22:30', quietEnd: '07:00', reminderLeadMin: 10, aiMode: 'off', aiEndpoint: '', aiModel: '', retentionCap: 100,
};
export const isOpen = (t: Task) => !['completed', 'cancelled', 'archived'].includes(t.status);
export const isLive = (c: Commitment) => c.status === 'open' || c.status === 'waiting';
