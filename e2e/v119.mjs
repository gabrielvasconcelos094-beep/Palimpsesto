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
const shot = (p, n) => (SHOT ? p.screenshot({ path: `${SHOT}/${n}.png`, fullPage: n === 'releitura' }) : null);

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

/* 3. Repertório: abrir é ler; editar só ao pedir; Concluir volta à leitura com o que mudou. */
{
  const p = await open();
  const id = await p.evaluate(() => {
    const id = window.__pal.store.upsert('repertoire', { kind: 'resource', name: 'Caminhar', circumstances: 'Cabeça cheia', tags: ['trabalho'] }).id;
    location.hash = `#/guia/item/${id}`;
    return id;
  });
  await p.getByRole('heading', { level: 1, name: 'Caminhar' }).waitFor();
  assert.equal(await p.locator('main textarea, main input').count(), 0);
  const at = await p.evaluate((id) => window.__pal.store.get('repertoire', id).updatedAt, id);
  await p.waitForTimeout(700);
  assert.equal(await p.evaluate((id) => window.__pal.store.get('repertoire', id).updatedAt, id), at, 'ler não altera');
  await p.getByRole('button', { name: 'Editar', exact: true }).click();
  await p.getByLabel('Descrição').fill('Vinte minutos bastam');
  await p.getByRole('button', { name: 'Concluir' }).click();
  await p.getByText('Vinte minutos bastam').waitFor();
  assert.equal(await p.locator('main textarea').count(), 0);
  ok('item do repertório abre em leitura');
}

/* 4. Texto no maior tamanho, telas estreitas e os dois estilos: nada rola para o lado. */
for (const [width, textScale, visualStyle] of [[360, 1.4, 'minimal'], [320, 1.4, 'organic'], [393, 1, 'organic']]) {
  const p = await open({ viewport: { width, height: 740 } });
  await p.evaluate(async (prefs) => { await window.__pal.seed(); window.__pal.store.setPreferences(prefs); }, { textScale, visualStyle });
  const exp = await p.evaluate(() => window.__pal.store.getState().data.experiences[0].id);
  for (const r of ['/', '/diario', '/mapa', '/guia', '/guia?t=acompanhamento', `/diario/experiencia/${exp}`, '/trajetoria', '/trajetoria/oscilacoes', '/trajetoria/regularidade', '/trajetoria/emocoes', '/trajetoria/releitura', '/ajustes/dados', '/ajustes/sobre']) {
    await p.evaluate((r) => (location.hash = '#' + r), r);
    await p.locator('h1').waitFor({ state: 'attached' });
    await p.waitForTimeout(80);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(over <= 0, `${r} passa ${over}px da largura (${width}px, texto ${textScale}, ${visualStyle})`);
  }
}
ok('texto grande e tela estreita sem rolagem lateral');

/* 5. Releitura: junta o mês, guarda o que a pessoa escreve e troca de período sem misturar. */
{
  const p = await open();
  await p.evaluate(async () => { await window.__pal.seed(); location.hash = '#/trajetoria'; });
  await p.getByRole('button', { name: /Reler a semana ou o mês/ }).click();
  await p.getByRole('button', { name: 'Mês anterior' }).click();
  const url = await p.evaluate(() => location.hash);
  const month = /d=(\d{4}-\d{2})/.exec(url)[1];
  await p.getByText(/registros? de humor em \d+ dias?/).waitFor();
  await p.locator('.review-days').waitFor();
  const expected = await p.evaluate((m) => window.__pal.store.getState().data.moodEntries.filter((x) => x.at.startsWith(m)).length, month);
  await p.getByText(new RegExp(`^${expected} registros? de humor`)).waitFor();
  await p.getByRole('textbox').fill('Voltar a caminhar cedo.');
  await shot(p, 'releitura');
  await p.getByRole('button', { name: 'Semana', exact: true }).click(); // sai antes do salvamento automático
  assert.equal(await p.getByRole('textbox').inputValue(), '');
  await p.getByRole('button', { name: 'Mês', exact: true }).click();
  assert.equal(await p.getByRole('textbox').inputValue(), 'Voltar a caminhar cedo.');
  const saved = await p.evaluate(() => window.__pal.store.getState().data.reviews);
  assert.deepEqual(saved.map((r) => [r.kind, r.start, r.text]), [['month', `${month}-01`, 'Voltar a caminhar cedo.']]);
  while (await p.getByRole('button', { name: 'Próximo mês' }).isEnabled()) await p.getByRole('button', { name: 'Próximo mês' }).click();
  assert.equal((await p.evaluate(() => location.hash)).slice(-10, -3), await p.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }));
  await p.getByRole('button', { name: 'Voltar', exact: true }).click();
  await p.getByRole('heading', { name: 'Trajetória' }).waitFor();
  ok('releitura do mês e da semana');
}

