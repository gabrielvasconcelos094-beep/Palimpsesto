/**
 * Exportação em Markdown (1.18): seus registros como texto legível, para ler, guardar ou levar a
 * um aplicativo de notas (Obsidian, Notion, Google Docs, qualquer editor). NÃO é backup: não
 * restaura o app — para isso existe o JSON completo (ver docs/BACKUP_FORMAT.md §6).
 *
 * Cuidados:
 * - Hora local flutuante: datas e horas saem da própria string `at`, sem conversão de fuso.
 * - Nomes da escala: os escolhidos pela pessoa (`valenceLabel`/`energyLabel`).
 * - Texto livre é escapado: uma nota com "# título", "- item", "> citação", "<!--" ou crases não
 *   altera a estrutura do documento. Texto livre vai sempre em citação ("> "), nunca em tabela.
 * - Privacidade: pensamentos de morte/autolesão, nomes das pessoas do Círculo e cartas só entram
 *   se a pessoa marcar (desligados por padrão), como no PDF. Sem pensamentos, os assuntos da pauta
 *   criados a partir deles também ficam de fora. Cartas lacradas e ainda não abertas saem sem o texto.
 */
import { doseLabel, fmtFuzzy, isActive, stopText } from '../domain/care';
import { GROUP_LABELS, LEVEL_LABELS, RING_LABELS, stateAt, tone, TONE_LABELS } from '../domain/relations';
import {
  CONFIDENCE_LABELS,
  DISTORTION_LABELS,
  energyLabel,
  EVENT_LABELS,
  INDICATORS,
  SLEEP_FACTOR_LABELS,
  SLEEP_QUALITY,
  SLEEP_TROUBLE_LABELS,
  valenceLabel,
} from '../domain/scales';
import { INDICATOR_KEYS, type AppData, type MoodEntry } from '../domain/schema';
import { THOUGHT_DURATION_LABELS, THOUGHT_LABELS } from '../domain/thoughts';
import { plural } from '../domain/util';

/** Primeira linha de todo arquivo: permite à importação reconhecer o arquivo e explicar o engano. */
export const MD_MARKER = '<!-- palimpsesto-markdown v1 -->';

export const MD_SECTIONS = {
  mood: 'Diário de humor',
  experiences: 'Experiências',
  events: 'Acontecimentos da linha do tempo',
  sleep: 'Sono',
  appointments: 'Consultas',
  agenda: 'Assuntos para a consulta',
  medications: 'Medicamentos',
  discoveries: 'Descobertas',
  map: 'Respostas do Mapa',
  reviews: 'Releituras de semanas e meses',
  /** Desligados por padrão (privacidade). */
  letters: 'Cartas',
  people: 'Pessoas do Círculo das Relações (com os nomes)',
  thoughts: 'Pensamentos de morte e autolesão',
} as const;
export type MdSection = keyof typeof MD_SECTIONS;
export const MD_DEFAULT_SECTIONS: MdSection[] = ['mood', 'experiences', 'events', 'sleep', 'appointments', 'agenda', 'medications', 'discoveries', 'map', 'reviews'];
/** Nunca entram sem a pessoa marcar. */
export const MD_PRIVATE_SECTIONS: MdSection[] = ['letters', 'people', 'thoughts'];
/** Seções que seguem o período escolhido; as demais (Mapa, descobertas, medicamentos, cartas, pessoas) vão inteiras. */
export const MD_DATED_SECTIONS: MdSection[] = ['mood', 'experiences', 'events', 'sleep', 'appointments', 'agenda', 'reviews', 'thoughts'];

/* ------------------------------------------------------------------ */
/* Escape                                                               */
/* ------------------------------------------------------------------ */

