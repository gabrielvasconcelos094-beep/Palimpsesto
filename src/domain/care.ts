/**
 * Consultas e medicamentos: regras puras (sem interface), para testar à parte.
 */
import { history, score } from './assessments';
import type { AgendaItem, AppData, Appointment, Medication } from './schema';
import { sleepSummary } from './sleep';
import { valenceIndex } from './valence';

/** Área (para frases como "consulta de psiquiatria"). */
export const PROFESSION_LABELS: Record<Appointment['forWhom'], string> = { psiquiatria: 'Psiquiatria', psicologia: 'Psicologia', outro: 'Outro profissional' };

type Gender = 'f' | 'm' | null | undefined;
/**
 * Quem atende — o nome certo para a PESSOA, não para a área: "Psiquiatra" (serve para os
 * dois gêneros), "Psicóloga" ou "Psicólogo" (ou "Psicóloga(o)" se não informado).
 */
export function whoLabel(forWhom: Appointment['forWhom'] | 'ambos', gender?: Gender): string {
  if (forWhom === 'psiquiatria') return 'Psiquiatra';
  if (forWhom === 'psicologia') return gender === 'm' ? 'Psicólogo' : gender === 'f' ? 'Psicóloga' : 'Psicóloga(o)';
  if (forWhom === 'ambos') return 'Ambos';
  return 'Outro profissional';
}
/** "a psicóloga", "o psicólogo", "a(o) psiquiatra"… para usar no meio de frases. */
export function whoWithArticle(forWhom: Appointment['forWhom'], gender?: Gender): string {
  const w = whoLabel(forWhom, gender).toLowerCase();
  if (forWhom === 'outro') return 'o outro profissional';
  return gender === 'f' ? `a ${w}` : gender === 'm' ? `o ${w}` : forWhom === 'psiquiatria' ? `a(o) ${w}` : `a(o) ${w}`;
}
/** Título de uma consulta: "Psicóloga · Dra. Helena". */
export function apptTitle(a: Pick<Appointment, 'forWhom' | 'professionalGender' | 'professional'>) {
  if (a.forWhom === 'outro') return a.professional || 'Outro profissional';
  return `${whoLabel(a.forWhom, a.professionalGender)}${a.professional ? ` · ${a.professional}` : ''}`;
}
/** Gênero informado na consulta mais recente de psicologia (para rótulos da pauta). */
export function lastGender(list: Appointment[], forWhom: Appointment['forWhom']): Gender {
  return [...list].filter((a) => a.forWhom === forWhom && a.professionalGender).sort((a, b) => b.date.localeCompare(a.date))[0]?.professionalGender;
}
export const REQUEST_LABELS: Record<Appointment['requests'][number], string> = {
  receita: 'Receita',
  atestado: 'Atestado ou declaração',
  exames: 'Pedido de exames',
  relatorio: 'Relatório ou laudo',
  outro: 'Outro pedido',
};
export const STOP_REASON_LABELS: Record<NonNullable<Medication['stopReason']>, string> = {
  efeitos: 'Efeitos colaterais',
  sem_efeito: 'Não fez o efeito esperado',
  melhora: 'Melhora / fim do tratamento',
  troca: 'Troca por outro',
  custo: 'Custo ou acesso',
  outro: 'Outro motivo',
  nao_lembra: 'Não me lembro',
};
export const REMINDER_OPTIONS: Array<{ minutes: number; label: string }> = [
  { minutes: 30, label: '30 min antes' },
  { minutes: 60, label: '1 h antes' },
  { minutes: 120, label: '2 h antes' },
  { minutes: 1440, label: '1 dia antes' },
];

/** Momento da consulta (hora local). Sem horário: meio-dia, só para ordenar. */
export function apptTime(a: Pick<Appointment, 'date' | 'time'>): Date {
  return new Date(`${a.date}T${a.time ?? '12:00'}:00`);
}

/** Quando o lembrete deve tocar. Sem horário marcado, avisa às 8h do dia (menos a antecedência, se for de 1 dia). */
export function reminderTime(a: Pick<Appointment, 'date' | 'time' | 'reminderMinutes'>): Date | null {
  if (a.reminderMinutes == null) return null;
  const base = new Date(`${a.date}T${a.time ?? '08:00'}:00`);
  const mins = a.time ? a.reminderMinutes : a.reminderMinutes >= 1440 ? a.reminderMinutes : 0;
  return new Date(base.getTime() - mins * 60000);
}

