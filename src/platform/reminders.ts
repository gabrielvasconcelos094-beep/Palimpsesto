/**
 * Lembretes (de consulta, um por dia e do dia de abrir uma carta): notificações LOCAIS
 * agendadas no próprio aparelho (AlarmManager), sem internet e sem servidor. Só
 * existem se você pedir. O texto é neutro por padrão — a notificação pode aparecer na tela
 * de bloqueio.
 */
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { reminderText, reminderTime } from '../domain/care';
import { DAILY_BASE, LETTER_BASE } from '../domain/nudges';
import type { Appointment } from '../domain/schema';
import { hash32 } from '../domain/util';

/** Identificador numérico estável a partir do id da consulta. */
export const notificationId = (id: string) => hash32(id) % DAILY_BASE || 1;

type Dev = { scheduled: Record<number, { at: string; title: string; body: string }> };
const dev = (): Dev | null => (import.meta.env.DEV && typeof window !== 'undefined' ? ((window as any).__reminders ??= { scheduled: {} }) : null);

/**
 * ATENÇÃO: `LocalNotifications` é um Proxy que aceita QUALQUER método, inclusive `then`. Devolvê-lo
 * de uma função `async` (ou dar `await` nele) faz o JavaScript tratá-lo como promessa e esperar para
 * sempre — foi o que impedia todo lembrete de funcionar no celular até a 1.19. Use-o sempre direto.
 */
const native = () => Capacitor.isNativePlatform();

/** Chamadas ao plugin nunca podem travar o app: no máximo 4 s e nunca lançam erro. */
function guarded<T>(p: Promise<T>, ms = 4000): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]).catch(() => undefined);
}

export type PermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export async function notificationPermission(ask = false): Promise<PermissionState> {
  if (!native()) return 'unsupported';
  const cur = (await guarded(LocalNotifications.checkPermissions()))?.display;
  if (cur === 'granted') return 'granted';
  if (!ask) return cur === 'denied' ? 'denied' : 'prompt';
  try {
    // Sem limite de tempo: quem responde é a pessoa, na janela do Android.
    return (await LocalNotifications.requestPermissions()).display === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

/** Um canal por assunto: nas configurações do Android dá para silenciar um sem perder os outros. */
const CHANNELS = {
  consultas: { name: 'Consultas', description: 'Lembretes de consulta que você pediu' },
  diario: { name: 'Lembrete diário', description: 'Um convite por dia, se você ligar' },
  cartas: { name: 'Cartas', description: 'O dia de abrir uma carta guardada' },
} as const;
export type ReminderChannel = keyof typeof CHANNELS;

let channels: Promise<boolean> | null = null;
/** false (canais não criados): usa-se o canal padrão — num canal inexistente o Android descarta o aviso. */
function ensureChannels(): Promise<boolean> {
  channels ??= Promise.all(
    Object.entries(CHANNELS).map(([id, c]) =>
      guarded(LocalNotifications.createChannel({ id, ...c, importance: 3, visibility: 1 }).then(() => true)),
    ),
  ).then((r) => {
    const all = r.every(Boolean);
    if (!all) channels = null; // tenta de novo na próxima
    return all;
  });
  return channels;
}

export interface Notice {
  id: number;
  at: Date;
  title: string;
  body: string;
  extra: Record<string, unknown>;
}

/** Agenda avisos. Nunca pergunta nada: sem permissão, não agenda e devolve false. */
async function send(channel: ReminderChannel, list: Notice[]): Promise<boolean> {
  if (!list.length) return true;
  if ((await notificationPermission()) !== 'granted') return false;
  const own = await ensureChannels();
  const res = await guarded(
    LocalNotifications.schedule({
      notifications: list.map(({ at, ...n }) => ({
        ...n,
        schedule: { at, allowWhileIdle: true },
        // O padrão do plugin é alarme exato, que abriria a tela "Alarmes e lembretes" do Android a
        // cada agendamento. Aproximado basta, e o app não pede essa permissão.
        isExactNotification: false,
        smallIcon: 'ic_stat_palimpsesto',
        ...(own ? { channelId: channel } : {}),
      })),
    }),
  );
  return res !== undefined;
}
const drop = (ids: number[]) => (ids.length ? guarded(LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) })) : undefined);
const pendingIds = async () => ((await guarded(LocalNotifications.getPending()))?.notifications ?? []).map((n) => n.id);

