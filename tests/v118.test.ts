/**
 * 1.18: exportação em Markdown (escape, hora local, privacidade, nomes da escala) e importação
 * mais clara (arquivo errado, perdas ao substituir, nada a mesclar, erros legíveis).
 */
import { describe, expect, it } from 'vitest';
import { detectWrongFile, exportBackupText, inspectBackup } from '../src/data/backup';
import { emptyData } from '../src/data/defaults';
import { buildMarkdown, localDayOf, MD_DEFAULT_SECTIONS, MD_MARKER, mdBlock, mdInline, type MdSection } from '../src/data/markdown';
import { mergeData, replaceLoss } from '../src/data/merge';
import { describeIssue, parseAppData } from '../src/data/validate';
import type { AppData } from '../src/domain/schema';

const T = '2026-01-01T00:00:00.000Z';
const base = (id: string, updatedAt = T) => ({ id, createdAt: T, updatedAt });

function make(extra: Partial<Record<keyof AppData, unknown[]>> = {}, prefs: Record<string, unknown> = {}): AppData {
  const d: any = JSON.parse(JSON.stringify(emptyData()));
  Object.assign(d, extra);
  d.preferences = { ...d.preferences, ...prefs };
  const r = parseAppData(d);
  if (!r.ok) throw new Error(r.error + ' ' + (r.details ?? []).join('; '));
  return r.data;
}

const sample = () =>
  make({
    people: [{ ...base('p1'), name: 'Ana Sigilosa', history: [{ date: '2026-03-01', ring: 'inner', support: 3, strain: 0 }] }],
    moodEntries: [
      { ...base('m0'), at: '2026-02-28T23:30:00', timePrecision: 'exact', valence: 0 },
      { ...base('m1'), at: '2026-03-01T00:15:00', timePrecision: 'exact', valence: 2, energy: 4, personIds: ['p1'], note: '# não é título\n- nem item\n> nem citação\n<!-- nem comentário --> `crase` *ênfase*' },
      { ...base('m2'), at: '2026-03-31T23:59:00', timePrecision: 'period', valence: -2, tags: ['dormi_mal'] },
      { ...base('m3'), at: '2026-04-01T00:00:00', timePrecision: 'day', valence: 1 },
    ],
    hardThoughts: [{ ...base('h1'), at: '2026-03-10T22:00:00', timePrecision: 'exact', kinds: ['morte'], note: 'NOTA-DO-PENSAMENTO' }],
    agenda: [
      { ...base('a1'), text: 'Pensamentos de morte ou de me machucar (em 1 data)', source: 'thoughts', dates: ['2026-03-10'] },
      { ...base('a2'), text: 'Falar do sono' },
    ],
    letters: [{ ...base('l1'), title: 'Para mim', body: 'TEXTO-LACRADO', sealed: true, openAt: '2027-01-01' }],
  });

const md = (d: AppData, sections: MdSection[] = MD_DEFAULT_SECTIONS) => buildMarkdown(d, { from: '2026-03-01', to: '2026-03-31', sections, now: new Date(2026, 3, 2, 10, 0) });

