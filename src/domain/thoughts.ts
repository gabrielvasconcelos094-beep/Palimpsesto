/**
 * Pensamentos de morte e autolesão: rótulos e resumos DESCRITIVOS.
 *
 * O que este módulo nunca faz: somar, pontuar, ordenar por gravidade, classificar risco
 * ou mudar o que é mostrado conforme o conteúdo. Pensamentos suicidas variam muito em
 * poucas horas (Kleiman et al., 2017); um registro isolado não diz se alguém está seguro.
 * Registrar com frequência não aumenta esses pensamentos (Coppersmith et al., 2022).
 */
import type { AgendaItem, HardThought, MoodEntry, ThoughtKind } from './schema';
import { addDays, dayKey, startOfWeek } from './util';
import { dayResult } from './valence';

export const THOUGHT_LABELS: Record<ThoughtKind, string> = {
  morte: 'Pensei sobre a morte',
  nao_existir: 'Desejei não existir ou não acordar',
  suicidio: 'Pensei em me matar',
  como: 'Pensei em como faria',
  intencao: 'Senti vontade de agir',
  autolesao_vontade: 'Tive vontade de me machucar',
  autolesao: 'Me machuquei',
};
/** Dois grupos só para organizar a tela; a ordem não é uma escala. */
export const THOUGHT_GROUPS: Array<{ title: string; kinds: ThoughtKind[] }> = [
  { title: 'Pensamentos', kinds: ['morte', 'nao_existir', 'suicidio', 'como', 'intencao'] },
  { title: 'Autolesão', kinds: ['autolesao_vontade', 'autolesao'] },
];
export const THOUGHT_DURATION_LABELS = {
  instantes: 'Instantes',
  menos_1h: 'Menos de 1 hora',
  horas: 'Algumas horas',
  maior_parte: 'A maior parte do dia',
} as const;

export const isSelfHarm = (k: ThoughtKind) => k === 'autolesao_vontade' || k === 'autolesao';

export interface ThoughtWeek {
  /** Início da semana (AAAA-MM-DD). */
  start: string;
  /** Datas com algum registro de pensamentos (de morte, de não existir, suicidas). */
  thoughtDays: number;
  /** Datas com algum registro de autolesão (vontade ou ato). */
  selfHarmDays: number;
}

/**
 * Por semana: em quantas DATAS houve registro de cada grupo. Contar datas (e não
 * registros) evita que um dia com muitos registros pese mais — e não há pontuação.
 */
export function weeklyDays(list: HardThought[], today: Date, weeks = 12, weekStartsOn: 0 | 1 = 1): ThoughtWeek[] {
  const first = startOfWeek(addDays(today, -7 * (weeks - 1)), weekStartsOn);
  const out: ThoughtWeek[] = [];
  for (let w = 0; w < weeks; w++) {
    const s = addDays(first, 7 * w);
    const from = dayKey(s);
    const to = dayKey(addDays(s, 6));
    const inWeek = list.filter((x) => x.at.slice(0, 10) >= from && x.at.slice(0, 10) <= to);
    const days = (pred: (x: HardThought) => boolean) => new Set(inWeek.filter(pred).map((x) => x.at.slice(0, 10))).size;
    out.push({ start: from, thoughtDays: days((x) => x.kinds.some((k) => !isSelfHarm(k))), selfHarmDays: days((x) => x.kinds.some(isSelfHarm)) });
  }
  return out;
}

/** O humor registrado na mesma data: resultado do dia (a regra do calendário), emoções e contextos. */
export function sameDayMood(entries: MoodEntry[], date: string) {
  const list = entries.filter((m) => m.at.slice(0, 10) === date);
  return {
    records: list.length,
    result: dayResult(list.map((m) => m.valence)),
    emotionIds: [...new Set(list.flatMap((m) => m.emotionIds))],
    tags: [...new Set(list.flatMap((m) => m.tags))],
  };
}

/** Assunto da pauta que junta os registros (1.16): um só, aberto até ser conversado. */
export const THOUGHT_AGENDA_TEXT = 'Pensamentos de morte ou de me machucar';
export const thoughtAgendaText = (n: number) => `${THOUGHT_AGENDA_TEXT} (${n === 1 ? 'em 1 data' : `em ${n} datas`})`;