export function reminderText(a: Pick<Appointment, 'time' | 'forWhom' | 'professional' | 'reminderShowsType'> & { professionalGender?: Appointment['professionalGender'] }) {
  const when = a.time ? `às ${a.time}` : 'hoje';
  if (!a.reminderShowsType) return { title: 'Lembrete', body: `Você tem um compromisso ${when}.` };
  const who =
    a.forWhom === 'outro' ? 'Consulta' : a.forWhom === 'psicologia' ? (a.professionalGender ? `Sessão com ${whoWithArticle('psicologia', a.professionalGender)}` : 'Sessão de psicologia') : 'Consulta de psiquiatria';
  return { title: 'Lembrete de consulta', body: `${who} ${when}${a.professional ? ` com ${a.professional}` : ''}.` };
}

export function upcoming(list: Appointment[], now = new Date()): Appointment[] {
  // Agendadas de hoje em diante (a de hoje continua aqui até ser marcada como realizada).
  const today = localDay(now);
  return list
    .filter((a) => a.status === 'scheduled' && a.date >= today)
    .sort((a, b) => apptTime(a).getTime() - apptTime(b).getTime());
}

export function past(list: Appointment[], now = new Date()): Appointment[] {
  const up = new Set(upcoming(list, now).map((a) => a.id));
  return list.filter((a) => !up.has(a.id)).sort((a, b) => apptTime(b).getTime() - apptTime(a).getTime());
}

/** Última consulta realizada antes de `before`, do mesmo tipo (ou de qualquer tipo). */
/**
 * A última consulta que ACONTECEU antes de `before`: marcada como realizada — ou, se a
 * pessoa esqueceu de marcar, uma não cancelada já passada que tem anotações (o que foi
 * dito ou combinado). Sem isso, esquecer de marcar fazia aparecerem os combinados de
 * duas sessões atrás.
 */
export function lastDone(list: Appointment[], before: string, forWhom?: Appointment['forWhom']): Appointment | undefined {
  const held = (a: Appointment) => a.status === 'done' || (a.status === 'scheduled' && !!(a.agreements.trim() || a.observations.trim()));
  return list
    .filter((a) => held(a) && a.date < before && (!forWhom || a.forWhom === forWhom))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
}

/**
 * Combinados para lembrar no dia a dia: os da consulta mais recente que aconteceu, de cada
 * tipo, enquanto não houver outra depois dela e por até 60 dias.
 */
