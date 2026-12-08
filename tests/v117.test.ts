/**
 * 1.17: Círculo das Relações (domínio), migração 5 → 6 e a integração dos pensamentos
 * de morte/autolesão com a pauta da consulta (reconciliação e datas que ficaram de fora).
 */
import { describe, expect, it } from 'vitest';
import { migrate } from '../src/data/migrations';
import { parseAppData } from '../src/data/validate';
import { emptyData } from '../src/data/defaults';
import {
  angles,
  changesBetween,
  layout,
  moodByPerson,
  readCircle,
  shortName,
  stateAt,
  tone,
  withState,
} from '../src/domain/relations';
import { AgendaItemSchema, HardThoughtSchema, PersonSchema, SCHEMA_VERSION, type AgendaItem, type HardThought, type Person } from '../src/domain/schema';
import { kindDates, thoughtAgendaReconcile, thoughtAgendaText, thoughtDatesMissingFromAgenda, thoughtsBetween } from '../src/domain/thoughts';

const T = '2026-01-01T00:00:00Z';
let n = 0;
const P = (name: string, history: Array<[string, Person['history'][number]['ring'], number, number]>, group: Person['group'] = 'amizade'): Person =>
  PersonSchema.parse({ id: `p${n++}`, createdAt: T, updatedAt: T, name, group, history: history.map(([date, ring, support, strain]) => ({ date, ring, support, strain })) }) as Person;

describe('tom da relação: duas perguntas, sem média', () => {
  it('faz bem, mal-estar, as duas coisas, pouco de cada', () => {
    expect(tone({ support: 3, strain: 0 })).toBe('good');
    expect(tone({ support: 0, strain: 2 })).toBe('hard');
    expect(tone({ support: 2, strain: 3 })).toBe('mixed');
    expect(tone({ support: 1, strain: 1 })).toBe('faint');
    expect(tone({ support: 0, strain: 0 })).toBe('faint');
  });
});

describe('histórico: nada se apaga ao mudar', () => {
  const p = P('Ana', [
    ['2026-01-10', 'middle', 3, 0],
    ['2026-06-01', 'inner', 3, 1],
  ]);
  it('estado numa data e o atual', () => {
    expect(stateAt(p)?.ring).toBe('inner');
    expect(stateAt(p, '2026-03-01')?.ring).toBe('middle');
    expect(stateAt(p, '2025-12-31')).toBeUndefined();
  });
  it('um momento por data: a mesma data substitui, outra data acrescenta', () => {
    const h = withState(p.history, { date: '2026-06-01', ring: 'outer', support: 1, strain: 2, note: '' });
    expect(h.map((x) => [x.date, x.ring])).toEqual([
      ['2026-01-10', 'middle'],
      ['2026-06-01', 'outer'],
    ]);
    expect(withState(h, { date: '2026-03-01', ring: 'middle', support: 2, strain: 0, note: '' }).map((x) => x.date)).toEqual(['2026-01-10', '2026-03-01', '2026-06-01']);
  });
});

describe('posições', () => {
  it('ângulo fixo por pessoa, independente do anel (mover é ir para dentro ou para fora)', () => {
    const a = P('Ana', [['2026-01-01', 'outer', 2, 0], ['2026-06-01', 'inner', 2, 0]]);
    const b = P('Bia', [['2026-01-01', 'middle', 2, 0]]);
    const before = layout([a, b], '2026-02-01').find((x) => x.id === a.id)!;
    const now = layout([a, b]).find((x) => x.id === a.id)!;
    expect(before.angle).toBe(now.angle);
    expect(now.r).toBeLessThan(before.r);
  });
  it('agrupa por tipo de relação; quem não tem momento não entra no desenho', () => {
    const fam = P('Zé', [['2026-01-01', 'inner', 2, 0]], 'familia');
    const ami = P('Ana', [['2026-01-01', 'inner', 2, 0]], 'amizade');
    const sem = PersonSchema.parse({ id: 'x', createdAt: T, updatedAt: T, name: 'Sem lugar' }) as Person;
    const ang = angles([ami, fam, sem]);
    expect(ang.get(fam.id)!).toBeLessThan(ang.get(ami.id)!);
    expect(layout([fam, ami, sem]).map((x) => x.id)).not.toContain('x');
  });
  it('nomes curtos reconhecíveis', () => {
    expect(shortName('Ana Luiza Prado')).toBe('Ana Luiza');
    expect(shortName('Dra. Helena')).toBe('Dra. Helena');
    expect(shortName('Bartolomeu')).toBe('Bartolomeu');
    expect(shortName('Maximilianopolis')).toBe('Maximiliano…');
  });
});