/** Texto de uma linha (títulos, rótulos, listas): neutraliza ênfase, links, HTML e crases. */
export function mdInline(s: string): string {
  return s
    .replace(/\r?\n+/g, ' ')
    .replace(/[\\`*_[\]<>|]/g, (c) => `\\${c}`)
    .trim();
}

/** Neutraliza marcadores de bloco no início de uma linha (título, citação, lista, régua, numeração). */
function guardLineStart(line: string): string {
  // Numeração ("1. ") se neutraliza escapando o ponto/parêntese (dígitos não são escapáveis).
  const numbered = line.replace(/^(\s*\d{1,9})([.)])(?=\s)/, '$1\\$2');
  if (numbered !== line) return numbered;
  return line.replace(/^(\s*)(#{1,6}(?=\s|$)|[-+=~](?=\s|[-=~]*$))/, (_, sp: string, m: string) => `${sp}\\${m}`);
}

/**
 * Texto livre de várias linhas como citação, com recuo opcional (para ficar dentro de um item de
 * lista). Linhas vazias viram ">" e o parágrafo continua dentro da citação; as quebras de linha
 * são mantidas.
 */
export function mdBlock(s: string, indent = ''): string {
  const lines = s
    .replace(/\r\n?/g, '\n')
    .trim()
    .split('\n')
    .map((l) => guardLineStart(l.replace(/[\\`*_[\]<>|]/g, (c) => `\\${c}`)).trimEnd());
  // Dois espaços no fim = quebra de linha: a nota mantém as linhas como foram escritas.
  return lines.map((t, i) => (t ? `${indent}> ${t}${lines[i + 1] ? '  ' : ''}` : `${indent}>`)).join('\n');
}

/* ------------------------------------------------------------------ */
/* Datas (a partir da string, sem fuso)                                 */
/* ------------------------------------------------------------------ */
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

export function mdDay(day: string, o: { weekday?: boolean } = {}): string {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return day;
  const wd = new Date(y, m - 1, d).getDay();
  return `${o.weekday ? `${WEEKDAYS[wd]}, ` : ''}${d} de ${MONTHS[m - 1]} de ${y}`;
}

/**
 * Data local de um valor que pode ser instante UTC (`createdAt`, ou `at` de descoberta com "Z"/fuso)
 * ou data/hora local flutuante: o instante é convertido para o fuso do aparelho (como na tela);
 * a hora flutuante é lida como está.
 */
export function localDayOf(v: string): string {
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(v)) return v.slice(0, 10);
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const PERIOD_OF = (h: number) => (h <= 5 ? 'madrugada' : h <= 11 ? 'manhã' : h <= 17 ? 'tarde' : 'noite');
function mdTime(at: string, precision: MoodEntry['timePrecision']): string {
  if (precision === 'day') return 'sem horário';
  if (precision === 'period') return PERIOD_OF(Number(at.slice(11, 13)) || 0);
  return at.slice(11, 16);
}

const inRange = (day: string, from: string, to: string) => day >= from && day <= to;

/* ------------------------------------------------------------------ */
/* Documento                                                            */
/* ------------------------------------------------------------------ */

export interface MarkdownOptions {
  /** Período (AAAA-MM-DD, inclusivo) das seções com data. */
  from: string;
  to: string;
  sections: MdSection[];
  /** Instante da geração (ISO); só para o cabeçalho. */
  now?: Date;
}

