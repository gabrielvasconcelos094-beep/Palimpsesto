/**
 * Avisos discretos do Hoje: regras puras (sem interface). Princípios:
 * - no máximo um por vez, sempre dispensável, nunca num dia difícil;
 * - nada de sequência, meta ou culpa por não registrar.
 */
import type { AppData, DeviceSettings } from './schema';
import { addDays, dayKey, hash32 } from './util';
import { monthRange } from './valence';

export const BACKUP_MIN_NEW = 10;
export const BACKUP_EVERY_DAYS = 30;
/** Quem acabou de começar não precisa disso no primeiro dia. */
export const BACKUP_FIRST_AFTER_DAYS = 7;
const DAY = 86_400_000;

const written = (d: AppData) => [
  ...d.moodEntries, ...d.experiences, ...d.events, ...d.discoveries, ...d.answers, ...d.notes, ...d.letters, ...d.uses, ...d.situations,
  ...d.sleepLogs, ...d.appointments, ...d.medications, ...d.assessments, ...d.agenda, ...d.hardThoughts, ...d.people, ...d.reviews,
];

export interface BackupDue {
  /** null = nunca foi feito um backup. */
  daysSince: number | null;
  /** Registros criados desde o último backup (ou todos). */
  fresh: number;
}

/** Há algo que valha guardar fora do aparelho? Só depois de tempo E registros novos suficientes. */
export function backupDue(data: AppData, device: Pick<DeviceSettings, 'lastBackupAt' | 'backupSnoozedUntil'>, now = new Date()): BackupDue | null {
  if (device.backupSnoozedUntil && dayKey(now) < device.backupSnoozedUntil) return null;
  const all = written(data);
  if (device.lastBackupAt) {
    const daysSince = Math.floor((now.getTime() - new Date(device.lastBackupAt).getTime()) / DAY);
    const fresh = all.filter((e) => e.createdAt > device.lastBackupAt!).length;
    return daysSince >= BACKUP_EVERY_DAYS && fresh >= BACKUP_MIN_NEW ? { daysSince, fresh } : null;
  }
  if (all.length < BACKUP_MIN_NEW) return null;
  const first = all.reduce((a, e) => (e.createdAt < a ? e.createdAt : a), all[0].createdAt);
  return now.getTime() - new Date(first).getTime() >= BACKUP_FIRST_AFTER_DAYS * DAY ? { daysSince: null, fresh: all.length } : null;
}

/**
 * Depois de importar um arquivo, os dados já existem fora do aparelho. Ao substituir, o arquivo É o
 * último backup destes dados; ao mesclar pode haver registros só daqui, então apenas se dá um tempo.
 */
export function afterImport(mode: 'replace' | 'merge', exportedAt: string, now = new Date()): Partial<Pick<DeviceSettings, 'lastBackupAt' | 'backupSnoozedUntil'>> {
  const t = new Date(exportedAt).getTime();
  if (mode === 'replace' && Number.isFinite(t) && t <= now.getTime()) return { lastBackupAt: new Date(t).toISOString(), backupSnoozedUntil: null };
  return { backupSnoozedUntil: dayKey(addDays(now, BACKUP_EVERY_DAYS)) };
}

export const REVIEW_PROMPT_DAYS = 7;
export const REVIEW_PROMPT_MIN_DATES = 5;

/** Nos primeiros dias do mês, o mês anterior (AAAA-MM) se houver o que reler e ainda não foi relido. */
export function reviewPrompt(data: AppData, device: Pick<DeviceSettings, 'dismissedReview'>, now = new Date()): string | null {
  if (!data.preferences.resurfacing || now.getDate() > REVIEW_PROMPT_DAYS) return null;
  const prev = dayKey(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7);
  if (device.dismissedReview === prev) return null;
  const { from, to } = monthRange(prev);
  if (data.reviews.some((r) => r.kind === 'month' && r.start === from && r.text.trim())) return null;
  const dates = new Set(data.moodEntries.map((m) => m.at.slice(0, 10)).filter((d) => d >= from && d <= to));
  return dates.size >= REVIEW_PROMPT_MIN_DATES ? prev : null;
}

/* ------------------------------------------------------------------ */
/* Lembrete diário                                                     */
/* ------------------------------------------------------------------ */

/** Identificadores reservados ao lembrete diário (os das consultas ficam abaixo disso). */
export const DAILY_BASE = 2_000_000_000;
/** Cartas: a partir daqui (até 2^31, o limite do Android). */
export const LETTER_BASE = 2_010_000_000;
/** Sem horário na carta, o aviso é de manhã. */
export const LETTER_HOUR = 9;
/** Agendado por duas semanas a cada abertura: sem abrir o app, ele para sozinho. */
export const DAILY_AHEAD = 14;

export function dailyPlan(cfg: DeviceSettings['dailyReminder'], loggedToday: boolean, now = new Date()): Array<{ id: number; at: Date }> {
  if (!cfg.enabled) return [];
  const [h, m] = cfg.time.split(':').map(Number);
  const out: Array<{ id: number; at: Date }> = [];
  for (let i = 0; i < DAILY_AHEAD; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, m, 0, 0);
    if (at <= now || (i === 0 && loggedToday)) continue;
    out.push({ id: DAILY_BASE + (Math.round(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / DAY) % 1000), at });
  }
  return out;
}

/** Cartas com aviso pedido e ainda não abertas, no dia de abrir. */
export function letterPlan(letters: AppData['letters'], now = new Date()): Array<{ id: number; at: Date; letterId: string }> {
  return letters.flatMap((l) => {
    if (!l.remind || !l.openAt || l.openedAt) return [];
    const [y, m, d] = l.openAt.slice(0, 10).split('-').map(Number);
    const at = new Date(y, m - 1, d, LETTER_HOUR);
    return at > now ? [{ id: LETTER_BASE + (hash32(l.id) % 100_000_000), at, letterId: l.id }] : [];
  });
}
