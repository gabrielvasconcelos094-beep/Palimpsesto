/**
 * 1.16: pensamentos de morte e autolesão visíveis — pauta da consulta (um assunto que junta
 * as datas), datas para o gráfico e o início, e a preferência para esconder.
 */
import { describe, expect, it } from 'vitest';
import { parseAppData } from '../src/data/validate';
import { emptyData } from '../src/data/defaults';
import { AgendaItemSchema, HardThoughtSchema, PreferencesSchema, type AgendaItem, type HardThought } from '../src/domain/schema';
import { THOUGHT_AGENDA_TEXT, thoughtAgendaText, thoughtAgendaUpdate, thoughtDaySet, thoughtsOn } from '../src/domain/thoughts';

const T = '2026-01-01T00:00:00Z';
const A = (p: Partial<AgendaItem>): AgendaItem => AgendaItemSchema.parse({ id: Math.random().toString(36), createdAt: T, updatedAt: T, text: 'x', ...p }) as AgendaItem;
const H = (at: string): HardThought => HardThoughtSchema.parse({ id: Math.random().toString(36), createdAt: T, updatedAt: T, at, timePrecision: 'exact', kinds: ['morte'] }) as HardThought;

describe('pauta: um assunto que junta as datas', () => {
  it('sem assunto aberto: cria um novo com a data', () => {
    expect(thoughtAgendaUpdate([A({ text: 'Outro assunto' })], '2026-12-03')).toEqual({ id: null, text: thoughtAgendaText(1), dates: ['2026-12-03'] });
    expect(thoughtAgendaText(1)).toBe(`${THOUGHT_AGENDA_TEXT} (em 1 data)`);
  });
  it('com assunto aberto: acrescenta a data (sem repetir) e atualiza a contagem', () => {
    const open = A({ source: 'thoughts', text: thoughtAgendaText(1), dates: ['2026-12-01'] });
    const u = thoughtAgendaUpdate([open], '2026-12-03');
    expect(u).toEqual({ id: open.id, text: thoughtAgendaText(2), dates: ['2026-12-01', '2026-12-03'] });
    expect(thoughtAgendaUpdate([{ ...open, dates: u.dates }], '2026-12-03').dates).toEqual(['2026-12-01', '2026-12-03']);
  });
  it('assunto já conversado não recebe datas novas: começa outro', () => {
    const done = A({ source: 'thoughts', text: thoughtAgendaText(1), dates: ['2026-11-01'], doneAt: '2026-11-10' });
    expect(thoughtAgendaUpdate([done], '2026-12-03').id).toBeNull();
  });
  it('texto reescrito pela pessoa é preservado', () => {
    const open = A({ source: 'thoughts', text: 'Falar sobre as noites ruins', dates: ['2026-12-01'] });
    expect(thoughtAgendaUpdate([open], '2026-12-02').text).toBe('Falar sobre as noites ruins');
  });
  it('assunto escrito à mão com o mesmo texto não é confundido (só o criado pelo app)', () => {
    expect(thoughtAgendaUpdate([A({ text: thoughtAgendaText(1) })], '2026-12-02').id).toBeNull();
  });
});

describe('datas e dia', () => {
  const list = [H('2026-12-03T15:00:00'), H('2026-12-03T09:00:00'), H('2026-11-20T22:00:00')];
  it('registros de um dia em ordem de horário', () => {
    expect(thoughtsOn(list, '2026-12-03').map((x) => x.at.slice(11, 16))).toEqual(['09:00', '15:00']);
  });
  it('datas num intervalo', () => {
    expect([...thoughtDaySet(list)].sort()).toEqual(['2026-11-20', '2026-12-03']);
    expect([...thoughtDaySet(list, '2026-12-01', '2026-12-31')]).toEqual(['2026-12-03']);
  });
});

describe('esquema', () => {
  it('visível por padrão; dados antigos ganham os padrões sem migração', () => {
    expect(PreferencesSchema.parse({}).showHardThoughts).toBe(true);
    expect(AgendaItemSchema.parse({ id: 'a', createdAt: T, updatedAt: T, text: 'x' }).source).toBeNull();
    const raw = JSON.parse(JSON.stringify(emptyData()));
    delete raw.preferences.showHardThoughts;
    const d = parseAppData(raw);
    expect(d.ok && d.data.preferences.showHardThoughts).toBe(true);
  });
});
