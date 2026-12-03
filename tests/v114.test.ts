/**
 * 1.14: eixo de datas do gráfico, registro de pensamentos de morte e autolesão
 * (descritivo, separado do resto) e, no widget, a planta do dia.
 */
import { describe, expect, it } from 'vitest';
import { migrate } from '../src/data/migrations';
import { parseAppData } from '../src/data/validate';
import { emptyData } from '../src/data/defaults';
import { axisTicks } from '../src/domain/series';
import { HardThoughtSchema, SCHEMA_VERSION, type AppData, type HardThought, type MoodEntry } from '../src/domain/schema';
import { sameDayMood, weeklyDays } from '../src/domain/thoughts';
import { searchAll } from '../src/domain/search';
import { supportFor } from '../src/domain/support';
import { buildReport } from '../src/report/pdf';
import { CONSULT_SECTIONS, DEFAULT_SECTIONS } from '../src/report/sections';
import { deriveTokens } from '../src/theme/tokens';
import { PRESET_THEMES } from '../src/theme/presets';

const T = '2026-01-01T00:00:00Z';
const ms = (d: string, h = 0) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).getTime();

describe('eixo de datas do gráfico', () => {
  it('até 14 dias: todas as datas, com o mês na primeira e na virada', () => {
    const t = axisTicks(ms('2026-11-26'), ms('2026-12-02', 23));
    expect(t.map((x) => x.label)).toEqual(['26', '27', '28', '29', '30', '1', '2']);
    expect(t.map((x) => x.sub)).toEqual(['nov', null, null, null, null, 'dez', null]);
  });
  it('até 62 dias: uma marquinha por dia e no máximo ~8 rótulos', () => {
    const t = axisTicks(ms('2026-11-03'), ms('2026-12-02', 23));
    expect(t.length).toBe(30);
    const labeled = t.filter((x) => x.label);
    expect(labeled.length).toBeLessThanOrEqual(8);
    expect(labeled.length).toBeGreaterThanOrEqual(5);
  });
  it('períodos longos: rótulos por mês, com o ano na virada', () => {
    const t = axisTicks(ms('2025-12-03'), ms('2026-12-02', 23));
    const lab = t.filter((x) => x.label);
    expect(lab.every((x) => /^[a-z]{3}$/.test(x.label!) && new Date(x.t).getDate() === 1)).toBe(true); // sempre no dia 1
    expect(lab.length).toBeLessThanOrEqual(8);
    expect(lab[0].sub).toMatch(/^20\d\d$/);
  });
  it('3 meses: meses no dia 1 e marquinhas semanais entre eles', () => {
    const t = axisTicks(ms('2026-09-04'), ms('2026-12-02', 23));
    expect(t.filter((x) => x.label).map((x) => x.label)).toEqual(['out', 'nov', 'dez']);
    expect(t.filter((x) => !x.label).length).toBeGreaterThanOrEqual(10);
  });
});

const H = (p: Partial<HardThought>): HardThought => HardThoughtSchema.parse({ id: Math.random().toString(36), createdAt: T, updatedAt: T, at: '2026-11-20T22:00:00', timePrecision: 'exact', kinds: ['nao_existir'], ...p }) as HardThought;
const M = (p: Partial<MoodEntry>): MoodEntry => ({ id: Math.random().toString(36), createdAt: T, updatedAt: T, at: '2026-11-20T10:00:00', timePrecision: 'exact', valence: 0, energy: null, emotionIds: [], indicators: {}, tags: [], itemIds: [], note: '', ...p }) as MoodEntry;

describe('pensamentos de morte e autolesão', () => {
  it('migração 4 → 5 só acrescenta a coleção vazia', () => {
    const { data } = migrate({ schemaVersion: 4, moodEntries: [], medications: [] });
    expect(data.schemaVersion).toBe(SCHEMA_VERSION);
    expect(data.hardThoughts).toEqual([]);
    expect(parseAppData({ schemaVersion: 4 }).ok).toBe(true);
  });
  it('exige ao menos um tipo; não há campo de pontuação ou risco', () => {
    expect(() => H({ kinds: [] })).toThrow();
    const x = H({ kinds: ['morte', 'autolesao'], duration: 'horas' });
    expect(Object.keys(x).some((k) => /score|risk|risco|nivel|level|severity/i.test(k))).toBe(false);
  });
  it('por semana conta DATAS de cada grupo, não registros', () => {
    const today = new Date(2026, 10, 25, 12);
    const w = weeklyDays(
      [H({ at: '2026-11-24T08:00:00' }), H({ at: '2026-11-24T22:00:00' }), H({ at: '2026-11-25T01:00:00', kinds: ['autolesao_vontade'] }), H({ at: '2026-11-10T10:00:00', kinds: ['morte', 'autolesao'] })],
      today,
      4,
      1,
    );
    expect(w).toHaveLength(4);
    expect(w[3]).toEqual({ start: '2026-11-23', thoughtDays: 1, selfHarmDays: 1 });
    expect(w[1]).toEqual({ start: '2026-11-09', thoughtDays: 1, selfHarmDays: 1 });
    expect(w[2]).toEqual({ start: '2026-11-16', thoughtDays: 0, selfHarmDays: 0 });
  });
  it('humor do mesmo dia: resultado do dia, emoções e contextos', () => {
    const m = sameDayMood([M({ valence: -2, emotionIds: ['tri'], tags: ['solidão'] }), M({ valence: -1, emotionIds: ['tri', 'ans'] }), M({ at: '2026-11-21T10:00:00', valence: 2 })], '2026-11-20');
    expect(m).toEqual({ records: 2, result: -2, emotionIds: ['tri', 'ans'], tags: ['solidão'] });
  });
  it('fica fora da busca e das sugestões do início', () => {
    const d: AppData = { ...emptyData(), hardThoughts: [H({ note: 'palavraUnicaXYZ', tags: ['trabalho'], helped: 'palavraUnicaXYZ' })] };
    expect(searchAll(d, 'palavraUnicaXYZ')).toEqual([]);
    expect(supportFor(d, M({ valence: -2, tags: ['trabalho'] }))).toEqual([]);
  });
  it('no PDF só por escolha: fora das seleções padrão; com a seção, o PDF é gerado', () => {
    expect(DEFAULT_SECTIONS).not.toContain('thoughts');
    expect(CONSULT_SECTIONS).not.toContain('thoughts');
    const p = PRESET_THEMES[0];
    const d: AppData = { ...emptyData(), hardThoughts: [H({ at: '2026-11-20T22:00:00', duration: 'horas', tags: ['trabalho'], helped: 'Liguei para a minha irmã' })] };
    const bytes = buildReport(d, { from: new Date(2026, 10, 1), to: new Date(2026, 10, 30) }, ['summary', 'thoughts'], deriveTokens(p.light, p).tokens);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
  });
});
