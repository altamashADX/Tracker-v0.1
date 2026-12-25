import { addDays, dateKey, weekday, fromKey } from './time';
import type { Priority, Repeat } from './types';

export interface Parsed {
  kind: 'task' | 'commitment' | 'event';
  title: string;
  dueDate?: string;
  dueTime?: string;
  endTime?: string;
  estimateMin?: number;
  priority?: Priority;
  repeat?: Repeat;
  project?: string;
  contact?: string;
  direction?: 'i_owe' | 'owed_to_me';
  questions: string[];          // things we refused to guess
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

/** Deterministic natural-language capture. Ambiguous input is left unset, never invented. */
export function parseCapture(input: string, now = new Date()): Parsed {
  const today = dateKey(now);
  let text = ` ${input.trim()} `;
  const out: Parsed = { kind: 'task', title: '', questions: [] };
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => boolean | void) => {
    const m = text.match(re);
    if (m && fn(m) !== false) text = text.replace(m[0], ' ');
  };

  take(/\s#([\w-]+)/, m => { out.project = m[1].replace(/-/g, ' '); });
  take(/\s!?p([0-4])(?=\s)/i, m => { out.priority = Number(m[1]) as Priority; });
  take(/\s!(urgent|critical)(?=\s)/i, () => { out.priority = 0; });
  take(/\s(?:every ?day|daily)(?=\s)/i, () => { out.repeat = 'daily'; });
  take(/\s(?:every week|weekly)(?=\s)/i, () => { out.repeat = 'weekly'; });
  take(/\s(?:every month|monthly)(?=\s)/i, () => { out.repeat = 'monthly'; });
  take(new RegExp(`\\severy (${DAYS.join('|')})(?=\\s)`, 'i'), m => {
    out.repeat = 'weekly';
    out.dueDate = addDays(today, (DAYS.indexOf(m[1].toLowerCase()) - weekday(today) + 7) % 7);
  });

  // time range -> fixed event
  take(/\s(?:from )?(\d{1,2})(?::(\d\d))?\s?(am|pm)?\s?(?:-|–|to)\s?(\d{1,2})(?::(\d\d))?\s?(am|pm)(?=\s)/i, m => {
    const end = clock(m[4], m[5], m[6]);
    let start = clock(m[1], m[2], m[3] || m[6]);
    if (start && end && !m[3] && start > end) start = clock(m[1], m[2], m[6].toLowerCase() === 'pm' ? 'am' : 'pm');
    if (!start || !end || start >= end) return false;
    out.kind = 'event'; out.dueTime = start; out.endTime = end;
  });
  take(/\s(?:for )?(\d+(?:\.\d+)?)\s?(hours?|hrs?|h|minutes?|mins?|m)(?=[\s,.])/i, m => {
    out.estimateMin = Math.round(Number(m[1]) * (m[2].toLowerCase().startsWith('h') ? 60 : 1));
  });
  if (!out.dueTime) {
    take(/\s(?:at |@ ?)?(\d{1,2})(?::(\d\d))?\s?(am|pm)(?=[\s,.])/i, m => {
      const t = clock(m[1], m[2], m[3]); if (!t) return false; out.dueTime = t;
    });
  }
  if (!out.dueTime) take(/\s(?:at |@ ?)([01]?\d|2[0-3]):([0-5]\d)(?=[\s,.])/i, m => { out.dueTime = `${m[1].padStart(2, '0')}:${m[2]}`; });
  if (!out.dueTime) take(/\sat (\d{1,2})(?=[\s,.])/i, m => { out.questions.push(`Is "at ${m[1]}" AM or PM?`); });

  const by = '(?:(?:by|on|due|before) )?';
  take(new RegExp(`\\s${by}(day after tomorrow|today|tonight|tomorrow|tmrw)(?![\\s\\S]*\\s(?:today|tonight|tomorrow|tmrw)[\\s,.])(?=[\\s,.])`, 'i'), m => {
    const w = m[1].toLowerCase();
    out.dueDate = addDays(today, w.startsWith('day') ? 2 : w === 'today' || w === 'tonight' ? 0 : 1);
  });
  take(new RegExp(`\\s${by}(next )?(${DAYS.join('|')})(?=[\\s,.])`, 'i'), m => {
    let n = (DAYS.indexOf(m[2].toLowerCase()) - weekday(today) + 7) % 7;
    if (n === 0) n = 7;
    out.dueDate = addDays(today, n);
  });
  take(/\sin (\d+) (day|week)s?(?=[\s,.])/i, m => { out.dueDate = addDays(today, Number(m[1]) * (m[2].toLowerCase() === 'week' ? 7 : 1)); });
  const setDate = (day: number, month: number, year?: number) => {
    let y = year ?? now.getFullYear();
    const make = () => new Date(y, month, day);
    if (make().getMonth() !== month) return false;
    if (!year && dateKey(make()) < today) y++;
    out.dueDate = dateKey(make());
    return true;
  };
  take(new RegExp(`\\s${by}(\\d{1,2})(?:st|nd|rd|th)? ${MONTH_RE}(?: (\\d{4}))?(?=[\\s,.])`, 'i'),
    m => setDate(+m[1], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()), m[3] ? +m[3] : undefined));
  take(new RegExp(`\\s${by}${MONTH_RE} (\\d{1,2})(?:st|nd|rd|th)?(?: (\\d{4}))?(?=[\\s,.])`, 'i'),
    m => setDate(+m[2], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), m[3] ? +m[3] : undefined));
  take(new RegExp(`\\s${by}(\\d{4}-\\d\\d-\\d\\d)(?=[\\s,.])`, 'i'), m => {
    if (dateKey(fromKey(m[1])) !== m[1]) return false; out.dueDate = m[1];
  });
  if (!out.dueDate) {
    const vague = text.match(/\s(next week|next month|this week|end of (?:the )?month|soon|later|sometime|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?=[\s,.])/i);
    if (vague) out.questions.push(`Which date does "${vague[1]}" mean? No date has been set.`);
  }

  const promise = text.match(/^\s*(?:i )?(?:promised|owe|committed to) (\w+)/i);
  const follow = text.match(/\bfollow[- ]?up (?:with |on )?(\w+)/i);
  const waiting = text.match(/^\s*(?:waiting (?:for|on)) (\w+)/i);
  if (promise || follow || waiting) {
    out.kind = 'commitment';
    out.direction = waiting ? 'owed_to_me' : 'i_owe';
    const who = (promise ?? waiting ?? follow)![1];
    if (!['the', 'a', 'an', 'to', 'my'].includes(who.toLowerCase())) out.contact = who[0].toUpperCase() + who.slice(1);
  }

  if (out.kind === 'event' && !out.dueDate) out.dueDate = today;
  if (out.dueTime && !out.dueDate) out.dueDate = today;
  const title = text.replace(/^\s*(?:remind me to |i need to |todo:? )/i, ' ').replace(/\s+/g, ' ').trim().replace(/[,.]$/, '');
  out.title = title ? title[0].toUpperCase() + title.slice(1) : input.trim();
  return out;
}

function clock(h: string, m: string | undefined, ap: string | undefined): string | undefined {
  let hour = Number(h);
  if (!ap || hour < 1 || hour > 12 || Number(m ?? 0) > 59) return;
  hour = (hour % 12) + (ap.toLowerCase() === 'pm' ? 12 : 0);
  return `${String(hour).padStart(2, '0')}:${m ?? '00'}`;
}
