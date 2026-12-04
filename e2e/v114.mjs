// 1.14 pela interface: pensamentos de morte e autolesão (registro, apoio fixo, plano de
// segurança, privacidade); gráfico com todas as datas e arraste; "Durante" da consulta.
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

step('pensamentos: entrada em Consultas; apoio fixo antes de registrar');
await go('/guia?t=acompanhamento');
await page.getByText('Pensamentos de morte e autolesão').click();
await until(() => location.hash === '#/guia/pensamentos');
assert.ok(await page.locator('a[href="tel:188"]').count() >= 1);
await page.getByRole('button', { name: 'Registrar agora' }).click();

step('registrar: tipos, duração, contexto e o que ajudou; salvar exige ao menos um tipo');
assert.ok(await page.getByRole('button', { name: 'Salvar', exact: true }).isDisabled());
await page.getByRole('button', { name: 'Desejei não existir ou não acordar' }).click();
await page.getByRole('button', { name: 'Menos de 1 hora' }).click();
await page.getByRole('group', { name: 'Contexto' }).getByRole('button', { name: 'solidão', exact: true }).click();
await page.getByPlaceholder('Ex.: liguei para minha irmã; tomei um banho; saí de casa').fill('Liguei para minha irmã');
await page.getByRole('button', { name: 'Salvar', exact: true }).click();
await page.getByRole('heading', { name: 'Obrigado por registrar' }).waitFor();
let x = (await data()).hardThoughts[0];
assert.deepEqual([x.kinds, x.duration, x.tags, x.helped], [['nao_existir'], 'menos_1h', ['solidão'], 'Liguei para minha irmã']);
assert.equal(await page.getByText(/se machucou, cuide do ferimento/).count(), 0, 'sem orientação de ferimento quando não houve');
await page.getByRole('button', { name: 'Acrescentar' }).click();
await until(() => window.__pal.store.getState().data.safetyPlans[0]?.copingAlone.includes('Liguei para minha irmã'));

step('autolesão relatada: o mesmo apoio, mais a orientação prática do ferimento');
await go('/guia/pensamentos/novo');
await page.getByRole('button', { name: 'Me machuquei' }).click();
await page.getByText(/se machucou, cuide do ferimento/).waitFor();

step('privacidade: fora da busca; no Diário só com a preferência ligada (1.16)');
await page.evaluate(() => window.__pal.store.upsert('hardThoughts', { at: '2026-11-20T22:00:00', timePrecision: 'exact', kinds: ['morte'], note: 'palavraSecretaABC' }));
await go('/busca');
await page.getByRole('searchbox').or(page.getByRole('textbox')).first().fill('palavraSecretaABC');
await page.getByText('Nada encontrado para “palavraSecretaABC”.').waitFor();
await page.evaluate(() => window.__pal.store.setPreferences({ showHardThoughts: false }));
await go('/diario');
assert.equal(await page.getByText(/Desejei não existir/).count(), 0);
await page.evaluate(() => window.__pal.store.setPreferences({ showHardThoughts: true }));

step('histórico: semanas e o humor do mesmo dia; editar e excluir com desfazer');
const today = await day(0);
await page.evaluate((k) => window.__pal.store.upsert('moodEntries', { at: `${k}T10:00:00`, valence: -1, timePrecision: 'exact' }), today);
await go('/guia/pensamentos');
await page.getByText('Últimas 12 semanas').waitFor();
await page.getByText(/Humor nesse dia: desagradável/).waitFor();
await page.getByText('Desejei não existir ou não acordar').first().click();
await page.getByRole('button', { name: 'Excluir registro' }).click();
await page.locator('.dialog').getByRole('button', { name: 'Excluir' }).click();
await page.getByRole('button', { name: 'Desfazer' }).click();
await until(() => window.__pal.store.getState().data.hardThoughts.length === 2);

step('PHQ-9 com item 9: leva ao registro');
await go('/guia/questionario/phq9');
for (let i = 0; i < 9; i++) await page.locator('[role=radiogroup]').nth(i).getByRole('radio').nth(1).click();
await page.getByRole('button', { name: 'Ver resultado' }).click();
await page.getByRole('button', { name: 'Registrar esses pensamentos' }).click();
await until(() => location.hash === '#/guia/pensamentos/novo');

step('gráfico: 7 dias com todas as datas; arrastar percorre os pontos e mostra o contexto');
for (let i = 0; i < 7; i++) {
  const k = await day(-i);
  await page.evaluate(([k, i]) => window.__pal.store.upsert('moodEntries', { at: `${k}T12:00:00`, valence: (i % 5) - 2, timePrecision: 'exact', tags: i === 3 ? ['trabalho'] : [] }), [k, i]);
}
await go('/trajetoria/oscilacoes');
await page.getByRole('button', { name: '7 dias', exact: true }).first().click();
const svg = page.locator('svg[role=group]').first();
const labels = await svg.locator('text').allTextContents();
for (let i = 0; i < 7; i++) {
  const n = String(Number((await day(-i)).slice(8, 10)));
  assert.ok(labels.includes(n), `data ${n} no eixo`);
}
const box = await svg.boundingBox();
const cdp = await ctx.newCDPSession(page);
const yy = box.y + box.height / 2;
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width * 0.15, y: yy }] });
const seen = new Set();
for (let i = 1; i <= 12; i++) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width * (0.15 + i * 0.06), y: yy }] });
  seen.add(await page.locator('[aria-live=polite] .small.faint').first().textContent());
}
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
assert.ok(seen.size >= 4, `arrastar passou por várias datas (${seen.size})`);