/** Agenda (ou cancela) o lembrete de uma consulta. Devolve quando vai tocar, ou null. */
export async function syncReminder(a: Appointment, now = new Date()): Promise<Date | null> {
  const id = notificationId(a.id);
  const at = a.status === 'scheduled' ? reminderTime(a) : null;
  const d = dev();
  if (d) delete d.scheduled[id];
  if (native()) await drop([id]);
  if (!at || at <= now) return null;
  const text = reminderText(a);
  if (d) d.scheduled[id] = { at: at.toISOString(), ...text };
  if (native() && !(await send('consultas', [{ id, at, ...text, extra: { appointmentId: a.id } }]))) return null;
  return at;
}

export async function cancelReminder(id: string) {
  const d = dev();
  if (d) delete d.scheduled[notificationId(id)];
  if (native()) await drop([notificationId(id)]);
}

/**
 * Deixa as notificações agendadas IGUAIS à lista de consultas: agenda as que têm
 * lembrete e CANCELA as que sobraram de consultas que não existem mais (apagar tudo,
 * restaurar ou substituir por um backup, desfazer…). Sem isso, um lembrete de uma
 * consulta apagada ainda tocaria — e mostraria o texto dela na tela de bloqueio.
 * Os demais avisos (ids a partir de DAILY_BASE) são cuidados por `syncNotices`.
 */
export async function syncAllReminders(list: Appointment[]) {
  const wanted = new Set(list.filter((a) => a.reminderMinutes != null).map((a) => notificationId(a.id)));
  const d = dev();
  if (d) for (const k of Object.keys(d.scheduled)) if (Number(k) < DAILY_BASE && !wanted.has(Number(k))) delete d.scheduled[Number(k)];
  if (native()) await drop((await pendingIds()).filter((id) => id < DAILY_BASE && !wanted.has(id)));
  for (const a of list) if (a.reminderMinutes != null) await syncReminder(a);
}

/** Neutros: podem aparecer na tela de bloqueio. */
export const DAILY_TEXT = { title: 'Um momento para você', body: 'Se quiser, anote como está sendo o dia.' };
export const LETTER_TEXT = { title: 'Algo para você', body: 'Chegou o dia de abrir uma coisa que você guardou.' };

const GROUPS = {
  diario: { from: DAILY_BASE, to: LETTER_BASE, text: DAILY_TEXT },
  cartas: { from: LETTER_BASE, to: 2 ** 31, text: LETTER_TEXT },
} as const;

let queue: Promise<void> = Promise.resolve();
/**
 * Troca todos os avisos de um grupo pelos de `plan` (vazio cancela tudo). Uma troca por vez: duas ao
 * mesmo tempo poderiam reagendar o que a outra acabou de cancelar.
 */
export function syncNotices(group: keyof typeof GROUPS, plan: Array<{ id: number; at: Date; letterId?: string }>): Promise<void> {
  queue = queue.then(() => applyNotices(group, plan)).catch(() => undefined);
  return queue;
}
async function applyNotices(group: keyof typeof GROUPS, plan: Array<{ id: number; at: Date; letterId?: string }>) {
  const { from, to, text } = GROUPS[group];
  const mine = (id: number) => id >= from && id < to;
  const d = dev();
  if (d) {
    for (const k of Object.keys(d.scheduled)) if (mine(Number(k))) delete d.scheduled[Number(k)];
    for (const p of plan) d.scheduled[p.id] = { at: p.at.toISOString(), ...text };
  }
  if (!native()) return;
  await drop((await pendingIds()).filter(mine));
  await send(group, plan.map((p) => ({ id: p.id, at: p.at, ...text, extra: p.letterId ? { letterId: p.letterId } : { daily: true } })));
}

/** Chave que muda quando algo que afeta os lembretes muda (para reagendar só quando preciso). */
export function remindersKey(list: Appointment[]): string {
  return list
    .map((a) => [a.id, a.status, a.date, a.time, a.reminderMinutes, a.reminderShowsType, a.forWhom, a.professionalGender, a.professional].join('|'))
    .sort()
    .join('\n');
}

/** Tocar na notificação abre a consulta, a carta ou, no lembrete diário, o registro de humor. */
export async function onReminderTap(open: { appointment: (id: string) => void; letter: (id: string) => void; daily: () => void }) {
  if (!native()) return;
  await LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
    const x = e.notification?.extra ?? {};
    if (x.appointmentId) open.appointment(String(x.appointmentId));
    else if (x.letterId) open.letter(String(x.letterId));
    else if (x.daily) open.daily();
  });
}