/**
 * O que gravar na pauta ao registrar pensamentos numa data: acrescenta a data ao assunto
 * aberto (ainda não conversado) ou cria um novo. O texto só é refeito enquanto for o do app.
 */
export function thoughtAgendaUpdate(agenda: AgendaItem[], date: string): { id: string | null; text: string; dates: string[] } {
  const open = agenda.find((a) => a.source === 'thoughts' && !a.doneAt);
  const dates = [...new Set([...(open?.dates ?? []), date])].sort().slice(-60);
  const text = !open || open.text.startsWith(THOUGHT_AGENDA_TEXT) ? thoughtAgendaText(dates.length) : open.text;
  return { id: open?.id ?? null, text, dates };
}

/** Registros de pensamentos de um dia, em ordem de horário. */
export const thoughtsOn = (list: HardThought[], date: string) => list.filter((x) => x.at.slice(0, 10) === date).sort((a, b) => a.at.localeCompare(b.at));

/** Datas com algum registro, num intervalo (inclusive). */
export const thoughtDaySet = (list: HardThought[], from = '', to = '9999') => new Set(list.map((x) => x.at.slice(0, 10)).filter((d) => d >= from && d <= to));

/** Registros num intervalo de datas (inclusive), em ordem de horário. */
export const thoughtsBetween = (list: HardThought[], from: string, to: string) =>
  list.filter((x) => x.at.slice(0, 10) >= from && x.at.slice(0, 10) <= to).sort((a, b) => a.at.localeCompare(b.at));

/**
 * Datas do período com registro que não estão em nenhum assunto da pauta criado para
 * esses registros (aberto ou já conversado). A pauta guarda só datas; a fonte de verdade
 * continua sendo o registro — isto mostra o que ficou de fora (registros anteriores à 1.16,
 * feitos com a opção desligada, ou que voltaram com "Desfazer").
 */
export function thoughtDatesMissingFromAgenda(agenda: AgendaItem[], list: HardThought[], from: string, to: string): string[] {
  const covered = new Set(agenda.filter((a) => a.source === 'thoughts').flatMap((a) => a.dates));
  return [...thoughtDaySet(list, from, to)].filter((d) => !covered.has(d)).sort();
}

/**
 * O assunto aberto depois que registros mudaram de data ou foram excluídos: tira as datas
 * que já não têm registro e, se a data de um registro mudou, leva a nova junto.
 * Devolve null quando não há o que mudar; `remove` quando o assunto (do app) ficou vazio.
 */
export function thoughtAgendaReconcile(agenda: AgendaItem[], list: HardThought[], moved?: { from: string; to: string }): { id: string; text: string; dates: string[]; remove: boolean } | null {
  const open = agenda.find((a) => a.source === 'thoughts' && !a.doneAt);
  if (!open) return null;
  const has = new Set(list.map((x) => x.at.slice(0, 10)));
  let dates = open.dates.filter((d) => has.has(d));
  if (moved && open.dates.includes(moved.from) && has.has(moved.to)) dates = [...new Set([...dates, moved.to])].sort();
  if (dates.length === open.dates.length && dates.every((d, i) => d === open.dates[i])) return null;
  const auto = open.text.startsWith(THOUGHT_AGENDA_TEXT);
  return { id: open.id, text: auto && dates.length ? thoughtAgendaText(dates.length) : open.text, dates, remove: auto && !dates.length };
}

/** Quantas datas de cada tipo, no período — descritivo, na ordem fixa dos tipos. */
export function kindDates(list: HardThought[]): Array<{ kind: ThoughtKind; dates: number }> {
  const by = new Map<ThoughtKind, Set<string>>();
  for (const x of list) for (const k of x.kinds) by.set(k, (by.get(k) ?? new Set()).add(x.at.slice(0, 10)));
  return (Object.keys(THOUGHT_LABELS) as ThoughtKind[]).filter((k) => by.has(k)).map((k) => ({ kind: k, dates: by.get(k)!.size }));
}