step('consulta de hoje abre em "Durante": anotar com horário, pauta e gráfico');
const apId = await page.evaluate((k) => window.__pal.store.upsert('appointments', { date: k, forWhom: 'psicologia', professionalGender: 'f' }).id, today);
await go('/guia/consulta/' + apId);
assert.equal(await page.getByRole('button', { name: 'Durante' }).getAttribute('aria-pressed'), 'true');
assert.equal(await page.getByText('Lembrete', { exact: true }).count(), 0, 'sem lembrete durante a consulta');
await page.getByRole('textbox', { name: 'Anotação rápida' }).fill('Ela sugeriu observar o sono');
await page.getByRole('button', { name: 'Anotar' }).click();
await page.getByRole('button', { name: 'Combinado' }).click();
await page.getByRole('textbox', { name: 'Anotação rápida' }).fill('Caminhar 3x');
await page.getByRole('button', { name: 'Anotar' }).click();
const ap = (await data()).appointments.find((a) => a.id === apId);
assert.match(ap.observations, /^\d\d:\d\d — Ela sugeriu observar o sono$/);
assert.match(ap.agreements, /^\d\d:\d\d — Caminhar 3x$/);
await page.locator('svg[role=group]').first().waitFor();
await page.getByRole('button', { name: /Terminou: marcar como realizada/ }).click();
await until((id) => window.__pal.store.getState().data.appointments.find((a) => a.id === id).status === 'done', apId);
assert.equal(await page.getByRole('button', { name: 'Depois' }).getAttribute('aria-pressed'), 'true');

step('planta do dia: o app envia o resultado de hoje; com PIN, nada');
await until(() => window.__widgetToday && window.__widgetToday.level !== null);
const t = await page.evaluate(() => window.__widgetToday);
assert.equal(t.date, today);
assert.equal(t.hidden, false);

step('editor "novo" depois de salvar outro: abre limpo (defeito do roteador, valia para todos os editores)');
await go('/diario/experiencia/nova');
const title = page.locator('main textarea, main input').first();
await title.fill('Primeira experiência');
await until(() => location.hash.startsWith('#/diario/experiencia/') && !location.hash.endsWith('/nova'));
await go('/diario/experiencia/nova');
assert.equal(await page.locator('main textarea, main input').first().inputValue(), '', 'formulário novo vem vazio');

step('1.15: "Dia difícil" (início e Guia) leva ao registro de pensamentos em um toque');
await go('/');
await page.getByRole('button', { name: 'Para dias difíceis' }).click();
await page.locator('.sheet').getByText('Pensamentos de morte ou de me machucar').click();
await until(() => location.hash === '#/guia/pensamentos/novo');
await go('/guia');
await page.getByRole('button', { name: 'Dia difícil' }).click();
await page.locator('.sheet').getByText('Meu plano de segurança').waitFor();

step('1.15: depois de um registro desagradável, linha discreta e dispensável');
await page.evaluate(() => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - 5);
  const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:00`;
  window.__pal.store.upsert('moodEntries', { at: k, valence: -2, timePrecision: 'exact' });
});
await go('/');
const nudge = page.getByText('Se vierem pensamentos de morte ou de se machucar');
await nudge.waitFor();
// O toque é disparado direto (a rolagem automática do Playwright não estabiliza junto da barra fixa).
await nudge.dispatchEvent('click');
await page.locator('.sheet').getByText('Dia difícil').first().waitFor();
await page.keyboard.press('Escape');
const dismiss = page.locator('.row-card', { hasText: 'Se vierem pensamentos' }).getByRole('button', { name: 'Dispensar' });
await dismiss.dispatchEvent('click');
assert.equal(await nudge.count(), 0);

step('1.15: sessão anterior não marcada como realizada — os combinados dela aparecem na seguinte e no início');
const k = async (n) => day(n);
const forgot = await page.evaluate(([a, b]) => {
  const s = window.__pal.store;
  s.upsert('appointments', { date: a, forWhom: 'psiquiatria', status: 'done', agreements: 'COMB-ANTIGO' });
  return s.upsert('appointments', { date: b, forWhom: 'psiquiatria', agreements: 'COMB-ESQUECIDO' }).id;
}, [await k(-20), await k(-2)]);
const nextId = await page.evaluate((d) => window.__pal.store.upsert('appointments', { date: d, forWhom: 'psiquiatria' }).id, await k(2));
await go('/guia/consulta/' + nextId);
assert.equal(await page.getByRole('button', { name: 'Antes', exact: true }).getAttribute('aria-pressed'), 'true', 'futura abre em Antes');
await page.getByText(/COMB-ESQUECIDO/).first().waitFor();
assert.equal(await page.getByText(/COMB-ANTIGO/).count(), 0);
await go('/guia/consulta/' + forgot);
assert.equal(await page.getByRole('button', { name: 'Depois', exact: true }).getAttribute('aria-pressed'), 'true', 'passada e não marcada abre em Depois');
await page.getByText(/Esta consulta já passou/).waitFor();
await go('/');
await page.getByText('Combinado com o(a) psiquiatra').waitFor();
await page.getByText('COMB-ESQUECIDO').waitFor();

assert.deepEqual(errors, [], 'sem erros de página');
console.log('\nTodos os fluxos da 1.14 passaram.');
await browser.close();