/* 6. Aviso de backup: aparece uma vez, dispensa de verdade e nunca num dia difícil. */
{
  const p = await open();
  await p.evaluate(() => {
    const s = window.__pal.store;
    for (let i = 0; i < 12; i++) s.upsert('moodEntries', { at: '2026-01-0' + ((i % 9) + 1) + 'T10:00:00', valence: 0, timePrecision: 'exact', createdAt: '2026-01-05T10:00:00.000Z' });
  });
  const nudge = p.locator('.nudge');
  await nudge.getByText('Ainda não há backup deste aparelho').waitFor();
  await shot(p, 'aviso');
  const id = await p.evaluate(() => { const d = new Date(Date.now() - 60000), z = (n) => String(n).padStart(2, '0'); return window.__pal.store.upsert('moodEntries', { at: `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:00`, valence: -2, timePrecision: 'exact' }).id; });
  await nudge.waitFor({ state: 'detached' });
  await p.evaluate((id) => window.__pal.store.remove('moodEntries', id), id);
  await nudge.getByRole('button', { name: 'Agora não' }).click();
  await nudge.waitFor({ state: 'detached' });
  await p.evaluate(() => window.__pal.store.flush());
  await p.reload();
  await p.getByRole('heading', { level: 1 }).waitFor();
  assert.equal(await nudge.count(), 0);
  ok('aviso de backup discreto e dispensável');
}

/* 7. Lembrete diário: só se pedir; registrar hoje cancela o de hoje; desligar cancela todos. */
{
  const p = await open();
  const daily = () => p.evaluate(() => Object.entries(window.__reminders?.scheduled ?? {}).filter(([k]) => Number(k) >= 2e9).map(([, v]) => v));
  const waitCount = (f) => p.waitForFunction(f, null, { timeout: 5000 });
  await p.waitForTimeout(900);
  assert.equal((await daily()).length, 0);
  await p.evaluate(() => (location.hash = '#/ajustes'));
  await p.getByRole('button', { name: /Lembrete diário/ }).click();
  await p.getByRole('checkbox', { name: /Lembrar uma vez por dia/ }).or(p.getByRole('switch', { name: /Lembrar uma vez por dia/ })).click();
  await p.locator('input[type=time]').fill('23:59');
  await p.waitForTimeout(400);
  await shot(p, 'lembrete');
  await waitCount(() => Object.keys(window.__reminders?.scheduled ?? {}).filter((k) => Number(k) >= 2e9).length === 14);
  for (const x of await daily()) assert.doesNotMatch(`${x.title} ${x.body}`, /humor|saúde|pensamento|Palimpsesto/i);
  await p.evaluate(() => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); window.__pal.store.upsert('moodEntries', { at: `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T00:01:00`, valence: 1, timePrecision: 'exact' }); });
  await waitCount(() => Object.keys(window.__reminders.scheduled).filter((k) => Number(k) >= 2e9).length === 13);
  await p.evaluate(() => { const s = window.__pal.store; s.setDevice({ dailyReminder: { ...s.getState().device.dailyReminder, enabled: false } }); });
  await waitCount(() => Object.keys(window.__reminders.scheduled).filter((k) => Number(k) >= 2e9).length === 0);
  ok('lembrete diário');
}

/* fim */
assert.deepEqual(errors, []);
await browser.close();
console.log('v119 ok');
