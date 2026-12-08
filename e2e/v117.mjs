// 1.17 pela interface: pensamentos de morte na consulta (Antes e Durante, com "Pôr na pauta" para
// registros que ficaram de fora); registros abrem em visualização e fechar não muda nada;
// Círculo das Relações (adicionar, atualizar sem apagar o histórico, marcar pessoas no humor).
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

step('pensamento registrado sem ir para a pauta (como antes da 1.16) — a consulta mostra mesmo assim');
const d2 = await day(-2);
const appt = await day(3);
const apId = await page.evaluate(([d2, appt]) => {
  window.__pal.store.upsert('hardThoughts', { at: `${d2}T22:00:00`, timePrecision: 'exact', kinds: ['suicidio'] });
  window.__pal.store.upsert('moodEntries', { at: `${d2}T09:00:00`, valence: 1, timePrecision: 'exact' });
  return window.__pal.store.upsert('appointments', { date: appt, forWhom: 'psicologia' }).id;
}, [d2, appt]);
await go(`/guia/consulta/${apId}`);
const card = page.getByRole('button', { name: /Pensamentos de morte ou autolesão no período/ });
await card.waitFor();
assert.equal(await card.getAttribute('aria-expanded'), 'false', 'fechado por padrão (privacidade)');
assert.equal(await page.getByText('Pensei em me matar').count(), 0, 'detalhes só ao abrir');
await card.click();
await page.getByText(/Pensei em me matar/).first().waitFor();
await page.getByRole('button', { name: 'Pôr na pauta' }).click();
await page.getByText('Está na pauta desta consulta.').waitFor();
let d = await data();
let item = d.agenda.find((a) => a.source === 'thoughts');
assert.deepEqual(item.dates, [d2]);

step('Durante também mostra');
await page.getByRole('radio', { name: 'Durante' }).or(page.getByRole('button', { name: 'Durante', exact: true })).first().click();
await page.getByRole('button', { name: /Pensamentos de morte ou autolesão no período/ }).waitFor();

step('excluir o registro: a pauta aberta acompanha');
const tId = d.hardThoughts[0].id;
await go(`/guia/pensamentos/${tId}`);
await page.getByRole('button', { name: 'Editar' }).waitFor();
assert.equal(await page.locator('textarea').count(), 0, 'abre em visualização');
await page.getByRole('button', { name: /Excluir/ }).first().click();
await page.getByRole('button', { name: 'Excluir', exact: true }).last().click();
await until(() => window.__pal.store.getState().data.hardThoughts.length === 0);
d = await data();
assert.equal(d.agenda.filter((a) => a.source === 'thoughts' && !a.doneAt).length, 0, 'assunto do app sai da pauta');

step('humor abre em visualização; fechar não altera nada');
const m = d.moodEntries[0];
await go(`/diario?registro=${m.id}`);
const dlg = page.getByRole('dialog', { name: 'Registro de humor' });
await dlg.waitFor();
await dlg.getByRole('button', { name: 'Editar' }).waitFor();
await dlg.getByRole('button', { name: 'Fechar' }).click();
d = await data();
assert.equal(d.moodEntries[0].updatedAt, m.updatedAt, 'nada salvo ao só olhar');

step('experiência e evento abrem em visualização');
const [xId, eId] = await page.evaluate((d2) => [
  window.__pal.store.upsert('experiences', { at: `${d2}T10:00:00`, timePrecision: 'exact', title: 'Conversa difícil no trabalho' }).id,
  window.__pal.store.upsert('events', { title: 'Mudança de casa', date: d2 }).id,
], d2);
const before = await data();
await go(`/diario/experiencia/${xId}`);
await page.getByText('Conversa difícil no trabalho').waitFor();
assert.equal(await page.locator('textarea').count(), 0);
await page.getByRole('button', { name: 'Editar' }).first().click();
await page.locator('textarea').first().waitFor();
await go(`/diario/acontecimento/${eId}`);
await page.getByText('Mudança de casa').first().waitFor();
assert.equal(await page.locator('input[type=text], textarea').count(), 0, 'evento em visualização');
const after = await data();
assert.equal(after.experiences.find((x) => x.id === xId).updatedAt, before.experiences.find((x) => x.id === xId).updatedAt);

step('Círculo vazio → adicionar pessoa');
await go('/mapa?t=relacoes');
await go('/mapa/pessoa/nova');
await page.getByPlaceholder('Ex.: Mãe, Ana, colega do estágio').fill('Ana Luiza');
await page.getByRole('group', { name: 'Que relação é' }).getByRole('button', { name: 'Amizade' }).click();
await page.getByRole('radio', { name: /Muito perto/ }).click();
await page.getByRole('radiogroup', { name: 'O quanto esta relação te faz bem?' }).getByRole('radio', { name: 'Muito' }).click();
await page.getByRole('button', { name: 'Adicionar ao círculo' }).click();
await until(() => location.hash.startsWith('#/mapa/pessoa/') && !location.hash.includes('nova'));
d = await data();
const ana = d.people[0];
assert.deepEqual([ana.name, ana.group, ana.history.length, ana.history[0].ring, ana.history[0].support], ['Ana Luiza', 'amizade', 1, 'inner', 3]);

step('um momento passado não apaga o atual');
await page.getByRole('button', { name: /Atualizar como está esta relação/ }).click();
const sh = page.getByRole('dialog');
await sh.locator('input[type=date]').fill(await day(-150));
await sh.getByRole('radio', { name: /^Perto/ }).click();
await sh.getByRole('radiogroup', { name: 'O quanto esta relação te causa mal-estar?' }).getByRole('radio', { name: 'Moderadamente' }).click();
await sh.getByRole('button', { name: 'Guardar este momento' }).click();
await until(() => window.__pal.store.getState().data.people[0].history.length === 2);
d = await data();
assert.deepEqual(d.people[0].history.map((h) => h.ring), ['middle', 'inner'], 'em ordem; o atual continua');

step('no círculo: a pessoa aparece e a comparação mostra a aproximação');
await go('/mapa?t=relacoes');
await page.getByRole('button', { name: /^Ana Luiza: muito perto/ }).waitFor();
await page.getByRole('radio', { name: 'vs. 3 meses' }).or(page.getByRole('button', { name: 'vs. 3 meses' })).first().click();
await page.getByText('Aproximaram-se').first().waitFor();

step('marcar pessoas num registro de humor; nova pessoa pelo próprio registro');
await go('/');
await page.getByRole('button', { name: 'Agradável', exact: true }).click();
const people = page.getByRole('group', { name: 'Pessoas' });
await people.getByRole('button', { name: 'Ana Luiza' }).click();
await people.getByRole('button', { name: /pessoa/ }).click();
await page.getByLabel('Nome da pessoa').fill('Rafa');
await page.getByRole('button', { name: 'Acrescentar' }).click();
await page.getByRole('button', { name: /^Salvar/ }).first().click();
await until(() => window.__pal.store.getState().data.moodEntries.some((m) => m.personIds.length === 2));
d = await data();
const rafa = d.people.find((p) => p.name === 'Rafa');
assert.ok(rafa && rafa.history.length === 0, 'Rafa criada sem lugar no círculo');

step('página da pessoa lista o registro de humor e abre no lugar');
await go(`/mapa/pessoa/${ana.id}`);
await page.getByText(/Nos seus registros de humor/i).first().waitFor();
await go('/mapa?t=relacoes');
await page.getByText('Ainda sem lugar no círculo').waitFor();

assert.deepEqual(errors, []);
await browser.close();
console.log('ok v117');
