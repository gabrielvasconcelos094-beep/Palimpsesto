/**
 * Releitura de uma semana ou de um mês (1.19): junta o que a pessoa escreveu em lugares
 * diferentes, na ordem em que aconteceu. Não avalia, não compara com metas e não escolhe os
 * trechos pelo humor: a amostra de notas é espaçada no tempo, sem destacar os piores dias.
 */
import type { AppData, Discovery, Experience, LifeEvent, Review } from './schema';
import { nights } from './sleep';
import { addDays, dayKey, fromDayKey } from './util';
import { dayMeans, dayResult, monthRange, weekRange } from './valence';

export type ReviewKind = Review['kind'];

export interface ReviewDay {
  day: string;
  /** Resultado do dia (−2…+2) ou null: dia sem registro, que não conta como neutro. */
  result: number | null;
  future: boolean;
}

export interface PeriodReview {
  kind: ReviewKind;
  from: string;
  to: string;
  days: ReviewDay[];
  records: number;
  dates: number;
  /** Quantas datas em cada resultado (−2…+2). */
  byResult: number[];
  emotions: Array<{ id: string; count: number }>;
  events: LifeEvent[];
  experiences: Experience[];
  words: Array<{ id: string; at: string; valence: number; note: string }>;
  /** Total de notas no período (a amostra pode ser menor). */
  notes: number;
  helped: Array<{ id: string; name: string; times: number }>;
  discoveries: Discovery[];
  answers: Array<{ questionId: string; question: string; text: string }>;
  sleep: { nights: number; median: number | null };
  thoughtDates: number;
  empty: boolean;
}

export const REVIEW_WORDS = 5;
const NOTE_MIN = 12;

export function reviewRange(kind: ReviewKind, day: string, weekStartsOn: 0 | 1 = 1) {
  return kind === 'week' ? weekRange(day, weekStartsOn) : monthRange(day.slice(0, 7));
}

/** Um dia dentro do período anterior (−1) ou seguinte (+1). */
export function shiftReview(kind: ReviewKind, from: string, dir: -1 | 1): string {
  const d = fromDayKey(from);
  return dayKey(kind === 'week' ? addDays(d, 7 * dir) : new Date(d.getFullYear(), d.getMonth() + dir, 1));
}

/** Até `max` itens espaçados por igual (primeiro e último incluídos). */
export function spaced<T>(list: T[], max: number): T[] {
  if (list.length <= max) return list;
  return Array.from({ length: max }, (_, i) => list[Math.round((i * (list.length - 1)) / (max - 1))]);
}

/** O texto já escrito para o período. Tolera a mudança do primeiro dia da semana. */
export function findReview(reviews: Review[], kind: ReviewKind, from: string, to: string): Review | undefined {
  return reviews.find((r) => r.kind === kind && r.start >= from && r.start <= to);
}

/** Dia local de um instante UTC. */
const localDay = (iso: string) => dayKey(new Date(iso));

export function buildReview(data: AppData, kind: ReviewKind, day: string, today = dayKey(new Date())): PeriodReview {
  const { from, to } = reviewRange(kind, day, data.preferences.weekStartsOn);
  const within = (d: string) => d >= from && d <= to;
  const moods = data.moodEntries.filter((m) => within(m.at.slice(0, 10))).sort((a, b) => a.at.localeCompare(b.at));
  const means = dayMeans(moods);
  const days: ReviewDay[] = [];
  const byResult = [0, 0, 0, 0, 0];
  for (let d = fromDayKey(from), k = from; k <= to; d = addDays(d, 1), k = dayKey(d)) {
    const v = means.get(k)?.values;
    const result = v ? dayResult(v) : null;
    if (result !== null) byResult[result + 2]++;
    days.push({ day: k, result, future: k > today });
  }
  const emo = new Map<string, number>();
  for (const m of moods) for (const e of m.emotionIds) emo.set(e, (emo.get(e) ?? 0) + 1);
  const noted = moods.filter((m) => m.note.trim().length >= NOTE_MIN);
  const uses = new Map<string, number>();
  for (const u of data.uses) if (within(u.at.slice(0, 10)) && (u.outcome === 'worked' || u.outcome === 'partial')) uses.set(u.itemId, (uses.get(u.itemId) ?? 0) + 1);
  const names = new Map(data.repertoire.map((i) => [i.id, i.name]));
  const questions = new Map(data.questions.map((q) => [q.id, q.text]));
  const hours = nights(data.sleepLogs.filter((s) => within(s.date)))
    .map((n) => n.hours)
    .sort((a, b) => a - b);
  const mid = hours.length >> 1;
  const out = {
    kind,
    from,
    to,
    days,
    records: moods.length,
    dates: means.size,
    byResult,
    emotions: [...emo].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)).slice(0, 5),
    events: data.events.filter((e) => e.date <= to && (e.endDate ?? e.date) >= from).sort((a, b) => a.date.localeCompare(b.date)),
    experiences: data.experiences.filter((x) => within(x.at.slice(0, 10))).sort((a, b) => a.at.localeCompare(b.at)),
    words: spaced(noted, REVIEW_WORDS).map((m) => ({ id: m.id, at: m.at, valence: m.valence, note: m.note.trim() })),
    notes: noted.length,
    helped: [...uses].filter(([id]) => names.has(id)).map(([id, times]) => ({ id, name: names.get(id)!, times })).sort((a, b) => b.times - a.times || a.name.localeCompare(b.name)),
    discoveries: data.discoveries.filter((d) => within(d.at.slice(0, 10))).sort((a, b) => a.at.localeCompare(b.at)),
    answers: data.answers.filter((a) => a.text.trim() && within(localDay(a.updatedAt))).map((a) => ({ questionId: a.questionId, question: questions.get(a.questionId) ?? '', text: a.text.trim() })),
    sleep: { nights: hours.length, median: hours.length ? (hours.length % 2 ? hours[mid] : (hours[mid - 1] + hours[mid]) / 2) : null },
    thoughtDates: data.preferences.showHardThoughts ? new Set(data.hardThoughts.map((t) => t.at.slice(0, 10)).filter(within)).size : 0,
  };
  return { ...out, empty: !out.records && !out.events.length && !out.experiences.length && !out.discoveries.length && !out.answers.length && !out.sleep.nights && !out.thoughtDates };
}
