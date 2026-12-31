/** 1.20: cartas com aviso, pessoas em experiências e acontecimentos, busca ampliada, camadas de releitura. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pickResurface } from '../src/domain/analytics';
import { DAILY_BASE, dailyPlan, LETTER_BASE, letterPlan } from '../src/domain/nudges';
import { searchAll } from '../src/domain/search';
import { notificationId } from '../src/platform/reminders';
import { initialData } from '../src/data/defaults';
import { parseAppData } from '../src/data/validate';

const base = (id: string) => ({ id, createdAt: '2026-01-01T12:00:00.000Z', updatedAt: '2026-01-01T12:00:00.000Z' });

const load = (d: unknown) => {
  const r = parseAppData(d);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.data;
};

describe('avisos', () => {
  const letter = (p: object) => ({ ...base('l1'), title: 'x', body: 'y', openAt: '2026-06-10', sealed: true, openedAt: null, remind: true, situationId: null, tags: [], ...p });
  const now = new Date(2026, 5, 1, 10);
  it('avisa às 9h do dia de abrir; não avisa carta aberta, passada, sem data ou sem pedido', () => {
    const [n] = letterPlan([letter({})] as any, now);
    expect(n.at).toEqual(new Date(2026, 5, 10, 9));
    for (const p of [{ openedAt: '2026-05-01T00:00:00.000Z' }, { openAt: '2026-05-01' }, { openAt: null }, { remind: false }]) expect(letterPlan([letter(p)] as any, now)).toEqual([]);
  });
  it('as faixas de ids não se misturam e cabem no inteiro do Android', () => {
    for (let i = 0; i < 3000; i++) {
      const a = notificationId(`id-${i}`);
      expect(a > 0 && a < DAILY_BASE).toBe(true);
      const l = letterPlan([letter({ id: `id-${i}` })] as any, now)[0].id;
      expect(l >= LETTER_BASE && l < 2 ** 31).toBe(true);
    }
    for (const d of dailyPlan({ enabled: true, time: '21:00' }, false, now)) expect(d.id >= DAILY_BASE && d.id < LETTER_BASE).toBe(true);
  });
});

describe('dados antigos', () => {
  it('experiências, acontecimentos e cartas de antes da 1.20 entram com os campos novos vazios', () => {
    const d: any = initialData();
    d.experiences = [{ ...base('x1'), at: '2026-01-01T12:00', title: 'a' }];
    d.events = [{ ...base('e1'), title: 'b', date: '2026-01-01', personIds: ['sumiu'] }];
    d.letters = [{ ...base('l1'), title: 'c' }];
    const data = load(d);
    expect(data.experiences[0].personIds).toEqual([]);
    expect(data.events[0].personIds).toEqual([]); // pessoa que não existe mais sai
    expect(data.letters[0].remind).toBe(false);
  });
});

describe('busca', () => {
  it('acha consultas, pauta e medicamentos, sem pensamentos difíceis nem nomes do Círculo', () => {
    const d: any = initialData();
    d.people = [{ ...base('p1'), name: 'Marcelina', history: [] }];
    d.experiences = [{ ...base('x1'), at: '2026-01-01T12:00', title: 'Passeio', personIds: ['p1'] }];
    d.appointments = [{ ...base('a1'), date: '2026-02-01', professional: 'Dra. Helena', forWhom: 'psicologia', agreements: 'caminhar cedo' }];
    d.agenda = [{ ...base('g1'), text: 'Falar do sono' }, { ...base('g2'), text: 'Pensamentos de morte ou de me machucar (em 1 data)', source: 'thoughts' }];
    d.medications = [{ ...base('m1'), name: 'Sertralina', startDate: '2026-01', doses: [{ date: null, dose: '50 mg' }] }];
    const data = load(d);
    const kinds = (q: string) => searchAll(data, q).map((h) => `${h.kind}:${h.id}`);
    expect(kinds('caminhar')).toEqual(['appointment:a1']);
    expect(kinds('helena')).toEqual(['appointment:a1']);
    expect(kinds('sono')).toContain('agenda:g1');
    expect(kinds('sertralina')).toEqual(['medication:m1']);
    expect(kinds('machucar')).toEqual([]);
    expect(kinds('marcelina')).toEqual([]);
  });
});

it('uma releitura antiga pode voltar como camada', () => {
  const d: any = initialData();
  d.answers = d.experiences = d.discoveries = d.notes = [];
  d.reviews = [{ ...base('r1'), kind: 'month', start: '2026-01-01', text: 'O mês em que voltei a nadar.', layers: [] }];
  expect(pickResurface(d, new Date(2026, 5, 1), () => 0)).toMatchObject({ kind: 'review', id: 'r1' });
});

/**
 * Um plugin do Capacitor aceita qualquer método, inclusive `then`: devolvido por uma função async,
 * a espera nunca termina (o lembrete da 1.19). Importação dinâmica de plugin leva direto a isso.
 */
it('nenhum plugin do Capacitor é carregado por importação dinâmica', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []));
  const bad = files('src').filter((f) => /import\(\s*['"]@capacitor\//.test(readFileSync(f, 'utf8')));
  expect(bad).toEqual([]);
});
