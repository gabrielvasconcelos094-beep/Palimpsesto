import { describe, expect, it } from 'vitest';
import { KEY_DATA, KEY_DEVICE, KEY_PREV, SAFETY_PREFIX, Store } from '../src/data/store';
import { MemoryStorage } from '../src/data/storage';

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
