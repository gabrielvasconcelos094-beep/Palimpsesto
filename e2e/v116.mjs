// 1.16 pela interface, como paciente: o registro de pensamentos de morte aparece onde se olha —
// no registro de humor, no início, no Diário, na pauta da consulta e no gráfico —; o humor do
// dia nunca é alterado sozinho; tudo some com a preferência desligada.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_PATH ?? 'playwright');
const BASE = process.env.BASE ?? 'http://localhost:5179/';

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 393, height: 851 }, locale: 'pt-BR', hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const step = (s) => console.log('•', s);
const data = () => page.evaluate(() => window.__pal.store.getState().data);
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 5000 });
const go = async (r) => {
  await page.goto(BASE + '#' + r);
  await page.waitForFunction(() => window.__pal?.store.getState().ready);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
};
const day = (n) => page.evaluate((n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}, n);

await go('/');
await page.evaluate(() => window.__pal.store.setDevice({ onboardingDone: true }));
const today = await day(0);

step('manhã: humor "agradável" no começo do dia (00:01, para valer em qualquer hora); uma consulta marcada para daqui a 5 dias');
await page.evaluate((k) => {
  window.__pal.store.upsert('moodEntries', { at: `${k}T00:01:00`, valence: 1, timePrecision: 'exact' });
}, today);
const apptDate = await day(5);
await page.evaluate((d) => window.__pal.store.upsert('appointments', { date: d, forWhom: 'psiquiatria' }), apptDate);

step('no registro de humor: "Também tive pensamentos…" leva ao registro com o mesmo horário e contexto');
await go('/');
await page.getByRole('button', { name: 'Desagradável', exact: true }).click();
await page.getByRole('group', { name: 'Contexto' }).getByRole('button', { name: 'solidão', exact: true }).click();
await page.getByText('Também tive pensamentos de morte ou de me machucar').click();
await page.getByRole('button', { name: 'Salvar e continuar' }).click();
await until(() => location.hash === '#/guia/pensamentos/novo' || location.hash.startsWith('#/guia/pensamentos/novo?'));
let d = await data();
const mood = d.moodEntries.find((m) => m.valence === -1);
assert.ok(mood, 'o humor escolhido foi salvo');
await page.getByRole('button', { name: 'Pensei sobre a morte' }).click();
assert.ok(await page.getByRole('switch', { name: /Levar para a pauta/ }).isChecked(), 'pauta ligada por padrão');
await page.getByRole('button', { name: 'Salvar', exact: true }).click();
await page.getByRole('heading', { name: 'Obrigado por registrar' }).waitFor();
d = await data();
const t1 = d.hardThoughts[0];
assert.equal(t1.at, mood.at, 'mesmo horário do humor');
assert.deepEqual(t1.tags, ['solidão'], 'mesmo contexto');
assert.equal(d.moodEntries.length, 2, 'nenhum humor criado sozinho');
const item = d.agenda.find((a) => a.source === 'thoughts');
assert.deepEqual([item.text, item.dates, item.forWhom], ['Pensamentos de morte ou de me machucar (em 1 data)', [today], 'ambos']);
await page.getByText(/Está na pauta da consulta com .*psiquiatra de/).waitFor();
// Humor registrado no mesmo momento: não pergunta "como estou agora".
assert.equal(await page.getByRole('button', { name: 'Como estou' }).count(), 0);

step('mais tarde, pelo "+" do Diário: segundo registro; o humor da manhã não diz como estou agora');
await page.evaluate((k) => window.__pal.store.upsert('hardThoughts', { at: `${k}T23:50:00`, timePrecision: 'exact', kinds: ['nao_existir'] }), today);
await go('/diario');
await page.getByRole('button', { name: 'Novo registro' }).click();
await page.getByRole('dialog').getByRole('button', { name: /Pensamentos de morte ou de me machucar/ }).click();
await until(() => location.hash === '#/guia/pensamentos/novo');
await page.getByRole('button', { name: 'Pensei em me matar' }).click();
await page.getByRole('button', { name: 'Salvar', exact: true }).click();
await page.getByRole('heading', { name: 'Obrigado por registrar' }).waitFor();
d = await data();
assert.equal(d.agenda.filter((a) => a.source === 'thoughts').length, 1, 'um assunto só na pauta');
assert.equal(d.agenda.find((a) => a.source === 'thoughts').dates.length, 1, 'mesma data não repete');

step('início: os registros aparecem em "Registros de hoje", e a pergunta "como você está agora?"');
await go('/');
const list = page.locator('section', { hasText: 'Registros de hoje' });
assert.equal(await list.locator('.thought-row').count(), 3);
await list.getByText(/Seu último humor de hoje \(desagradável, \d\d:\d\d\) é de antes desses pensamentos/).waitFor();
await list.getByRole('button', { name: 'Registrar', exact: true }).click();
await page.getByRole('dialog').getByRole('radio', { name: /Muito desagradável/ }).click();
await page.getByRole('dialog').getByRole('button', { name: 'Salvar', exact: true }).click();
await until(() => window.__pal.store.getState().data.moodEntries.length === 3);
// O registro de agora é posterior a todos? Só se for depois das 23:50 de propósito — então
// o aviso some se o humor mais recente for o último registro do dia.
const lastThought = (await data()).hardThoughts.map((x) => x.at).sort().pop();
const lastMood = (await data()).moodEntries.map((x) => x.at).sort().pop();
if (lastMood >= lastThought) assert.equal(await list.getByText(/é de antes desses pensamentos/).count(), 0);
assert.ok(await page.locator('.week-thought').count() >= 1, 'marca na semana');

step('Diário: linha do tempo e calendário mostram o registro; abrir leva ao registro');
await go('/diario');
assert.ok(await page.locator('.thought-row').count() >= 3);
await go('/diario?v=calendario');
assert.ok(await page.getByText('pensamentos de morte ou de se machucar', { exact: true }).count() >= 1, 'legenda do calendário');
await page.locator('.thought-row').first().click();
await until(() => /#\/guia\/pensamentos\/[\w-]+$/.test(location.hash) && !location.hash.endsWith('/novo'));

step('pauta da consulta: o assunto está em "Antes"; a data abre o Diário com o registro');
const appt = (await data()).appointments[0];
await go(`/guia/consulta/${appt.id}`);
await page.getByText('Pensamentos de morte ou de me machucar (em 1 data)').waitFor();

step('gráfico da Trajetória: a data é marcada, com legenda');
await go('/trajetoria/oscilacoes');
await page.getByText(/Pensamentos de morte ou de se machucar \(1 data\)/).waitFor();

step('preferência desligada: some do início, do Diário, do gráfico e do registro de humor');
await page.evaluate(() => window.__pal.store.setPreferences({ showHardThoughts: false }));
await go('/');
assert.equal(await page.locator('.thought-row').count(), 0);
await page.getByRole('button', { name: 'Agradável', exact: true }).click();
assert.equal(await page.getByText('Também tive pensamentos de morte ou de me machucar').count(), 0);
await go('/diario');
assert.equal(await page.locator('.thought-row').count(), 0);
await go('/trajetoria/oscilacoes');
assert.equal(await page.getByText(/Pensamentos de morte ou de se machucar \(/).count(), 0);
await page.evaluate(() => window.__pal.store.setPreferences({ showHardThoughts: true }));

assert.deepEqual(errors, []);
await browser.close();
console.log('— Todos os fluxos da 1.16 passaram.');