describe('Markdown: estrutura e escape', () => {
  it('marcador na primeira linha e aviso de que não restaura', () => {
    const out = md(sample());
    expect(out.split('\n')[0]).toBe(MD_MARKER);
    expect(out).toContain('não restaura');
  });
  it('texto livre não muda a estrutura do documento', () => {
    const out = md(sample());
    const lines = out.split('\n');
    expect(lines.some((l) => /^#{1,6} não é título/.test(l.replace(/^\s*>\s?/, '')))).toBe(false);
    expect(out).toContain('> \\# não é título');
    expect(out).toContain('> \\- nem item');
    expect(out).toContain('> \\> nem citação');
    expect(out).toContain('\\<!-- nem comentário --\\>');
    expect(out).toContain('\\`crase\\` \\*ênfase\\*');
    expect(out).not.toMatch(/^<!-- nem/m);
  });
  it('blocos ficam recuados dentro do item e linhas vazias continuam na citação', () => {
    expect(mdBlock('a\n\n1. b\nc', '  ')).toBe('  > a\n  >\n  > 1\\. b  \n  > c');
    expect(mdInline('a\nb [x](y)')).toBe('a b \\[x\\](y)');
  });
});

describe('Markdown: hora local flutuante nas bordas do período', () => {
  it('entra 00:15 do primeiro dia e 23:59 do último; fica fora 23:30 da véspera e 00:00 do dia seguinte', () => {
    const out = md(sample());
    expect(out).toContain('**00:15**');
    expect(out).toContain('domingo, 1 de março de 2026');
    expect(out).toContain('terça-feira, 31 de março de 2026');
    expect(out).toContain('**noite**');
    expect(out).not.toContain('28 de fevereiro');
    expect(out).not.toContain('1 de abril de 2026');
  });
});

describe('Markdown: privacidade por padrão', () => {
  it('sem pensamentos, nomes ou cartas — nem o assunto da pauta criado pelos pensamentos', () => {
    const out = md(sample());
    expect(out).not.toContain('NOTA-DO-PENSAMENTO');
    expect(out).not.toContain('Pensamentos de morte');
    expect(out).not.toContain('Ana Sigilosa');
    expect(out).not.toContain('TEXTO-LACRADO');
    expect(out).toContain('Falar do sono');
  });
  it('com as opções marcadas, entram; carta lacrada continua sem o texto', () => {
    const out = md(sample(), [...MD_DEFAULT_SECTIONS, 'thoughts', 'people', 'letters']);
    expect(out).toContain('NOTA-DO-PENSAMENTO');
    expect(out).toContain('Com: Ana Sigilosa');
    expect(out).toContain('### Ana Sigilosa');
    expect(out).toContain('Pensamentos de morte ou de me machucar (em 1 data)');
    expect(out).toContain('Lacrada');
    expect(out).not.toContain('TEXTO-LACRADO');
    expect(out).toContain('188');
  });
});

describe('Markdown: nomes da escala escolhidos pela pessoa', () => {
  it('usa os nomes personalizados', () => {
    const d = sample();
    d.preferences.valenceLabels = [null, null, null, null, 'Radiante'];
    expect(md(d)).toContain('Radiante');
  });
});

describe('Importação: arquivo escolhido por engano', () => {
  it('reconhece Markdown, PDF, CSV e texto qualquer; deixa passar JSON', async () => {
    expect(detectWrongFile(md(sample()))).toMatch(/Markdown/);
    expect(detectWrongFile('%PDF-1.7 ...')).toMatch(/PDF/);
    expect(detectWrongFile('\ufeffid;data;hora;precisao\r\n1;2;3;4')).toMatch(/planilha/);
    expect(detectWrongFile('olá')).toMatch(/não é um arquivo JSON/);
    expect(detectWrongFile('  {"a":1}')).toBeNull();
    expect((await inspectBackup(md(sample()))).kind).toBe('error');
  });
  it('o backup gerado continua passando, com o texto explicativo', async () => {
    const text = await exportBackupText(sample());
    expect(JSON.parse(text).about).toMatch(/Importar backup/);
    expect((await inspectBackup(text)).kind).toBe('ok');
  });
});

describe('Importação: o que se perde ao substituir', () => {
  it('conta o que só existe aqui e o que foi alterado aqui depois do backup; ignora conteúdo nativo', () => {
    const here = make({
      moodEntries: [
        { ...base('a'), at: '2026-03-01T10:00:00', valence: 1 },
        { ...base('b', '2026-05-01T00:00:00.000Z'), at: '2026-03-02T10:00:00', valence: 2, note: 'editado depois' },
        { ...base('c'), at: '2026-03-03T10:00:00', valence: 0 },
      ],
    });
    const file = make({
      moodEntries: [
        { ...base('a'), at: '2026-03-01T10:00:00', valence: 1 },
        { ...base('b'), at: '2026-03-02T10:00:00', valence: 2 },
      ],
    });
    const loss = replaceLoss(here, file);
    expect(loss).toMatchObject({ totalMissing: 1, totalNewerHere: 1, missing: { moodEntries: 1 }, newerHere: { moodEntries: 1 } });
    expect(replaceLoss(file, file).totalMissing + replaceLoss(file, file).totalNewerHere).toBe(0);
  });
});

describe('Importação: mesclar o mesmo arquivo', () => {
  it('nada a importar: zero novos e zero atualizados', () => {
    const d = sample();
    const r = mergeData(d, d, 'newest').report;
    expect([r.totalAdded, r.totalUpdated, r.totalKept]).toEqual([0, 0, 0]);
    expect(r.totalIdentical).toBeGreaterThan(0);
  });
});

describe('Importação: erros em linguagem comum', () => {
  it('coleção, número, data e campo', () => {
    const raw = { moodEntries: [{}, { at: '2026-03-03T10:00:00', valence: 9 }] };
    expect(describeIssue({ path: ['moodEntries', 1, 'valence'], code: 'too_big', origin: 'number' }, raw)).toBe(
      'Registros de humor, nº 2 (3 de março de 2026): humor — valor acima do permitido',
    );
    expect(describeIssue({ path: ['people', 0, 'name'], code: 'invalid_type', message: 'Invalid input: expected string, received undefined' }, {})).toBe('Pessoas do Círculo das Relações, nº 1: nome — está faltando');
  });
  it('no arquivo inteiro: mensagem sem caminhos técnicos', () => {
    const d: any = JSON.parse(JSON.stringify(emptyData()));
    d.moodEntries = [{ ...base('x'), at: '2026-03-03T10:00:00', valence: 9 }];
    const r = parseAppData(d);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.details?.[0]).toMatch(/^Registros de humor, nº 1 \(3 de março de 2026\): humor —/);
  });
});

const theme = (id: string) => ({ id, name: 'Tema ' + id, createdAt: T, updatedAt: T, colors: { primary: '#112233', accent: '#aa5500', background: '#ffffff', surface: '#f8f8f8', complement1: '#335577', complement2: '#ccbbaa' } });

describe('Importação: temas personalizados contam', () => {
  it('um tema novo no arquivo não é "nada a importar"', () => {
    const here = sample();
    const file = make({ ...here } as any, { customThemes: [theme('t1')] });
    const r = mergeData(here, file, 'newest').report;
    expect([r.totalAdded, r.totalUpdated, r.themes]).toEqual([0, 0, 1]);
    expect(mergeData(file, file, 'newest').report.themes).toBe(0);
  });
  it('substituir conta os temas que só existem aqui', () => {
    const here = make({}, { customThemes: [theme('t1'), theme('t2')] });
    const file = make({}, { customThemes: [theme('t1')] });
    expect(replaceLoss(here, file).themesMissing).toBe(1);
  });
});

describe('Markdown: instantes UTC viram a data local; hora flutuante fica como está', () => {
  it('localDayOf', () => {
    expect(localDayOf('2026-03-01T10:00:00')).toBe('2026-03-01');
    expect(localDayOf('2026-03-01')).toBe('2026-03-01');
    const inst = '2026-03-02T01:30:00.000Z';
    const d = new Date(inst);
    expect(localDayOf(inst)).toBe(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  });
});