export function standingAgreements(list: Appointment[], today: string): Appointment[] {
  const limit = new Date(today + 'T12:00:00');
  limit.setDate(limit.getDate() - 60);
  const since = `${limit.getFullYear()}-${String(limit.getMonth() + 1).padStart(2, '0')}-${String(limit.getDate()).padStart(2, '0')}`;
  const out: Appointment[] = [];
  for (const who of ['psicologia', 'psiquiatria', 'outro'] as const) {
    const last = lastDone(list, today + '~', who); // inclui a de hoje, se já aconteceu
    if (last && last.agreements.trim() && last.date >= since) out.push(last);
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/** Assuntos em aberto que valem para esta consulta ("ambos" vale para psiquiatria e psicologia). */
export function agendaFor(agenda: AgendaItem[], a: Pick<Appointment, 'forWhom'>): AgendaItem[] {
  return agenda
    .filter((x) => !x.doneAt && (x.forWhom === a.forWhom || (x.forWhom === 'ambos' && a.forWhom !== 'outro')))
    .sort((x, y) => x.createdAt.localeCompare(y.createdAt));
}

export const currentDose = (m: Medication) => m.doses[m.doses.length - 1];

/** Parou de tomar (com data conhecida ou não). */
export const hasStopped = (m: Pick<Medication, 'endDate' | 'endUnknown'>) => !!m.endDate || m.endUnknown;

/**
 * Em uso: começou (ou não se sabe quando — então é passado) e não parou.
 * Datas aproximadas comparam como texto: "2026-11" < "2026-11-28", então um fim
 * informado só pelo mês atual já conta como parado.
 */
export const isActive = (m: Medication, today: string) =>
  (m.startDate == null || m.startDate <= today) && !m.endUnknown && (!m.endDate || m.endDate > today);

export function activeMeds(list: Medication[], today: string) {
  return list.filter((m) => isActive(m, today)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}
/** Anteriores, do mais recente ao mais antigo; sem nenhuma data conhecida, por último. */
export function pastMeds(list: Medication[], today: string) {
  const key = (m: Medication) => m.endDate ?? m.startDate ?? '';
  return list.filter((m) => !isActive(m, today)).sort((a, b) => key(b).localeCompare(key(a)) || a.name.localeCompare(b.name, 'pt-BR'));
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTHS_SHORT = ['jan.', 'fev.', 'mar.', 'abr.', 'maio', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];

/** Precisão de uma data aproximada. */
export type DatePrecision = 'day' | 'month' | 'year' | 'unknown';
export const precisionOf = (d: string | null): DatePrecision => (d == null ? 'unknown' : d.length === 4 ? 'year' : d.length === 7 ? 'month' : 'day');

/** "12 de março de 2019", "março de 2019", "2019" ou o texto para data desconhecida. */
export function fmtFuzzy(d: string | null, o: { short?: boolean; unknown?: string } = {}): string {
  if (d == null) return o.unknown ?? 'data desconhecida';
  const [y, m, day] = d.split('-');
  const names = o.short ? MONTHS_SHORT : MONTHS;
  if (!m) return y;
  if (!day) return `${names[Number(m) - 1]} de ${y}`;
  return `${Number(day)} de ${names[Number(m) - 1]} de ${y}`;
}

/** Dose como texto, sem inventar nada quando ela não é lembrada. */
export const doseLabel = (d: Pick<Medication['doses'][number], 'dose' | 'doseUnknown'>) => (d.doseUnknown || !d.dose.trim() ? 'dose desconhecida' : d.dose);

/** Período de uso em texto ("mar. de 2019 a 2021", "desde 2020", "início desconhecido…"). */
export function periodLabel(m: Medication, today: string): string {
  const start = fmtFuzzy(m.startDate, { short: true, unknown: 'início desconhecido' });
  if (isActive(m, today)) return m.startDate ? `desde ${start}` : start;
  const end = m.endDate ? fmtFuzzy(m.endDate, { short: true }) : 'fim desconhecido';
  return `${start} a ${end}`;
}

/** Mudanças de medicação num intervalo (início, mudança de dose, suspensão), em ordem. */
export function medChanges(list: Medication[], from: string, to: string) {
  const out: Array<{ date: string; med: Medication; kind: 'start' | 'dose' | 'stop'; text: string }> = [];
  for (const m of list) {
    m.doses.forEach((d, i) => {
      // Mudanças sem data não podem ser situadas num período: ficam só no histórico do remédio.
      if (d.date == null || d.date < from || d.date > to) return;
      out.push({ date: d.date, med: m, kind: i === 0 ? 'start' : 'dose', text: `${doseLabel(d)}${d.schedule ? ` — ${d.schedule}` : ''}${d.note ? ` (${d.note})` : ''}` });
    });
    if (m.endDate && m.endDate >= from && m.endDate <= to) out.push({ date: m.endDate, med: m, kind: 'stop', text: stopText(m) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Um resumo do período desde a última consulta, para o preparo. */
export function sinceSummary(data: AppData, from: string, to: string) {
  const entries = data.moodEntries.filter((m) => m.at.slice(0, 10) >= from && m.at.slice(0, 10) <= to);
  const idx = valenceIndex(entries);
  const sleep = sleepSummary(
    data.sleepLogs.filter((s) => s.date >= from && s.date <= to),
    entries,
  );
  const last = (ins: 'phq9' | 'gad7') => history(data.assessments, ins).filter((a) => a.date >= from && a.date <= to).pop();
  const phq = last('phq9');
  const gad = last('gad7');
  return {
    records: idx.records,
    dates: idx.dates,
    index: idx.index,
    sleepMedian: sleep.median,
    nights: sleep.logged,
    phq9: phq ? { score: score(phq), date: phq.date } : null,
    gad7: gad ? { score: score(gad), date: gad.date } : null,
    events: data.events.filter((e) => (e.endDate ?? e.date) >= from && e.date <= to).length,
    medChanges: medChanges(data.medications, from, to).length,
    /** Datas com registro de pensamentos de morte ou autolesão (só a contagem; o detalhe fica no registro). */
    thoughtDates: new Set((data.hardThoughts ?? []).filter((x) => x.at.slice(0, 10) >= from && x.at.slice(0, 10) <= to).map((x) => x.at.slice(0, 10))).size,
  };
}

function localDay(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Motivo da interrupção + observações (o que existir), num texto só. */
export function stopText(m: Pick<Medication, 'stopReason' | 'stopNote'>): string {
  return [m.stopReason ? STOP_REASON_LABELS[m.stopReason] : '', (m.stopNote ?? '').trim()].filter(Boolean).join(' — ');
}

/**
 * Acrescenta uma mudança de dose ao histórico. A primeira dose (a inicial) fica sempre em
 * primeiro. Com data, entra antes da primeira mudança DATADA posterior a ela (ou no fim);
 * sem data, entra no fim — é a dose informada agora. Mudanças sem data nunca são movidas:
 * a posição delas no tempo é desconhecida, então fica a ordem em que foram registradas.
 */
export function insertDose(doses: Medication['doses'], added: Medication['doses'][number]): Medication['doses'] {
  if (added.date == null) return [...doses, added];
  const i = doses.findIndex((d, k) => k > 0 && d.date != null && d.date > added.date!);
  return i < 0 ? [...doses, added] : [...doses.slice(0, i), added, ...doses.slice(i)];
}

