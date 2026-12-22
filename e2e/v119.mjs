/**
 * 1.19 — os dados nunca se perdem em silêncio: falha de leitura ao abrir, falha de gravação e
 * lembrete de backup. Uso: node e2e/v119.mjs (servidor na porta 5179; BASE= para outro).
 */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH ?? 'playwright');
const BASE = process.env.BASE ?? 'http://localhost:5179/';
const SHOT = process.env.SHOT;
const browser = await chromium.launch();
const errors = [];
const ok = (m) => console.log('✓', m);
async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 851 }, locale: 'pt-BR', ...opts });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(BASE);
  await p.waitForFunction(() => window.__pal?.store.getState().ready);
  await p.evaluate(() => window.__pal.store.setDevice({ onboardingDone: true }));
  return p;
}
const shot = (p, n) => (SHOT ? p.screenshot({ path: `${SHOT}/${n}.png` }) : null);

/* 1. Leitura falhando: a tela explica, nada é gravado, e "Tentar de novo" recupera. */
{
  const p = await open();
  await p.evaluate(async () => {
    const s = window.__pal.store;
    s.upsert('moodEntries', { at: '2026-01-01T10:00:00', valence: 1, timePrecision: 'exact' });
    await s.flush();
    s.__read = s.storage.read.bind(s.storage);
    s.storage.read = async () => { throw new Error('EIO'); };
    await s.load();
  });
  await p.getByRole('heading', { name: 'Não consegui abrir seus dados agora' }).waitFor();
  assert.equal(await p.locator('.nav').count(), 0);
  await shot(p, 'leitura');
  await p.evaluate(() => { const s = window.__pal.store; s.storage.read = s.__read; });
  await p.getByRole('button', { name: 'Tentar de novo' }).click();
  await p.locator('.nav').waitFor();
  assert.equal(await p.evaluate(() => window.__pal.store.getState().data.moodEntries.length), 1);
  ok('falha de leitura não apaga nada e se recupera');
}

/* 2. Gravação falhando: aviso visível em qualquer tela até resolver. */
{
  const p = await open();
  await p.evaluate(async () => {
    const s = window.__pal.store;
    s.__write = s.storage.write.bind(s.storage);
    s.storage.write = async () => { throw new Error('ENOSPC: sem espaço'); };
    s.upsert('moodEntries', { at: '2026-01-01T10:00:00', valence: 1, timePrecision: 'exact' });
    await s.flush();
    location.hash = '#/diario';
  });
  const warn = p.locator('.save-failed');
  await warn.waitFor();
  await shot(p, 'gravacao');
  await p.evaluate(() => { const s = window.__pal.store; s.storage.write = s.__write; });
  await warn.getByRole('button', { name: 'Tentar de novo' }).click();
  await warn.waitFor({ state: 'detached' });
  await p.reload();
  await p.waitForFunction(() => window.__pal?.store.getState().ready);
  assert.equal(await p.evaluate(() => window.__pal.store.getState().data.moodEntries.length), 1);
  ok('falha de gravação fica visível e é refeita');
}

/* fim */
assert.deepEqual(errors, []);
await browser.close();
console.log('v119 ok');