describe('mudanças e leituras', () => {
  const ana = P('Ana', [['2026-01-01', 'middle', 3, 0], ['2026-06-01', 'inner', 3, 0]]);
  const pai = P('Pai', [['2026-01-01', 'middle', 1, 2], ['2026-06-01', 'outer', 1, 1]]);
  const bru = P('Bruno', [['2026-01-01', 'middle', 3, 0], ['2026-06-01', 'outside', 2, 0]]);
  const mae = P('Mãe', [['2026-01-01', 'inner', 3, 0], ['2026-06-01', 'inner', 2, 3]]);
  const che = P('Chefe', [['2026-05-01', 'outer', 0, 2]]);
  const ch = new Map(changesBetween([ana, pai, bru, mae, che], '2026-02-01', '2026-07-01').map((c) => [c.id, c]));
  it('aproximou, afastou, saiu, chegou; e o quanto o sentir mudou', () => {
    expect(ch.get(ana.id)!.kind).toBe('closer');
    expect(ch.get(pai.id)!.kind).toBe('farther');
    expect(ch.get(bru.id)!.kind).toBe('left');
    expect(ch.get(che.id)!.kind).toBe('entered');
    expect(ch.get(mae.id)!.kind).toBeNull();
    expect([ch.get(mae.id)!.dSupport, ch.get(mae.id)!.dStrain]).toEqual([-1, 3]);
  });
  it('perto com mal-estar, as duas coisas, longe que fez bem — sem repetir a mesma pessoa', () => {
    const tia = P('Tia', [['2026-01-01', 'outer', 1, 0]]);
    const irma = P('Irmã', [['2026-01-01', 'middle', 1, 3]]);
    const r = readCircle([ana, pai, bru, mae, che, tia, irma]);
    expect(r.mixed).toEqual([mae.id]);
    expect(r.closeStrain).toEqual([irma.id]);
    expect(r.distantGood).toEqual([bru.id]);
  });
});

describe('pessoas nos registros de humor', () => {
  it('distribuição descritiva por pessoa, mais marcada primeiro', () => {
    const m = (at: string, valence: number, personIds: string[]) => ({ at, valence, personIds });
    const out = moodByPerson([m('2026-01-01T10:00:00', -2, ['a']), m('2026-01-02T10:00:00', 2, ['a', 'b']), m('2026-01-02T18:00:00', 0, ['a'])]);
    expect(out.map((x) => [x.id, x.records, x.dates])).toEqual([
      ['a', 3, 2],
      ['b', 1, 1],
    ]);
    expect(out[0].shares.map((s) => Math.round(s * 3))).toEqual([1, 0, 1, 0, 1]);
  });
});

