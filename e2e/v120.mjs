/**
 * 1.20 — o que só acontece no Android (ponte real do Capacitor, ver lib/native.mjs).
 * Uso: node e2e/v120.mjs (servidor na porta 5179; BASE= para outro).
 */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { installNative } from './lib/native.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH ?? 'playwright');
const BASE = process.env.BASE ?? 'http://localhost:5179/';
const browser = await chromium.launch();
const errors = [];
const ok = (m) => console.log('✓', m);
const until = async (f, what, ms = 6000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`tempo esgotado: ${what}`);
};
async function open(opts) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 851 }, locale: 'pt-BR' });
  const p = await ctx.newPage();
  p.setDefaultTimeout(10_000);
  p.on('pageerror', (e) => errors.push(String(e)));
  const device = await installNative(p, opts);
  await p.goto(BASE);
  await p.waitForFunction(() => window.__pal?.store.getState().ready);
  assert.equal(await p.evaluate(() => window.Capacitor.isNativePlatform()), true);
  await p.evaluate(() => window.__pal.store.setDevice({ onboardingDone: true }));
  return { p, device };
}
const cases = [];
const DAILY = 2e9;
const daily = (d) => [...d.scheduled.values()].filter((n) => n.id >= DAILY);
const go = (p, h) => p.evaluate((x) => void (location.hash = x), h);

/* 1. O botão do lembrete diário liga no celular (relato do usuário na 1.19). */
cases.push(async () => {
  const { p, device } = await open();
  await go(p, '#/ajustes');
  await p.getByRole('button', { name: /Lembrete diário/ }).click();
  const sw = p.getByRole('switch', { name: /Lembrar uma vez por dia/ });
  await sw.click();
  await until(() => sw.isChecked(), 'o botão ligar');
  assert.equal(device.asked, 1);
  await until(() => daily(device).length >= 13, 'agendar duas semanas');
  assert.equal(device.exactAlarmScreens, 0, 'não pode abrir a tela "Alarmes e lembretes" do Android');
  ok('lembrete diário liga no Android');
});
const LETTER = 2_010_000_000;
const day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const add = (p, c, v) => p.evaluate(([c, v]) => window.__pal.store.upsert(c, v).id, [c, v]);
const appt = (o = {}) => ({ date: day(5), time: '15:00', forWhom: 'psicologia', status: 'scheduled', ...o });
const appts = (d) => [...d.scheduled.values()].filter((n) => n.id < DAILY);

/* 2. Permissão negada: explica, leva às configurações e liga sozinho quando a pessoa permite. */
cases.push(async () => {
  const { p, device } = await open({ answer: 'denied' });
  await go(p, '#/ajustes');
  await p.getByRole('button', { name: /Lembrete diário/ }).click();
  const sw = p.getByRole('switch', { name: /Lembrar uma vez por dia/ });
  await sw.click();
  await p.getByRole('alert').getByText(/não permite/).waitFor();
  assert.equal(await sw.isChecked(), false);
  assert.equal(device.scheduled.size, 0);
  await p.getByRole('button', { name: 'Permitir avisos' }).click();
  await until(() => device.settingsOpened === 1, 'abrir as configurações');
  device.permission = 'granted';
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await device.emit('App', 'appStateChange', { isActive: true });
  await device.emit('App', 'resume');
  await until(() => sw.isChecked(), 'ligar ao voltar com a permissão');
  await until(() => daily(device).length >= 13, 'agendar ao voltar com a permissão');
  assert.equal(await p.getByRole('alert').count(), 0);
  await sw.click();
  await until(() => daily(device).length === 0, 'desligar cancela');
  ok('permissão negada tem saída; desligar cancela tudo');
});

/* 3. Lembrete de consulta, no canal certo, sem duplicar ao recarregar; toque abre a consulta. */
cases.push(async () => {
  const { p, device } = await open();
  const id = await add(p, 'appointments', appt());
  await go(p, `#/guia/consulta/${id}`);
  await p.getByRole('group', { name: 'Lembrete' }).getByRole('button').nth(1).click();
  await until(() => appts(device).length === 1, 'agendar a consulta');
  const [n] = appts(device);
  assert.equal(n.channelId, 'consultas');
  assert.ok(device.channels.has('consultas'));
  assert.ok(!/psic/i.test(`${n.title} ${n.body}`), 'texto neutro por padrão');
  await p.evaluate(() => window.__pal.store.flush());
  device.reset();
  await p.reload();
  await p.waitForFunction(() => window.__pal?.store.getState().ready);
  await until(() => device.listeners.some((l) => l.event === 'localNotificationActionPerformed'), 'ouvir o toque');
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(appts(device).length, 1);
  await go(p, '#/');
  await device.emit('LocalNotifications', 'localNotificationActionPerformed', { notification: { extra: n.extra } });
  await p.waitForURL(new RegExp(`consulta/${id}`));
  await p.evaluate((x) => window.__pal.store.remove('appointments', x), id);
  await until(() => appts(device).length === 0, 'excluir a consulta cancela o aviso');
  assert.equal(device.exactAlarmScreens, 0);
  ok('lembrete de consulta');
});