export function buildMarkdown(data: AppData, o: MarkdownOptions): string {
  const has = (s: MdSection) => o.sections.includes(s);
  const prefs = data.preferences;
  const emo = new Map(data.emotions.map((e) => [e.id, e.label]));
  const items = new Map(data.repertoire.map((i) => [i.id, i.name]));
  const people = new Map(data.people.map((p) => [p.id, p.name]));
  /** Nomes do Círculo só saem se a pessoa marcou essa parte na exportação. */
  const withPeople = (ids: string[] = []) => (has('people') ? mdInline(ids.map((id) => people.get(id)).filter(Boolean).join(', ')) : '');
  const day = (at: string) => at.slice(0, 10);
  const now = o.now ?? new Date();
  const nowDay = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const out: string[] = [];
  const push = (...lines: string[]) => out.push(...lines);
  const field = (label: string, value: string, indent = '') => {
    if (!value.trim()) return;
    push(`${indent}**${label}:**`, '', mdBlock(value, indent), '');
  };

  /* Cabeçalho */
  push(MD_MARKER, '', '# Palimpsesto — meus registros', '');
  push(`Período: ${mdDay(o.from)} a ${mdDay(o.to)}  `);
  push(`Gerado em ${mdDay(nowDay)}, às ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}, no próprio aparelho.`, '');
  push(
    '> Este arquivo é para ler, guardar ou levar para um aplicativo de notas. Ele **não restaura** o Palimpsesto: para isso, use o backup completo (arquivo .json, em Ajustes → Seus dados).',
    '',
  );
  const dated = o.sections.filter((s) => MD_DATED_SECTIONS.includes(s));
  const whole = o.sections.filter((s) => !MD_DATED_SECTIONS.includes(s));
  if (dated.length && whole.length)
    push(`_${dated.map((s) => MD_SECTIONS[s]).join(', ')}: do período. ${whole.map((s) => MD_SECTIONS[s]).join(', ')}: tudo o que está registrado._`, '');
  push('## Conteúdo', '', ...o.sections.map((s) => `- ${MD_SECTIONS[s]}`), '');

  /* Diário de humor */
  if (has('mood')) {
    const list = data.moodEntries.filter((m) => inRange(day(m.at), o.from, o.to)).sort((a, b) => a.at.localeCompare(b.at));
    push(`## ${MD_SECTIONS.mood}`, '');
    if (!list.length) push('_Nenhum registro de humor no período._', '');
    else {
      push(`${plural(list.length, 'registro', 'registros')} em ${plural(new Set(list.map((m) => day(m.at))).size, 'data', 'datas')}.`, '');
      let current = '';
      for (const m of list) {
        if (day(m.at) !== current) {
          current = day(m.at);
          push(`### ${mdDay(current, { weekday: true })}`, '');
        }
        const head = [`**${mdTime(m.at, m.timePrecision)}**`, mdInline(valenceLabel(m.valence, prefs.valenceLabels))];
        if (m.energy) head.push(`energia: ${mdInline(energyLabel(m.energy, prefs.energyLabels).toLowerCase())}`);
        push(`- ${head.join(' · ')}`);
        const meta: string[] = [];
        const emotions = m.emotionIds.map((id) => emo.get(id)).filter(Boolean) as string[];
        if (emotions.length) meta.push(`Emoções: ${mdInline(emotions.join(', '))}`);
        if (m.tags.length) meta.push(`Contexto: ${mdInline(m.tags.join(', '))}`);
        const acts = m.itemIds.map((id) => items.get(id)).filter(Boolean) as string[];
        if (acts.length) meta.push(`O que fiz: ${mdInline(acts.join(', '))}`);
        const ps = withPeople(m.personIds);
        if (ps) meta.push(`Com: ${ps}`);
        const ind = INDICATOR_KEYS.filter((k) => m.indicators[k]).map((k) => `${INDICATORS[k].label.toLowerCase()}: ${(INDICATORS[k].levels[m.indicators[k]! - 1] ?? String(m.indicators[k])).toLowerCase()}`);
        if (ind.length) meta.push(`Indicadores: ${ind.join(', ')}`);
        for (const x of meta) push(`  ${x}  `);
        if (m.note.trim()) push('', mdBlock(m.note, '  '));
        push('');
      }
    }
  }

  /* Experiências */
  if (has('experiences')) {
    const list = data.experiences.filter((x) => inRange(day(x.at), o.from, o.to)).sort((a, b) => a.at.localeCompare(b.at));
    push(`## ${MD_SECTIONS.experiences}`, '');
    if (!list.length) push('_Nenhuma experiência no período._', '');
    for (const x of list) {
      push(`### ${x.title.trim() ? mdInline(x.title) : 'Experiência'}`, '');
      push(`_${mdDay(day(x.at), { weekday: true })} · ${mdTime(x.at, x.timePrecision)}_`, '');
      field('O que aconteceu', x.whatHappened);
      const before: string[] = [];
      if (x.feelingBefore !== null) before.push(valenceLabel(x.feelingBefore, prefs.valenceLabels));
      const emotions = x.emotionIds.map((id) => emo.get(id)).filter(Boolean) as string[];
      if (emotions.length) before.push(emotions.join(', '));
      if (x.intensityBefore !== null) before.push(`intensidade ${x.intensityBefore}%`);
      if (before.length) push(`**Como me senti:** ${mdInline(before.join(' · '))}`, '');
      field('O que passou pela cabeça', x.thoughts);
      if (x.beliefBefore !== null) push(`**Quanto acreditei:** ${x.beliefBefore}%`, '');
      if (x.distortions.length) push(`**Armadilhas de pensamento:** ${mdInline(x.distortions.map((d) => DISTORTION_LABELS[d].label).join(', '))}`, '');
      field('Evidências a favor', x.evidenceFor);
      field('Evidências contra', x.evidenceAgainst);
      field('Um pensamento mais equilibrado', x.alternativeThought);
      const after: string[] = [];
      if (x.beliefAfter !== null) after.push(`acredito ${x.beliefAfter}% no pensamento original`);
      if (x.intensityAfter !== null) after.push(`intensidade ${x.intensityAfter}%`);
      if (after.length) push(`**Depois de examinar:** ${after.join(' · ')}`, '');
      field('O que fiz', x.whatIDid);
      field('O que ajudou', x.whatHelped);
      field('O que piorou', x.whatWorsened);
      if (x.feelingAfter !== null) push(`**Depois:** ${mdInline(valenceLabel(x.feelingAfter, prefs.valenceLabels))}`, '');
      field('Como fiquei depois', x.howIFeltAfter);
      field('O que aprendi', x.learned);
      const ps = withPeople(x.personIds);
      if (ps) push(`**Com:** ${ps}`, '');
      if (x.tags.length) push(`**Contexto:** ${mdInline(x.tags.join(', '))}`, '');
    }
  }

  /* Acontecimentos */
  if (has('events')) {
    const list = data.events
      .filter((e) => e.date <= o.to && (e.endDate ?? e.date) >= o.from)
      .sort((a, b) => a.date.localeCompare(b.date));
    push(`## ${MD_SECTIONS.events}`, '');
    if (!list.length) push('_Nenhum acontecimento no período._', '');
    for (const e of list) {
      push(`- **${mdInline(e.title)}** · ${EVENT_LABELS[e.category].toLowerCase()} · ${mdDay(e.date)}${e.endDate ? ` a ${mdDay(e.endDate)}` : ''}`);
      const ps = withPeople(e.personIds);
      if (ps) push(`  Com: ${ps}`);
      if (e.description.trim()) push('', mdBlock(e.description, '  '));
      push('');
    }
  }

  /* Sono */
  if (has('sleep')) {
    const list = data.sleepLogs.filter((s) => inRange(s.date, o.from, o.to)).sort((a, b) => a.date.localeCompare(b.date));
    push(`## ${MD_SECTIONS.sleep}`, '');
    if (!list.length) push('_Nenhuma noite registrada no período._', '');
    for (const s of list) {
      const parts: string[] = [];
      if (s.hours !== null) parts.push(`${String(s.hours).replace('.', ',')} h`);
      if (s.quality) parts.push(SLEEP_QUALITY[s.quality - 1].label.toLowerCase());
      if (s.troubles.length) parts.push(s.troubles.map((t) => SLEEP_TROUBLE_LABELS[t].toLowerCase()).join(', '));
      if (s.factors.length) parts.push(`fatores: ${s.factors.map((f) => SLEEP_FACTOR_LABELS[f].toLowerCase()).join(', ')}`);
      push(`- **Noite de ${mdDay(s.date)}**${parts.length ? ` · ${mdInline(parts.join(' · '))}` : ''}`);
      if (s.note.trim()) push('', mdBlock(s.note, '  '));
      push('');
    }
  }

  /* Consultas */
  if (has('appointments')) {
    const list = data.appointments.filter((a) => inRange(a.date, o.from, o.to)).sort((a, b) => a.date.localeCompare(b.date));
    const WHO = { psiquiatria: 'Psiquiatria', psicologia: 'Psicologia', outro: 'Outro acompanhamento' } as const;
    const STATUS = { scheduled: 'marcada', done: 'realizada', canceled: 'cancelada' } as const;
    push(`## ${MD_SECTIONS.appointments}`, '');
    if (!list.length) push('_Nenhuma consulta no período._', '');
    for (const a of list) {
      push(`### ${WHO[a.forWhom]} — ${mdDay(a.date)}${a.time ? `, ${a.time}` : ''}`, '');
      const meta = [STATUS[a.status], a.professional.trim(), a.place.trim()].filter(Boolean);
      push(`_${mdInline(meta.join(' · '))}_`, '');
      field('Desde a última consulta', a.sinceLast);
      field('Perguntas', a.questions);
      field('Observações', a.observations);
      field('Combinados', a.agreements);
    }
  }

  /* Pauta */
  if (has('agenda')) {
    const WHO = { psiquiatria: 'psiquiatria', psicologia: 'psicologia', ambos: 'ambos', outro: 'outro' } as const;
    // Sem a seção de pensamentos, o assunto criado a partir deles não sai (revelaria os registros).
    const visible = data.agenda.filter((a) => has('thoughts') || a.source !== 'thoughts');
    const open = visible.filter((a) => !a.doneAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const done = visible.filter((a) => a.doneAt && inRange(a.doneAt, o.from, o.to)).sort((a, b) => a.doneAt!.localeCompare(b.doneAt!));
    push(`## ${MD_SECTIONS.agenda}`, '');
    if (!open.length && !done.length) push('_Nenhum assunto._', '');
    if (open.length) {
      push('**Para levar:**', '');
      for (const a of open) push(`- [ ] ${mdInline(a.text)} _(${WHO[a.forWhom]})_`);
      push('');
    }
    if (done.length) {
      push('**Conversados no período:**', '');
      for (const a of done) {
        push(`- [x] ${mdInline(a.text)} _(${mdDay(a.doneAt!)})_`);
        if (a.outcome.trim()) push('', mdBlock(a.outcome, '  '));
      }
      push('');
    }
  }

  /* Medicamentos */
  if (has('medications')) {
    const list = [...data.medications].sort((a, b) => Number(isActive(b, nowDay)) - Number(isActive(a, nowDay)) || a.name.localeCompare(b.name, 'pt-BR'));
    push(`## ${MD_SECTIONS.medications}`, '');
    if (!list.length) push('_Nenhum medicamento registrado._', '');
    for (const m of list) {
      const active = isActive(m, nowDay);
      push(`### ${mdInline(m.name)}${active ? ' (em uso)' : ''}`, '');
      const meta: string[] = [];
      if (m.purpose.trim()) meta.push(m.purpose.trim());
      if (m.prescriber.trim()) meta.push(`prescrito por ${m.prescriber.trim()}`);
      meta.push(`desde ${fmtFuzzy(m.startDate, { unknown: 'data desconhecida' })}`);
      if (m.endDate || m.endUnknown) meta.push(`até ${fmtFuzzy(m.endDate, { unknown: 'data desconhecida' })}`);
      push(`_${mdInline(meta.join(' · '))}_`, '');
      for (const d of m.doses) push(`- ${fmtFuzzy(d.date, { unknown: 'data desconhecida' })}: ${mdInline(doseLabel(d))}${d.schedule ? ` — ${mdInline(d.schedule)}` : ''}${d.note ? ` (${mdInline(d.note)})` : ''}`);
      push('');
      const stop = stopText(m);
      if (!active && stop) push(`**Por que parou:** ${mdInline(stop)}`, '');
      for (const n of [...m.notes].sort((a, b) => a.date.localeCompare(b.date))) push(`- _${mdDay(n.date)}_`, '', mdBlock(n.text, '  '), '');
    }
  }

  /* Descobertas */
  if (has('discoveries')) {
    const list = [...data.discoveries].sort((a, b) => localDayOf(a.at).localeCompare(localDayOf(b.at)));
    push(`## ${MD_SECTIONS.discoveries}`, '');
    if (!list.length) push('_Nenhuma descoberta registrada._', '');
    for (const d of list) {
      push(`### ${mdInline(d.title)}`, '');
      const meta = [mdDay(localDayOf(d.at)), CONFIDENCE_LABELS[d.confidence].label.toLowerCase()];
      if (d.status === 'superseded') meta.push('minha percepção mudou');
      if (d.revisions.length) meta.push(plural(d.revisions.length, 'revisão', 'revisões'));
      push(`_${mdInline(meta.join(' · '))}_`, '');
      if (d.description.trim()) push(mdBlock(d.description), '');
      if (d.tags.length) push(`**Temas:** ${mdInline(d.tags.join(', '))}`, '');
    }
  }

  /* Mapa */
  if (has('map')) {
    push(`## ${MD_SECTIONS.map}`, '');
    const answers = new Map(data.answers.filter((a) => a.text.trim()).map((a) => [a.questionId, a]));
    let any = false;
    for (const sec of [...data.sections].sort((a, b) => a.order - b.order)) {
      const qs = data.questions.filter((q) => q.sectionId === sec.id && answers.has(q.id)).sort((a, b) => a.order - b.order);
      const notes = data.notes.filter((n) => n.sectionId === sec.id);
      if (!qs.length && !notes.length) continue;
      any = true;
      push(`### ${mdInline(sec.title)}`, '');
      for (const q of qs) {
        const a = answers.get(q.id)!;
        push(`**${mdInline(q.text)}**${a.unfinished ? ' _(ainda pensando)_' : ''}${a.layers.length ? ` _(reescrita ${plural(a.layers.length, 'vez', 'vezes')})_` : ''}`, '', mdBlock(a.text), '');
      }
      for (const n of notes) push('**Nota:**', '', mdBlock(n.text), '');
    }
    if (!any) push('_Nenhuma resposta escrita ainda._', '');
  }

  /* Cartas (opcional) */
  if (has('reviews')) {
    const list = data.reviews.filter((r) => r.text.trim() && inRange(r.start, o.from, o.to)).sort((a, b) => a.start.localeCompare(b.start));
    push(`## ${MD_SECTIONS.reviews}`, '');
    if (!list.length) push('_Nenhuma releitura no período._', '');
    for (const r of list) {
      push(`### ${r.kind === 'month' ? `${MONTHS[Number(r.start.slice(5, 7)) - 1]} de ${r.start.slice(0, 4)}` : `Semana de ${mdDay(r.start)}`}`, '', mdBlock(r.text), '');
      if (r.layers.length) push(`_Reescrita ${plural(r.layers.length, 'vez', 'vezes')}._`, '');
    }
  }

  if (has('letters')) {
    const list = [...data.letters].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    push(`## ${MD_SECTIONS.letters}`, '');
    if (!list.length) push('_Nenhuma carta._', '');
    for (const l of list) {
      push(`### ${l.title.trim() ? mdInline(l.title) : 'Carta'}`, '');
      const sealed = l.sealed && !l.openedAt;
      push(`_Escrita em ${mdDay(localDayOf(l.createdAt))}${l.openAt ? ` · para abrir em ${mdDay(localDayOf(l.openAt))}` : ''}_`, '');
      if (sealed) push('_Lacrada: o texto não foi incluído, para continuar guardado até a data._', '');
      else if (l.body.trim()) push(mdBlock(l.body), '');
    }
  }

  /* Pessoas (opcional) */
  if (has('people')) {
    const list = [...data.people].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    push(`## ${MD_SECTIONS.people}`, '');
    push('_Um retrato de como você se sente em cada relação — não um julgamento das pessoas._', '');
    if (!list.length) push('_Ninguém no círculo ainda._', '');
    for (const p of list) {
      const s = stateAt(p);
      push(`### ${mdInline(p.name)}`, '');
      const meta = [GROUP_LABELS[p.group]];
      if (s) {
        meta.push(RING_LABELS[s.ring].label.toLowerCase(), TONE_LABELS[tone(s)].toLowerCase(), `faz bem: ${LEVEL_LABELS[s.support].toLowerCase()}`, `mal-estar: ${LEVEL_LABELS[s.strain].toLowerCase()}`, `desde ${mdDay(s.date)}`);
      } else meta.push('ainda sem lugar no círculo');
      push(`_${meta.join(' · ')}_`, '');
      if (p.history.length > 1) push(`${plural(p.history.length, 'momento', 'momentos')} no histórico desta relação.`, '');
      field('Como me sinto nesta relação', p.feel);
      field('O que é bom nela', p.good);
      field('O que me incomoda', p.hard);
      field('O que valorizo nesta pessoa', p.valued);
      field('O que acho difícil nela', p.difficult);
    }
  }

  /* Pensamentos (opcional) */
  if (has('thoughts')) {
    const list = data.hardThoughts.filter((t) => inRange(day(t.at), o.from, o.to)).sort((a, b) => a.at.localeCompare(b.at));
    push(`## ${MD_SECTIONS.thoughts}`, '');
    if (!list.length) push('_Nenhum registro no período._', '');
    for (const t of list) {
      const parts = [t.kinds.map((k) => THOUGHT_LABELS[k]).join('; ')];
      if (t.duration) parts.push(THOUGHT_DURATION_LABELS[t.duration].toLowerCase());
      push(`- **${mdDay(day(t.at))}, ${mdTime(t.at, t.timePrecision)}** · ${mdInline(parts.join(' · '))}`);
      if (t.tags.length) push(`  Contexto: ${mdInline(t.tags.join(', '))}`);
      if (t.helped.trim()) push('', '  O que ajudou:', '', mdBlock(t.helped, '  '));
      if (t.note.trim()) push('', mdBlock(t.note, '  '));
      push('');
    }
    push('_Se estiver difícil agora: CVV, 188 (24 horas, gratuito); SAMU, 192._', '');
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
