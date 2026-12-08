/**
 * Círculo das Relações (1.17): leitura DESCRITIVA da sua experiência nas relações.
 *
 * Princípios (ver docs/PESQUISA.md §12):
 * - Duas dimensões que não se misturam: PROXIMIDADE (o anel, modelo de comboio social de
 *   Kahn & Antonucci) e COMO VOCÊ SE SENTE nela (cor). E como se sente tem duas perguntas
 *   separadas — o quanto faz bem, o quanto causa mal-estar — porque relações ambivalentes
 *   (as duas coisas) existem e importam (Uchino et al., 2001; 2004). Nada é somado numa nota.
 * - Nunca classifica a pessoa: os textos falam da relação e da percepção de quem registra,
 *   naquela data ("me faz bem", "mal-estar"), não de alguém "bom" ou "ruim".
 * - História: cada atualização é um momento datado; o estado de hoje é o mais recente.
 *   Nada é apagado ao mudar.
 * - Associação com o humor é contagem de registros, sem causa, e só com registros suficientes.
 */
import type { MoodEntry, Person, PersonGroup, RelationRing, RelationState } from './schema';
import { valenceIndex } from './valence';

export const RING_LABELS: Record<RelationRing, { label: string; hint: string }> = {
  inner: { label: 'Muito perto', hint: 'Tão próxima que é difícil imaginar a vida sem.' },
  middle: { label: 'Perto', hint: 'Próxima e importante, mas não tanto quanto as do centro.' },
  outer: { label: 'Mais longe', hint: 'Faz parte da sua vida, com menos proximidade.' },
  outside: { label: 'Fora do círculo', hint: 'Já não faz parte da sua vida agora, ou está distante.' },
};
/** Ordem de dentro para fora (0 = centro). */
export const RING_ORDER: Record<RelationRing, number> = { inner: 0, middle: 1, outer: 2, outside: 3 };

export const GROUP_LABELS: Record<PersonGroup, string> = {
  familia: 'Família',
  parceria: 'Parceria amorosa',
  amizade: 'Amizade',
  trabalho: 'Trabalho',
  estudos: 'Estudos',
  cuidado: 'Saúde e cuidado',
  outro: 'Outro',
};

export const LEVEL_LABELS = ['Nada', 'Um pouco', 'Moderadamente', 'Muito'] as const;

/** Como a relação está sendo vivida, a partir das duas perguntas. */
export type Tone = 'good' | 'hard' | 'mixed' | 'faint';
export function tone(s: Pick<RelationState, 'support' | 'strain'>): Tone {
  if (s.support >= 2 && s.strain >= 2) return 'mixed';
  if (s.support > s.strain) return 'good';
  if (s.strain > s.support) return 'hard';
  return 'faint';
}
export const TONE_LABELS: Record<Tone, string> = {
  good: 'Me faz bem',
  hard: 'Me causa mal-estar',
  mixed: 'As duas coisas',
  faint: 'Pouco de um e de outro',
};
/** 0–3: a mais forte das duas percepções (o "halo"). */
export const intensity = (s: Pick<RelationState, 'support' | 'strain'>) => Math.max(s.support, s.strain);

/** Momentos em ordem de data. */
export const historyOf = (p: Pick<Person, 'history'>) => [...p.history].sort((a, b) => a.date.localeCompare(b.date));

/** Como a relação estava numa data (o momento mais recente até ela). Sem data: o atual. */
export function stateAt(p: Pick<Person, 'history'>, date?: string): RelationState | undefined {
  const h = historyOf(p);
  if (!date) return h[h.length - 1];
  let out: RelationState | undefined;
  for (const x of h) if (x.date <= date) out = x;
  return out;
}

/** Grava um momento: substitui o da mesma data, mantém o resto (e a ordem). */
export function withState(history: RelationState[], next: RelationState): RelationState[] {
  return [...history.filter((h) => h.date !== next.date), next].sort((a, b) => a.date.localeCompare(b.date));
}

/* ------------------------------------------------------------------ */
/* Posições no círculo                                                 */
/* ------------------------------------------------------------------ */

/** Raio de cada anel, de 0 (centro) a 1 (borda do desenho). */
export const RING_RADIUS: Record<RelationRing, number> = { inner: 0.3, middle: 0.53, outer: 0.76, outside: 0.95 };
const GROUP_ORDER: PersonGroup[] = ['familia', 'parceria', 'amizade', 'trabalho', 'estudos', 'cuidado', 'outro'];

/**
 * Ângulo FIXO de cada pessoa (graus, 0 = topo, sentido horário): agrupado por tipo de
 * relação e, dentro dele, por nome. Como não depende do anel, mudar de proximidade aparece
 * como um movimento para dentro ou para fora — na mesma direção — e dá para comparar datas.
 */
export function angles(people: Array<Pick<Person, 'id' | 'name' | 'group'>>): Map<string, number> {
  const sorted = [...people].sort(
    (a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id),
  );
  const out = new Map<string, number>();
  const n = sorted.length;
  // Meio passo de deslocamento: ninguém fica exatamente no topo, onde estão os nomes dos anéis.
  sorted.forEach((p, i) => out.set(p.id, n ? ((i + 0.5) * 360) / n : 0));
  return out;
}

export interface Placed {
  id: string;
  ring: RelationRing;
  /** Graus, 0 = topo, sentido horário. */
  angle: number;
  /** 0–1. Vizinhos no mesmo anel alternam um pouco para dentro e para fora. */
  r: number;
  state: RelationState;
}

