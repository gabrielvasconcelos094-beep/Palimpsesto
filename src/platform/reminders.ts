/**
 * Lembretes (de consulta e, se a pessoa quiser, um por dia): notificações LOCAIS
 * agendadas no próprio aparelho (AlarmManager), sem internet e sem servidor. Só
 * existem se você pedir. O texto é neutro por padrão — a notificação pode aparecer na tela
 * de bloqueio.
 */
import { Capacitor } from '@capacitor/core';
import { reminderText, reminderTime } from '../domain/care';
import { DAILY_BASE } from '../domain/nudges';
import type { Appointment } from '../domain/schema';

/** Identificador numérico estável a partir do id da consulta. */
export function notificationId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 1) % 2000000000 || 1;
}

type Dev = { scheduled: Record<number, { at: string; title: string; body: string }> };
const dev = (): Dev | null => (import.meta.env.DEV && typeof window !== 'undefined' ? ((window as any).__reminders ??= { scheduled: {} }) : null);

async function plugin() {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return (await import('@capacitor/local-notifications')).LocalNotifications;
  } catch {
    return null;
  }
}

/** Chamadas ao plugin nunca podem travar o app: no máximo 4 s e nunca lançam erro. */
function guarded<T>(p: Promise<T>, ms = 4000): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]).catch(() => undefined);
}

export type PermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export async function notificationPermission(ask = false): Promise<PermissionState> {
  const ln = await plugin();
  if (!ln) return 'unsupported';
  try {
    const cur = (await ln.checkPermissions()).display;
    if (cur === 'granted' || !ask) return cur === 'granted' ? 'granted' : cur === 'denied' ? 'denied' : 'prompt';
    const r = (await ln.requestPermissions()).display;
    return r === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

/** Agenda (ou cancela) o lembrete de uma consulta. Devolve quando vai tocar, ou null. */
export async function syncReminder(a: Appointment, now = new Date()): Promise<Date | null> {
  const id = notificationId(a.id);
  const at = a.status === 'scheduled' ? reminderTime(a) : null;
  const ln = await plugin();
  const d = dev();
  try {
    if (ln) await guarded(ln.cancel({ notifications: [{ id }] }));
    if (d) delete d.scheduled[id];
    if (!at || at <= now) return null;
    const { title, body } = reminderText(a);
    if (ln) {
      await guarded(ln.schedule({
        notifications: [{ id, title, body, schedule: { at, allowWhileIdle: true }, extra: { appointmentId: a.id }, smallIcon: 'ic_stat_palimpsesto' }],
      }));
    }
    if (d) d.scheduled[id] = { at: at.toISOString(), title, body };
    return at;
  } catch {
    return null;
  }
}

export async function cancelReminder(id: string) {
  const d = dev();
  if (d) delete d.scheduled[notificationId(id)];
  const ln = await plugin();
  if (ln) await guarded(ln.cancel({ notifications: [{ id: notificationId(id) }] }));
}

/**
 * Deixa as notificações agendadas IGUAIS à lista de consultas: agenda as que têm
 * lembrete e CANCELA as que sobraram de consultas que não existem mais (apagar tudo,
 * restaurar ou substituir por um backup, desfazer…). Sem isso, um lembrete de uma
 * consulta apagada ainda tocaria — e mostraria o texto dela na tela de bloqueio.
 * As do lembrete diário (ids a partir de DAILY_BASE) são cuidadas por `syncDaily`.
 */
export async function syncAllReminders(list: Appointment[]) {
  const wanted = new Set(list.filter((a) => a.reminderMinutes != null).map((a) => notificationId(a.id)));
  const d = dev();
  if (d) for (const k of Object.keys(d.scheduled)) if (Number(k) < DAILY_BASE && !wanted.has(Number(k))) delete d.scheduled[Number(k)];
  const ln = await plugin();
  if (ln) {
    const pending = (await guarded(ln.getPending()))?.notifications ?? [];
    const orphans = pending.filter((n) => n.id < DAILY_BASE && !wanted.has(n.id)).map((n) => ({ id: n.id }));
    if (orphans.length) await guarded(ln.cancel({ notifications: orphans }));
  }
  for (const a of list) if (a.reminderMinutes != null) await syncReminder(a);
}

/** Neutro: pode aparecer na tela de bloqueio. */
export const DAILY_TEXT = { title: 'Um momento para você', body: 'Se quiser, anote como está sendo o dia.' };

/** Troca todos os lembretes diários agendados pelos de `plan` (ver `dailyPlan`); vazio cancela tudo. */
let dailyQueue: Promise<void> = Promise.resolve();
/** Uma troca por vez: duas ao mesmo tempo poderiam reagendar o que a outra acabou de cancelar. */
export function syncDaily(plan: Array<{ id: number; at: Date }>): Promise<void> {
  dailyQueue = dailyQueue.then(() => applyDaily(plan)).catch(() => undefined);
  return dailyQueue;
}
async function applyDaily(plan: Array<{ id: number; at: Date }>) {
  const d = dev();
  if (d) {
    for (const k of Object.keys(d.scheduled)) if (Number(k) >= DAILY_BASE) delete d.scheduled[Number(k)];
    for (const p of plan) d.scheduled[p.id] = { at: p.at.toISOString(), ...DAILY_TEXT };
  }
  const ln = await plugin();
  if (!ln) return;
  const old = ((await guarded(ln.getPending()))?.notifications ?? []).filter((n) => n.id >= DAILY_BASE).map((n) => ({ id: n.id }));
  if (old.length) await guarded(ln.cancel({ notifications: old }));
  if (plan.length)
    await guarded(
      ln.schedule({
        notifications: plan.map((p) => ({ id: p.id, ...DAILY_TEXT, schedule: { at: p.at, allowWhileIdle: true }, extra: { daily: true }, smallIcon: 'ic_stat_palimpsesto' })),
      }),
    );
}

/** Chave que muda quando algo que afeta os lembretes muda (para reagendar só quando preciso). */
export function remindersKey(list: Appointment[]): string {
  return list
    .map((a) => [a.id, a.status, a.date, a.time, a.reminderMinutes, a.reminderShowsType, a.forWhom, a.professionalGender, a.professional].join('|'))
    .sort()
    .join('\n');
}

/** Tocar na notificação abre a consulta — ou, no lembrete diário, o registro de humor. */
export async function onReminderTap(open: (appointmentId: string) => void, daily: () => void) {
  const ln = await plugin();
  if (!ln) return;
  await ln.addListener('localNotificationActionPerformed', (e) => {
    const id = e.notification?.extra?.appointmentId;
    if (id) open(String(id));
    else if (e.notification?.extra?.daily) daily();
  });
}