describe('migração 5 → 6', () => {
  it('acrescenta people e personIds sem mexer no resto', () => {
    const v5 = { ...JSON.parse(JSON.stringify(emptyData())), schemaVersion: 5 };
    delete v5.people;
    v5.moodEntries = [{ id: 'm', createdAt: T, updatedAt: T, at: '2026-01-01T10:00:00', timePrecision: 'exact', valence: 1, energy: null, emotionIds: [], indicators: {}, tags: [], itemIds: [], note: 'oi' }];
    const { data, from } = migrate(v5);
    expect(from).toBe(5);
    expect(data.schemaVersion).toBe(SCHEMA_VERSION);
    expect(data.people).toEqual([]);
    expect(data.moodEntries[0].personIds).toEqual([]);
    expect(data.moodEntries[0].note).toBe('oi');
  });
  it('integridade: marcação de pessoa excluída sai; momentos repetidos na mesma data viram um', () => {
    const d = JSON.parse(JSON.stringify(emptyData()));
    d.people = [{ id: 'p', createdAt: T, updatedAt: T, name: 'Ana', history: [{ date: '2026-01-01', ring: 'inner', support: 1, strain: 0 }, { date: '2026-01-01', ring: 'outer', support: 0, strain: 0 }] }];
    d.moodEntries = [{ id: 'm', createdAt: T, updatedAt: T, at: '2026-01-01T10:00:00', valence: 1, personIds: ['p', 'sumiu'] }];
    const r = parseAppData(d);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.moodEntries[0].personIds).toEqual(['p']);
    expect(r.data.people[0].history.map((h) => h.ring)).toEqual(['outer']);
  });
});

describe('pensamentos na consulta: a fonte é o registro, a pauta acompanha', () => {
  const A = (p: Partial<AgendaItem>): AgendaItem => AgendaItemSchema.parse({ id: Math.random().toString(36), createdAt: T, updatedAt: T, text: 'x', ...p }) as AgendaItem;
  const H = (at: string, kinds: HardThought['kinds'] = ['morte']): HardThought =>
    HardThoughtSchema.parse({ id: Math.random().toString(36), createdAt: T, updatedAt: T, at, timePrecision: 'exact', kinds }) as HardThought;
  const list = [H('2026-11-02T10:00:00', ['suicidio']), H('2026-11-05T22:00:00'), H('2026-11-05T23:00:00', ['suicidio', 'como']), H('2026-10-01T10:00:00')];
  it('registros do período, em ordem', () => {
    expect(thoughtsBetween(list, '2026-11-01', '2026-11-30').map((x) => x.at.slice(0, 10))).toEqual(['2026-11-02', '2026-11-05', '2026-11-05']);
  });
  it('datas por tipo (descritivo)', () => {
    expect(kindDates(thoughtsBetween(list, '2026-11-01', '2026-11-30'))).toEqual([
      { kind: 'morte', dates: 1 },
      { kind: 'suicidio', dates: 2 },
      { kind: 'como', dates: 1 },
    ]);
  });
  it('datas que ficaram fora da pauta (ex.: registros anteriores à 1.16)', () => {
    const agenda = [A({ source: 'thoughts', dates: ['2026-11-02'], doneAt: '2026-11-03' })];
    expect(thoughtDatesMissingFromAgenda(agenda, list, '2026-11-01', '2026-11-30')).toEqual(['2026-11-05']);
    expect(thoughtDatesMissingFromAgenda([], list, '2026-11-01', '2026-11-30')).toEqual(['2026-11-02', '2026-11-05']);
  });
  it('registro excluído ou com a data mudada: a pauta aberta acompanha', () => {
    const open = A({ source: 'thoughts', text: thoughtAgendaText(2), dates: ['2026-11-02', '2026-11-05'] });
    // excluídos os dois de 05/11
    const r1 = thoughtAgendaReconcile([open], [list[0], list[3]]);
    expect(r1).toMatchObject({ dates: ['2026-11-02'], text: thoughtAgendaText(1), remove: false });
    // o de 02/11 mudou para 03/11
    const moved = [H('2026-11-03T10:00:00'), list[1], list[2]];
    expect(thoughtAgendaReconcile([open], moved, { from: '2026-11-02', to: '2026-11-03' })).toMatchObject({ dates: ['2026-11-03', '2026-11-05'] });
    // nada mudou
    expect(thoughtAgendaReconcile([open], list)).toBeNull();
    // todos excluídos: o assunto do app some
    expect(thoughtAgendaReconcile([open], [])).toMatchObject({ remove: true });
    // texto reescrito pela pessoa: fica, mesmo vazio de datas
    expect(thoughtAgendaReconcile([{ ...open, text: 'Falar das noites' }], [])).toMatchObject({ remove: false, text: 'Falar das noites' });
  });
});