/** Quem tem lugar no círculo numa data (ou hoje), com a posição de cada um. */
export function layout(people: Person[], date?: string): Placed[] {
  const ang = angles(people);
  const placed = people.map((p) => ({ p, s: stateAt(p, date) })).filter((x): x is { p: Person; s: RelationState } => !!x.s);
  const byRing = new Map<RelationRing, Array<{ p: Person; s: RelationState }>>();
  for (const x of placed) byRing.set(x.s.ring, [...(byRing.get(x.s.ring) ?? []), x]);
  const out: Placed[] = [];
  for (const [ring, list] of byRing) {
    const ordered = [...list].sort((a, b) => ang.get(a.p.id)! - ang.get(b.p.id)!);
    // Só alterna quando há gente suficiente no anel para os pontos se tocarem.
    const crowded = ordered.length > (ring === 'inner' ? 5 : 9);
    ordered.forEach(({ p, s }, i) => out.push({ id: p.id, ring, angle: ang.get(p.id)!, r: RING_RADIUS[ring] + (crowded ? (i % 2 ? 0.045 : -0.045) : 0), state: s }));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Mudanças e leituras                                                 */
/* ------------------------------------------------------------------ */

export type ChangeKind = 'entered' | 'closer' | 'farther' | 'left' | 'returned';
export interface RelationChange {
  id: string;
  kind: ChangeKind | null;
  before?: RelationState;
  after: RelationState;
  /** Diferença no "faz bem" e no "mal-estar" (depois − antes). */
  dSupport: number;
  dStrain: number;
}

/** O que mudou entre duas datas, por pessoa (só quem tem algum momento até `to`). */
export function changesBetween(people: Person[], from: string, to?: string): RelationChange[] {
  const out: RelationChange[] = [];
  for (const p of people) {
    const after = stateAt(p, to);
    if (!after) continue;
    const before = stateAt(p, from);
    let kind: ChangeKind | null = null;
    if (!before) kind = after.ring === 'outside' ? null : 'entered';
    else if (before.ring !== 'outside' && after.ring === 'outside') kind = 'left';
    else if (before.ring === 'outside' && after.ring !== 'outside') kind = 'returned';
    else if (RING_ORDER[after.ring] < RING_ORDER[before.ring]) kind = 'closer';
    else if (RING_ORDER[after.ring] > RING_ORDER[before.ring]) kind = 'farther';
    out.push({ id: p.id, kind, before, after, dSupport: before ? after.support - before.support : 0, dStrain: before ? after.strain - before.strain : 0 });
  }
  return out;
}

export interface CircleReading {
  /** Perto (centro ou meio) e com mal-estar moderado ou muito — sem ser "as duas coisas". */
  closeStrain: string[];
  /** As duas coisas: faz bem e causa mal-estar (moderado ou muito). */
  mixed: string[];
  /** Mais longe ou fora, mas que fazem bem — ou já fizeram (em algum momento, "muito" ou "moderadamente"). */
  distantGood: string[];
  /** Ainda sem lugar no círculo (adicionadas pelo registro de humor, por exemplo). */
  unplaced: string[];
}

export function readCircle(people: Person[]): CircleReading {
  const out: CircleReading = { closeStrain: [], mixed: [], distantGood: [], unplaced: [] };
  for (const p of people) {
    const s = stateAt(p);
    if (!s) {
      out.unplaced.push(p.id);
      continue;
    }
    const near = s.ring === 'inner' || s.ring === 'middle';
    if (tone(s) === 'mixed') out.mixed.push(p.id);
    else if (near && s.strain >= 2) out.closeStrain.push(p.id);
    if ((s.ring === 'outer' || s.ring === 'outside') && (s.support >= 2 || p.history.some((h) => h.support >= 2))) out.distantGood.push(p.id);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Pessoas nos registros de humor                                      */
/* ------------------------------------------------------------------ */

/** Mínimo de registros para mostrar a distribuição de uma pessoa (abaixo disso, só a contagem). */
export const MIN_MOOD_RECORDS = 3;

export interface PersonMood {
  id: string;
  records: number;
  dates: number;
  /** Proporção de registros em cada nível, de −2 a +2 (soma 1). */
  shares: number[];
  /** Índice de valência dos registros com a pessoa (média por data, −2…+2). */
  index: number | null;
}

/** Os registros de humor em que cada pessoa foi marcada — contagem descritiva, sem causa. */
export function moodByPerson(entries: Pick<MoodEntry, 'at' | 'valence' | 'personIds'>[], ids?: string[]): PersonMood[] {
  const by = new Map<string, Array<Pick<MoodEntry, 'at' | 'valence'>>>();
  for (const m of entries) for (const id of m.personIds ?? []) if (!ids || ids.includes(id)) by.set(id, [...(by.get(id) ?? []), m]);
  return [...by.entries()]
    .map(([id, list]) => {
      const shares = [0, 0, 0, 0, 0];
      for (const m of list) shares[m.valence + 2] += 1 / list.length;
      const idx = valenceIndex(list);
      return { id, records: list.length, dates: idx.dates, shares, index: idx.index };
    })
    .sort((a, b) => b.records - a.records);
}

/** Primeiro nome (para o rótulo no círculo). */
export const shortName = (name: string, max = 12) => {
  const words = name.trim().split(/\s+/);
  // "Dra. Helena", "Tia Rô": um primeiro termo curto não basta para reconhecer.
  const first = words.length > 1 && words[0].length <= 4 ? `${words[0]} ${words[1]}` : (words[0] ?? '');
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
};
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