/* 4. Carta com aviso: texto neutro, abre a carta; reabrir o app não pergunta nada. */
cases.push(async () => {
  const { p, device } = await open();
  await go(p, '#/guia/carta/nova');
  await p.getByPlaceholder('Para quando…').fill('Aniversário');
  await p.getByLabel('Texto da carta').fill('Oi, eu.');
  await p.locator('input[type=date]').fill(day(10));
  await p.getByRole('switch', { name: /Avisar no dia/ }).click();
  await until(() => [...device.scheduled.keys()].some((k) => k >= LETTER), 'agendar a carta');
  const n = [...device.scheduled.values()].find((x) => x.id >= LETTER);
  assert.ok(!/Anivers|carta|Oi, eu/i.test(`${n.title} ${n.body}`));
  assert.equal(new Date(n.schedule.at).getHours(), 9);
  assert.equal(daily(device).filter((x) => x.id < LETTER).length, 0);
  await go(p, '#/');
  await device.emit('LocalNotifications', 'localNotificationActionPerformed', { notification: { extra: n.extra } });
  await p.waitForURL(/guia\/carta\//);
  ok('carta avisa no dia');
});

/* 5. Restaurado de um backup em outro celular: agenda só depois da permissão, sem perguntar sozinho. */
cases.push(async () => {
  const { p, device } = await open();
  const id = await add(p, 'appointments', appt({ reminderMinutes: 60 }));
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(device.asked, 0, 'não pergunta por conta própria');
  assert.equal(device.scheduled.size, 0);
  await go(p, `#/guia/consulta/${id}`);
  await p.getByRole('button', { name: 'Permitir avisos' }).click();
  await until(() => appts(device).length === 1, 'agendar após permitir');
  ok('consulta restaurada pede permissão só quando a pessoa toca');
});

/* 6. "Apagar tudo" termina: recarrega, sem avisos e sem arquivos exportados. */
cases.push(async () => {
  const { p, device } = await open({ permission: 'granted' });
  await add(p, 'appointments', appt({ reminderMinutes: 60 }));
  await p.evaluate(() => window.__pal.store.setDevice({ dailyReminder: { enabled: true, time: '21:00' } }));
  await until(() => device.scheduled.size >= 14, 'agendar');
  await go(p, '#/ajustes/privacidade');
  await p.getByLabel('Digite APAGAR para confirmar').fill('APAGAR');
  await p.getByRole('button', { name: 'Apagar todos os dados' }).click();
  device.reset();
  const load = p.waitForEvent('load', { timeout: 15000 });
  await p.getByRole('alertdialog').getByRole('button', { name: 'Apagar tudo' }).click();
  await load;
  assert.equal(device.scheduled.size, 0);
  ok('apagar tudo termina no Android');
});

/* 7. Mapa abre para ler; "Editar" edita. Pessoas em experiência aparecem na página da pessoa. */
cases.push(async () => {
  const { p } = await open();
  const q = await p.evaluate(() => window.__pal.store.getState().data.questions[0].id);
  await add(p, 'answers', { questionId: q, text: 'Gosto de silêncio.', unfinished: false, layers: [] });
  await go(p, `#/mapa/pergunta/${q}`);
  await p.getByText('Gosto de silêncio.').waitFor();
  assert.equal(await p.getByLabel('Resposta', { exact: true }).count(), 0);
  await p.getByRole('button', { name: 'Editar' }).click();
  await p.getByLabel('Resposta', { exact: true }).fill('Gosto de silêncio e de mar.');
  await p.getByRole('button', { name: 'Concluir' }).click();
  await p.getByText('Gosto de silêncio e de mar.').waitFor();
  assert.equal(await p.getByLabel('Resposta', { exact: true }).count(), 0);

  const who = await add(p, 'people', { name: 'Rita' });
  await go(p, '#/diario/experiencia/nova');
  await p.getByPlaceholder('Um nome curto para lembrar').fill('Praia');
  await p.getByRole('group', { name: 'Pessoas' }).getByRole('button', { name: 'Rita' }).click();
  await p.getByRole('button', { name: 'Concluir' }).click();
  await go(p, `#/mapa/pessoa/${who}`);
  await p.getByText('Vivido junto').waitFor();
  await p.getByRole('button', { name: /Praia/ }).click();
  await p.getByRole('button', { name: 'Rita' }).click();
  await p.waitForURL(new RegExp(who));
  ok('mapa em leitura; pessoas ligadas às experiências');
});

/* 8. Releitura vira pauta (uma vez) e descoberta; a busca acha a pauta. */
cases.push(async () => {
  const { p } = await open();
  await go(p, '#/trajetoria/releitura?k=week');
  await p.getByLabel(/O que você quer lembrar/).fill('Dormi melhor longe do celular');
  await p.getByRole('button', { name: 'Levar para a consulta' }).click();
  await p.getByRole('button', { name: 'Está na pauta' }).waitFor();
  assert.equal(await p.evaluate(() => window.__pal.store.getState().data.agenda.length), 1);
  await p.getByRole('button', { name: 'Guardar como descoberta' }).click();
  await p.waitForURL(/descoberta\/nova/);
  await p.getByText('Dormi melhor longe do celular').waitFor();
  await go(p, '#/busca');
  await p.getByRole('searchbox').fill('longe celular');
  await p.getByText(/^Pauta · 1/).waitFor();
  ok('releitura vira pauta e descoberta');
});

/* 9. Com PIN, tocar numa notificação não mostra nada antes do desbloqueio. */
cases.push(async () => {
  const { p, device } = await open({ permission: 'granted' });
  const id = await add(p, 'appointments', appt({ professional: 'Dra. Helena', reminderMinutes: 60 }));
  await p.evaluate(async () => {
    const s = window.__pal.store;
    s.setDevice({ lock: { ...s.getState().device.lock, enabled: true, pinHash: 'x', salt: 'y' } });
    await s.flush();
  });
  device.reset();
  await p.reload();
  await until(() => device.listeners.some((l) => l.event === 'localNotificationActionPerformed'), 'ouvir o toque');
  for (const extra of [{ appointmentId: id }, { daily: true }]) {
    await device.emit('LocalNotifications', 'localNotificationActionPerformed', { notification: { extra } });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(await p.getByText('Dra. Helena').count(), 0);
    assert.equal(await p.locator('[role=dialog],[role=alertdialog]').count(), 0);
  }
  ok('notificação respeita o PIN');
});
/* 10. Voltar logo depois de escrever um rascunho novo sai da tela (e o texto fica salvo). */
cases.push(async () => {
  const { p } = await open();
  for (const [h, c] of [['guia/carta/nova', 'letters'], ['diario/experiencia/nova', 'experiences'], ['diario/acontecimento/novo', 'events'], ['mapa/descoberta/nova', 'discoveries']]) {
    await go(p, '#/guia');
    await go(p, `#/${h}`);
    await p.locator('input.input,textarea').first().fill('Rascunho');
    await p.getByRole('button', { name: 'Voltar', exact: true }).click();
    await until(() => p.evaluate((k) => window.__pal.store.getState().data[k].length === 1, c), `salvar ${c}`);
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(!p.url().includes(`/${h.split('/')[1]}/`), `voltou para ${p.url()}`);
  }
  ok('voltar depressa não devolve ao rascunho');
});

/* 11. Boas-vindas → "Já tenho um backup": num app vazio, tudo vem para cá sem perguntas extras. */
cases.push(async () => {
  const a = await open();
  await add(a.p, 'moodEntries', { at: `${day(-2)}T10:00:00`, valence: 1, note: 'veio do outro app' });
  await a.p.evaluate(() => window.__pal.store.setPreferences({ themeId: 'lavanda' }));
  await go(a.p, '#/ajustes/dados');
  await a.p.getByRole('switch', { name: /Proteger com senha/ }).click();
  await a.p.getByRole('button', { name: /Exportar/ }).first().click();
  await until(() => a.device.shares.length === 1, 'exportar');
  const [, text] = [...a.device.files].find(([k]) => k.includes('exports/'));

  const b = await open();
  await b.p.evaluate(() => window.__pal.store.setDevice({ onboardingDone: false }));
  await b.p.getByRole('button', { name: 'Já tenho um backup' }).click();
  const [chooser] = await Promise.all([b.p.waitForEvent('filechooser'), b.p.getByRole('button', { name: 'Escolher arquivo' }).click()]);
  await chooser.setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await b.p.getByRole('button', { name: 'Trazer meus dados' }).click();
  const done = b.p.getByText(/Seus dados chegaram: 1 registro de humor/);
  await done.waitFor();
  await until(async () => {
    const r = await done.boundingBox();
    return r && r.y > 0 && r.y + r.height < 851;
  }, 'a confirmação ficar à vista');
  const d = await b.p.evaluate(() => window.__pal.store.getState().data);
  assert.equal(d.moodEntries[0].note, 'veio do outro app');
  assert.equal(d.preferences.themeId, 'lavanda');
  ok('trazer o backup desde as boas-vindas');
});

// Cada caso tem o próprio aparelho; três por vez.
const run = async () => {
  for (let c; (c = cases.shift()); ) await c();
};
await Promise.all([run(), run(), run()]);
await browser.close();
assert.deepEqual(errors, []);
console.log('v120 ok');
