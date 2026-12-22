import { describe, expect, it } from 'vitest';
import { KEY_DATA, KEY_DEVICE, KEY_PREV, SAFETY_PREFIX, Store } from '../src/data/store';
import { MemoryStorage } from '../src/data/storage';
import { initialData } from '../src/data/defaults';
import { buildMarkdown } from '../src/data/markdown';
import { mergeData } from '../src/data/merge';
import { migrate } from '../src/data/migrations';
import { parseAppData } from '../src/data/validate';
import { afterImport, backupDue, DAILY_AHEAD, DAILY_BASE, dailyPlan, reviewPrompt } from '../src/domain/nudges';
import { buildReview, findReview, reviewRange, shiftReview, spaced } from '../src/domain/review';
import { CollectionSchemas, DeviceSettingsSchema, type AppData } from '../src/domain/schema';
import { searchAll } from '../src/domain/search';
import { notificationId } from '../src/platform/reminders';
import { plural } from '../src/domain/util';

const mood = (day = '2026-01-01') => ({ at: `${day}T10:00:00`, valence: 1, timePrecision: 'exact' }) as any;
const open = async (storage: MemoryStorage) => {
  const s = new Store(storage, 0, 0);
  await s.load();
  return s;
};
/** Instalação com um registro e cópia da sessão anterior. */
async function used() {
  const storage = new MemoryStorage();
  const a = await open(storage);
  a.upsert('moodEntries', mood());
  a.setDevice({ onboardingDone: true });
  await a.flush();
  await open(storage);
  return storage;
}

