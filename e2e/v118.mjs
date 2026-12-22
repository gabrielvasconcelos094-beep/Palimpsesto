// 1.18 pela interface: exportar em Markdown (privacidade por padrão), reconhecer o .md e outros
// arquivos escolhidos por engano, prévia da mesclagem ("nada a importar"), aviso do que se perde
// ao substituir e "Desfazer esta importação".
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_PATH ?? 'playwright');
const BASE = process.env.BASE ?? 'http://localhost:5179/';

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 393, height: 851 }, locale: 'pt-BR', acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const step = (s) => console.log('•', s);
const data = () => page.evaluate(() => window.__pal.store.getState().data);
const go = async (r) => {
  await page.goto(BASE + '#' + r);
  await page.waitForFunction(() => window.__pal?.store.getState().ready);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
};
const pickFile = async (path) => {
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Escolher (outro )?arquivo/ }).click()]);
  await ch.setFiles(path);
};
const day = (n) => page.evaluate((n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}, n);

await go('/');
const d1 = await day(-1);
await page.evaluate(async (d1) => {
  const st = window.__pal.store;
  st.setDevice({ onboardingDone: true });
  const p = st.upsert('people', { name: 'Pessoa Reservada', history: [{ date: d1, ring: 'inner', support: 3, strain: 0 }] });
  st.upsert('moodEntries', { at: `${d1}T09:30:00`, timePrecision: 'exact', valence: 1, energy: 4, personIds: [p.id], note: 'Manhã boa.\n# isto não é título' });
  st.upsert('moodEntries', { at: `${d1}T21:00:00`, timePrecision: 'exact', valence: -1, note: 'Noite pesada.' });
  st.upsert('hardThoughts', { at: `${d1}T22:00:00`, timePrecision: 'exact', kinds: ['morte'], note: 'NOTA-PRIVADA-DO-PENSAMENTO' });
  await st.flush();
}, d1);

step('Markdown: exporta o diário legível, sem pensamentos nem nomes por padrão');
await go('/ajustes/dados');
const [mdDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar texto (.md)' }).click()]);
assert.match(mdDl.suggestedFilename(), /^palimpsesto-registros-\d{4}-\d{2}-\d{2}-a-\d{4}-\d{2}-\d{2}\.md$/);
const mdPath = '/tmp/palimpsesto-v118.md';
await mdDl.saveAs(mdPath);
const md = fs.readFileSync(mdPath, 'utf8');
assert.ok(md.startsWith('<!-- palimpsesto-markdown v1 -->'));
assert.ok(md.includes('**09:30** · Agradável'), 'registro com horário e nome da escala');
assert.ok(md.includes('> \\# isto não é título'), 'nota escapada');
assert.ok(md.includes('Noite pesada.'));
assert.ok(!md.includes('NOTA-PRIVADA-DO-PENSAMENTO'), 'pensamentos ficam de fora por padrão');
assert.ok(!md.includes('Pessoa Reservada'), 'nomes ficam de fora por padrão');

step('Markdown: marcando, pensamentos e pessoas entram');
await page.getByRole('checkbox', { name: 'Pensamentos de morte e autolesão', exact: true }).check();
await page.getByRole('checkbox', { name: /Pessoas do Círculo/ }).check();
const [mdDl2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar texto (.md)' }).click()]);
await mdDl2.saveAs('/tmp/palimpsesto-v118b.md');
const md2 = fs.readFileSync('/tmp/palimpsesto-v118b.md', 'utf8');
assert.ok(md2.includes('NOTA-PRIVADA-DO-PENSAMENTO') && md2.includes('Com: Pessoa Reservada'));

step('importar o .md por engano: explica que é texto para ler e não restaura');
await pickFile(mdPath);
await page.getByRole('alert').filter({ hasText: /Markdown/ }).waitFor();
assert.match(await page.getByRole('alert').filter({ hasText: /Markdown/ }).innerText(), /não para restaurar/);

step('backup .json sem senha');
await page.getByRole('switch', { name: /Proteger com senha/ }).click();
const [bkDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Exportar backup/ }).click()]);
const bkPath = '/tmp/palimpsesto-v118.json';
await bkDl.saveAs(bkPath);
assert.match(JSON.parse(fs.readFileSync(bkPath, 'utf8')).about, /Importar backup/);

step('mesclar o mesmo backup: "nada a importar" e botão desligado');
await pickFile(bkPath);
await page.getByText(/Arquivo válido e íntegro/).waitFor();
await page.getByText(/Nada a importar/).waitFor();
assert.ok(await page.getByRole('button', { name: 'Mesclar dados' }).isDisabled());

step('depois do backup, um registro novo aqui: substituir avisa que ele será removido');
await page.getByRole('button', { name: 'Cancelar' }).click();
await page.evaluate(async () => {
  window.__pal.store.upsert('moodEntries', { at: '2026-01-05T10:00:00', timePrecision: 'exact', valence: 2, note: 'feito depois do backup' });
  await window.__pal.store.flush();
});
await pickFile(bkPath);
await page.getByText(/Arquivo válido e íntegro/).waitFor();
await page.getByRole('radio', { name: 'Substituir' }).or(page.getByRole('button', { name: 'Substituir', exact: true })).first().click();
const lossBox = page.getByRole('alert').filter({ hasText: 'O que se perde ao substituir' });
await lossBox.waitFor();
assert.match(await lossBox.innerText(), /1 registro deste aparelho não está no arquivo e será removido: registros de humor \(1\)/);
await page.getByRole('button', { name: 'Cancelar' }).click();

step('mesclar traz de volta o que foi apagado; "Desfazer esta importação" volta ao estado anterior');
const removed = (await data()).moodEntries.find((m) => m.note === 'Noite pesada.');
await page.evaluate(async (id) => {
  window.__pal.store.remove('moodEntries', id);
  await window.__pal.store.flush();
}, removed.id);
const beforeImport = (await data()).moodEntries.length;
await pickFile(bkPath);
await page.getByText(/Arquivo válido e íntegro/).waitFor();
await page.getByText(/Prévia: 1 registro novo, 0 atualizados/).waitFor();
await page.getByText('+1 novo').waitFor();
await page.getByRole('button', { name: 'Mesclar dados' }).click();
await page.getByText(/Mesclagem concluída: 1 registro novo, 0 atualizados/).waitFor();
assert.equal((await data()).moodEntries.length, beforeImport + 1);
const snooze = () => page.evaluate(() => window.__pal.store.getState().device.backupSnoozedUntil);
assert.match(await snooze(), /^\d{4}-\d{2}-\d{2}$/); // acabou de vir de um arquivo: sem aviso de backup
await page.getByRole('button', { name: 'Desfazer esta importação' }).click();
await page.getByRole('alertdialog').getByRole('button', { name: 'Desfazer' }).click();
await page.getByText(/Importação desfeita/).waitFor();
assert.equal((await data()).moodEntries.length, beforeImport);
assert.equal(await snooze(), null);

step('arquivo com registro inválido: erro em linguagem comum');
const bad = JSON.parse(fs.readFileSync(bkPath, 'utf8'));
bad.data.moodEntries[0].valence = 9;
delete bad.checksum;
fs.writeFileSync('/tmp/palimpsesto-v118-ruim.json', JSON.stringify(bad));
await pickFile('/tmp/palimpsesto-v118-ruim.json');
await page.getByText(/Registros de humor, nº 1 \(.+\): humor — valor acima do permitido/).waitFor();

assert.deepEqual(errors, []);
await browser.close();
console.log('ok v118');