describe('1.19 — abrir os dados sem nunca apagá-los', () => {
  it('falha passageira de leitura: tenta de novo e abre normalmente', async () => {
    const storage = await used();
    storage.failReads = 2;
    const s = await open(storage);
    expect(s.getState().ready).toBe(true);
    expect(s.list('moodEntries')).toHaveLength(1);
    expect(s.getState().recoveryNotice).toBeNull();
  });

  it('falha persistente: não abre vazio, não grava nada e volta quando a leitura volta', async () => {
    const storage = await used();
    const before = new Map(storage.map);
    storage.failReads = 50;
    const s = await open(storage);
    expect(s.getState().ready).toBe(false);
    expect(s.getState().loadError).toMatch(/leitura/);
    expect(() => s.upsert('moodEntries', mood('2026-02-02'))).toThrow();
    s.setDevice({ onboardingDone: false });
    await s.flush();
    expect(storage.map).toEqual(before);
    storage.failReads = 0;
    await s.load();
    await s.flush();
    expect(s.getState()).toMatchObject({ ready: true, loadError: null });
    expect(s.list('moodEntries')).toHaveLength(1);
    expect(s.getState().device.onboardingDone).toBe(true);
  });

  it('não conseguir ler as configurações também interrompe (o PIN não pode sumir)', async () => {
    const storage = await used();
    const read = storage.read.bind(storage);
    storage.read = async (k) => {
      if (k === KEY_DEVICE) throw new Error('falha de leitura');
      return read(k);
    };
    expect((await open(storage)).getState().ready).toBe(false);
  });

  it('arquivo principal ausente: usa a cópia da sessão anterior, avisa e a preserva', async () => {
    const storage = await used();
    const prev = storage.map.get(KEY_PREV);
    storage.map.delete(KEY_DATA);
    const s = await open(storage);
    expect(s.list('moodEntries')).toHaveLength(1);
    expect(s.getState().recoveryNotice).toMatch(/não foi encontrado.*sessão anterior/);
    expect(storage.map.get(KEY_PREV)).toBe(prev);
    expect(JSON.parse(storage.map.get(KEY_DATA)!).moodEntries).toHaveLength(1);
  });

  it('sem principal nem anterior (ou anterior danificada): usa a cópia de segurança mais recente', async () => {
    const storage = await used();
    const s0 = await open(storage);
    await s0.createSafetyCopy('teste');
    storage.map.set(`${SAFETY_PREFIX}9999.json`, '{quebrada');
    storage.map.delete(KEY_DATA);
    storage.map.set(KEY_PREV, '{quebrado');
    const s = await open(storage);
    expect(s.list('moodEntries')).toHaveLength(1);
    expect(s.getState().recoveryNotice).toMatch(/cópia de segurança interna de \d\d\/\d\d\/\d{4}/);
  });

  it('aparelho sem nada é uma instalação nova, sem aviso', async () => {
    const s = await open(new MemoryStorage());
    expect(s.getState()).toMatchObject({ ready: true, loadError: null, recoveryNotice: null });
  });

  it('apagar tudo continua apagando: nada volta das cópias ao abrir de novo', async () => {
    const storage = await used();
    const a = await open(storage);
    await a.createSafetyCopy('teste');
    await a.eraseEverything();
    expect((await open(storage)).list('moodEntries')).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
let n = 0;
const make = (c: keyof typeof CollectionSchemas, o: any): any => {
  const at = o.createdAt ?? '2026-11-10T12:00:00.000Z';
  return CollectionSchemas[c].parse({ id: `t${++n}`, createdAt: at, updatedAt: at, ...o });
};
const M = (at: string, valence: number, o: any = {}) => make('moodEntries', { at, valence, timePrecision: 'exact', ...o });
const base = (o: Partial<AppData> = {}): AppData => ({ ...initialData(), ...o });
const device = (o: any = {}) => DeviceSettingsSchema.parse(o);
const many = (count: number, createdAt: string) => Array.from({ length: count }, () => M('2026-10-01T10:00:00', 0, { createdAt }));

describe('1.19 — aviso de backup', () => {
  const now = new Date(2026, 11, 20, 12);
  it('nunca feito: só com 10 registros e uma semana de uso', () => {
    expect(backupDue(base({ moodEntries: many(9, '2026-10-01T10:00:00.000Z') }), device(), now)).toBeNull();
    expect(backupDue(base({ moodEntries: many(20, '2026-12-18T10:00:00.000Z') }), device(), now)).toBeNull();
    expect(backupDue(base({ moodEntries: many(10, '2026-10-01T10:00:00.000Z') }), device(), now)).toEqual({ daysSince: null, fresh: 10 });
  });
  it('já feito: precisa de 30 dias E registros novos; pode ser adiado', () => {
    const data = base({ moodEntries: [...many(50, '2026-10-01T10:00:00.000Z'), ...many(12, '2026-12-01T10:00:00.000Z')] });
    const last = new Date(2026, 10, 15, 12).toISOString();
    expect(backupDue(data, device({ lastBackupAt: last }), now)).toEqual({ daysSince: 35, fresh: 12 });
    expect(backupDue(data, device({ lastBackupAt: '2026-12-10T10:00:00.000Z' }), now)).toBeNull();
    expect(backupDue(base({ moodEntries: many(50, '2026-10-01T10:00:00.000Z') }), device({ lastBackupAt: last }), now)).toBeNull();
    expect(backupDue(data, device({ lastBackupAt: last, backupSnoozedUntil: '2026-12-21' }), now)).toBeNull();
    expect(backupDue(data, device({ lastBackupAt: last, backupSnoozedUntil: '2026-12-20' }), now)).not.toBeNull();
  });
});

describe('1.19 — depois de importar', () => {
  const now = new Date(2026, 11, 20, 12);
  const old = base({ moodEntries: many(50, '2026-10-01T10:00:00.000Z') });
  it('restaurar num celular novo não gera aviso de que falta backup', () => {
    expect(backupDue(old, device(), now)).not.toBeNull();
    const replaced = device(afterImport('replace', '2026-11-01T10:00:00.000Z', now));
    expect(replaced.lastBackupAt).toBe('2026-11-01T10:00:00.000Z');
    expect(backupDue(old, replaced, now)).toBeNull();
    // Registros novos depois do arquivo voltam a contar.
    expect(backupDue(base({ moodEntries: [...old.moodEntries, ...many(10, '2026-12-19T10:00:00.000Z')] }), replaced, now)).toMatchObject({ fresh: 10 });
  });
  it('mesclar só adia; data ausente, inválida ou no futuro não vira "último backup"', () => {
    for (const x of [afterImport('merge', '2026-11-01T10:00:00.000Z', now), afterImport('replace', '', now), afterImport('replace', '2027-05-01T00:00:00.000Z', now)])
      expect(x).toEqual({ backupSnoozedUntil: '2027-01-19' });
  });
});

describe('1.19 — lembrete diário', () => {
  const cfg = { enabled: true, time: '20:30' };
  it('duas semanas à frente, na hora local, sem hoje se já registrou ou se já passou', () => {
    const morning = new Date(2026, 11, 20, 9);
    const all = dailyPlan(cfg, false, morning);
    expect(all).toHaveLength(DAILY_AHEAD);
    expect([all[0].at.getDate(), all[0].at.getHours(), all[0].at.getMinutes()]).toEqual([20, 20, 30]);
    expect(dailyPlan(cfg, true, morning)[0].at.getDate()).toBe(21);
    expect(dailyPlan(cfg, false, new Date(2026, 11, 20, 21))[0].at.getDate()).toBe(21);
    expect(dailyPlan({ ...cfg, enabled: false }, false, morning)).toEqual([]);
  });
  it('ids únicos, válidos no Android e que nunca colidem com os das consultas', () => {
    const ids = dailyPlan(cfg, false, new Date(2026, 11, 25, 9)).map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id >= DAILY_BASE && id < 2 ** 31).toBe(true);
    for (let i = 0; i < 2000; i++) expect(notificationId(`consulta-${i}`)).toBeLessThan(DAILY_BASE);
  });
  it('vem desligado e recusa horário inválido', () => {
    expect(device().dailyReminder).toEqual({ enabled: false, time: '20:00' });
    expect(() => device({ dailyReminder: { enabled: true, time: '25:00' } })).toThrow();
  });
});

describe('1.19 — releitura', () => {
  const data = base({
    moodEntries: [
      M('2026-11-01T09:00:00', 1, { note: 'Primeiro dia do mês, acordei bem.' }),
      M('2026-11-01T20:00:00', 1),
      M('2026-11-30T23:59:00', -2, { note: 'Último dia do mês, muito cansaço.' }),
      M('2026-12-01T00:00:00', 2, { note: 'Já é dezembro e não entra na conta.' }),
      M('2026-11-10T10:00:00', 1, { note: 'curta' }),
    ],
    events: [make('events', { title: 'Viagem', date: '2026-10-28', endDate: '2026-11-02' }), make('events', { title: 'Mudança', date: '2026-12-03' })],
    sleepLogs: ['01', '02', '03'].map((d, i) => make('sleepLogs', { date: `2026-11-${d}`, hours: 6 + i })),
    hardThoughts: [make('hardThoughts', { at: '2026-11-05T22:00:00', timePrecision: 'exact', kinds: ['morte'] })],
  });

  it('respeita os limites do mês, une o que atravessa a borda e não inventa dias neutros', () => {
    const r = buildReview(data, 'month', '2026-11-15', '2026-12-22');
    expect([r.from, r.to, r.days.length]).toEqual(['2026-11-01', '2026-11-30', 30]);
    expect([r.records, r.dates]).toEqual([4, 3]);
    expect(r.byResult).toEqual([1, 0, 0, 2, 0]);
    expect(r.days.filter((d) => d.result === null)).toHaveLength(27);
    expect(r.events.map((e) => e.title)).toEqual(['Viagem']);
    expect(r.words.map((w) => w.at.slice(0, 10))).toEqual(['2026-11-01', '2026-11-30']);
    expect(r.sleep).toEqual({ nights: 3, median: 7 });
  });

  it('pensamentos só aparecem se a pessoa os deixa visíveis', () => {
    expect(buildReview(data, 'month', '2026-11-15').thoughtDates).toBe(1);
    const hidden = { ...data, preferences: { ...data.preferences, showHardThoughts: false } };
    expect(buildReview(hidden, 'month', '2026-11-15').thoughtDates).toBe(0);
  });

  it('navega entre meses e semanas, inclusive na virada do ano e no horário de verão', () => {
    expect(shiftReview('month', '2026-01-01', -1)).toBe('2025-12-01');
    expect(shiftReview('month', '2026-12-01', 1)).toBe('2027-01-01');
    expect(shiftReview('week', '2026-12-28', 1)).toBe('2027-01-04');
    expect(reviewRange('week', '2026-12-22')).toEqual({ from: '2026-12-21', to: '2026-12-27' });
    expect(buildReview(data, 'week', '2026-11-01').days).toHaveLength(7);
  });

  it('amostra espaçada: inclui a primeira e a última, sem repetir', () => {
    const s = spaced(Array.from({ length: 23 }, (_, i) => i), 5);
    expect([s[0], s[4], new Set(s).size]).toEqual([0, 22, 5]);
    expect(spaced([1, 2], 5)).toEqual([1, 2]);
  });

  it('convite só nos primeiros dias, com o que reler, sem releitura escrita e se não foi dispensado', () => {
    const full = base({ moodEntries: ['02', '05', '09', '14', '20'].map((d) => M(`2026-11-${d}T10:00:00`, 0)) });
    const now = new Date(2026, 11, 3, 10);
    expect(reviewPrompt(full, device(), now)).toBe('2026-11');
    expect(reviewPrompt(full, device(), new Date(2026, 11, 8, 10))).toBeNull();
    expect(reviewPrompt(full, device({ dismissedReview: '2026-11' }), now)).toBeNull();
    expect(reviewPrompt({ ...full, reviews: [make('reviews', { kind: 'month', start: '2026-11-01', text: 'Foi um mês longo.' })] }, device(), now)).toBeNull();
    expect(reviewPrompt({ ...full, preferences: { ...full.preferences, resurfacing: false } }, device(), now)).toBeNull();
    expect(reviewPrompt(base({ moodEntries: full.moodEntries.slice(1) }), device(), now)).toBeNull();
  });

  it('esquema 6 → 7 sem mexer no resto; duas releituras do mesmo mês se unem sem perder texto', () => {
    const v6: any = { ...data, schemaVersion: 6 };
    delete v6.reviews;
    const m = migrate(v6).data;
    expect(m.reviews).toEqual([]);
    expect(m.moodEntries).toEqual(data.moodEntries);
    const a = base({ reviews: [make('reviews', { kind: 'month', start: '2026-11-01', text: 'No celular antigo', updatedAt: '2026-12-01T10:00:00.000Z' })] });
    const b = base({ reviews: [make('reviews', { kind: 'month', start: '2026-11-01', text: 'No novo', updatedAt: '2026-12-02T10:00:00.000Z' })] });
    const merged = mergeData(a, b, 'newest').data.reviews;
    expect(merged).toHaveLength(1);
    expect([merged[0].text, merged[0].layers.map((l) => l.text)]).toEqual(['No novo', ['No celular antigo']]);
    const again = parseAppData(JSON.parse(JSON.stringify({ ...a, reviews: merged })));
    expect(again.ok && again.data.reviews).toEqual(merged);
  });

  it('entra na busca e no Markdown; achada mesmo se a semana passou a começar no domingo', () => {
    const w = make('reviews', { kind: 'week', start: '2026-11-02', text: 'Quero lembrar do mar.' });
    const d = base({ reviews: [w] });
    expect(findReview([w], 'week', '2026-11-01', '2026-11-07')).toBe(w);
    expect(searchAll(d, 'lembrar mar')[0]).toMatchObject({ kind: 'review', route: '/trajetoria/releitura?k=week&d=2026-11-02' });
    expect(buildMarkdown(d, { from: '2026-11-01', to: '2026-11-30', sections: ['reviews'] })).toMatch(/### Semana de 2 de novembro de 2026\n\n> Quero lembrar do mar\./);
  });
});

it('plural concorda com o número', () => {
  expect([0, 1, 2, -1].map((x) => plural(x, 'data', 'datas'))).toEqual(['0 datas', '1 data', '2 datas', '-1 data']);
});
