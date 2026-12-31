import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileDown, FileText, History, Undo2, Upload } from 'lucide-react';
import { useRoute } from '../../app/router';
import { store, useStoreState } from '../../app/store';
import { resolveTokens, useSystemDark } from '../../app/theme';
import { toast } from '../../app/toast';
import { exportBackupText, inspectBackup, type BackupInspection } from '../../data/backup';
import { eventsCsv, experiencesCsv, moodCsv, sleepCsv } from '../../data/csv';
import { buildMarkdown, MD_DATED_SECTIONS, MD_DEFAULT_SECTIONS, MD_PRIVATE_SECTIONS, MD_SECTIONS, type MdSection } from '../../data/markdown';
import { isFresh, mergeData, replaceLoss, type DuplicateStrategy } from '../../data/merge';
import { COLLECTION_LABELS } from '../../data/validate';
import { periodPreset } from '../../domain/analytics';
import { afterImport } from '../../domain/nudges';
import { COLLECTIONS, SCHEMA_VERSION, type DeviceSettings } from '../../domain/schema';
import { dayKey } from '../../domain/util';
import { useSharedFilters } from '../../app/filters';
import { activeCount, contextFor, describeFilters, matchMood } from '../../domain/filters';
import { valenceLabel } from '../../domain/scales';
import { clearExportCache, deliverFile, MAX_IMPORT_BYTES, pickTextFile } from '../../platform/native';
import { DEFAULT_SECTIONS, REPORT_SECTIONS, type ReportSection } from '../../report/sections';
import { Field, fmtDate, Page, Section, Segmented, Toggle, useConfirm } from '../../ui/components';

const stamp = () => dayKey(new Date());

export function DataPage() {
  const st = useStoreState();
  const route = useRoute();
  const reportRef = useRef<HTMLDivElement>(null);
  const importRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (route.query.get('secao') === 'relatorio') setTimeout(() => reportRef.current?.scrollIntoView({ behavior: 'smooth' }), 250);
    if (route.query.get('secao') === 'importar') setTimeout(() => importRef.current?.scrollIntoView(), 50);
  }, [route.query]);
  useEffect(() => () => void clearExportCache(), []);

  return (
    <Page back="/ajustes" noNav title="Seus dados" ghost="arquivo" subtitle="Tudo fica neste aparelho. Aqui você leva seus dados para onde quiser.">
      <ExportBackup lastBackupAt={st.device.lastBackupAt} />
      <div ref={importRef}>
        <ImportBackup />
      </div>
      <MarkdownExport />
      <CsvExport />
      <div ref={reportRef}>
        <PdfReport />
      </div>
      <SafetyCopies />
    </Page>
  );
}

/* ------------------------------------------------------------------ */
function ExportBackup({ lastBackupAt }: { lastBackupAt: string | null }) {
  const [protect, setProtect] = useState(true);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = !protect || (pw.length >= 8 && pw === pw2);
  const run = async () => {
    setBusy(true);
    try {
      await store.flush();
      const text = await exportBackupText(store.getState().data, protect ? pw : undefined);
      const how = await deliverFile(`palimpsesto-backup-${stamp()}${protect ? '-protegido' : ''}.json`, text, 'application/json');
      if (how === 'cancelled') {
        // Só conta como backup o arquivo que saiu do app.
        toast('Nada foi salvo: escolha um destino para o arquivo.', 5000);
        return;
      }
      store.setDevice({ lastBackupAt: new Date().toISOString() });
      toast('Backup gerado.');
      setPw('');
      setPw2('');
    } catch (e: any) {
      toast(`Não foi possível exportar: ${e?.message ?? e}`, 5000);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Backup completo" kicker="Exportar">
      <div className="card stack lg">
        <p className="small muted" style={{ margin: 0 }}>
          Um único arquivo JSON com tudo: mapa, respostas e suas camadas, diário, emoções personalizadas, nomes da escala, repertório, descobertas, situações, cartas, temas e
          preferências. Serve para guardar uma cópia ou mudar de aparelho.
          {lastBackupAt && <> Último backup: {fmtDate(lastBackupAt, { withYear: true })}.</>}
        </p>
        <div className="list">
          <Toggle
            label="Proteger com senha"
            help="Recomendado: o arquivo sai do aparelho (Drive, e-mail…). Sem a senha, não há como recuperá-lo."
            checked={protect}
            onChange={setProtect}
          />
        </div>
        {protect && (
          <div className="grid-2">
            <Field label="Senha" help="Mínimo de 8 caracteres">
              <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
            </Field>
            <Field label="Repita a senha" help={pw2 && pw !== pw2 ? 'As senhas não coincidem' : undefined}>
              <input className="input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
            </Field>
          </div>
        )}
        <button className="btn primary" disabled={!ok || busy} onClick={run}>
          <Download size={16} /> {busy ? 'Preparando…' : 'Exportar backup'}
        </button>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
type ImportState =
  | { step: 'idle' }
  | { step: 'password'; name: string; text: string; error?: string }
  | { step: 'checking' }
  | { step: 'error'; name: string; error: string; details?: string[] }
  | { step: 'ready'; name: string; res: Extract<BackupInspection, { kind: 'ok' }> }
  | { step: 'done'; message: string; undoKey?: string; notes?: string[] };

const pl = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

function ImportBackup() {
  const [s, setS] = useState<ImportState>({ step: 'idle' });
  const [pw, setPw] = useState('');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  // Aparelho sem nada escrito: não há o que mesclar nem o que perder, basta trazer tudo.
  const [fresh, setFresh] = useState(false);
  const [dup, setDup] = useState<DuplicateStrategy>('newest');
  const [prefs, setPrefs] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const { ask, node } = useConfirm();
  // Ao terminar, o cartão encolhe: sem isto a confirmação ficaria acima da tela.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (s.step === 'done') box.current?.scrollIntoView({ block: 'center' });
  }, [s]);

  const inspect = async (name: string, text: string, password?: string) => {
    setS({ step: 'checking' });
    const res = await inspectBackup(text, password);
    if (res.kind === 'needs-password') return setS({ step: 'password', name, text });
    if (res.kind === 'error') {
      if (password) return setS({ step: 'password', name, text, error: res.error });
      return setS({ step: 'error', name, error: res.error, details: res.details });
    }
    setPw('');
    const fresh = isFresh(store.getState().data);
    setFresh(fresh);
    setMode(fresh ? 'replace' : 'merge');
    setConfirmText('');
    setS({ step: 'ready', name, res });
  };

  const pick = async () => {
    // Arquivos vindos do Drive ou do e-mail às vezes chegam sem o tipo "json": o filtro é largo
    // e a verificação reconhece o que não for backup (inclusive as outras exportações do app).
    const f = await pickTextFile('.json,application/json,text/plain,application/octet-stream');
    if (!f) return;
    setPw('');
    if (f.size > MAX_IMPORT_BYTES) return setS({ step: 'error', name: f.name, error: `O arquivo tem ${mb(f.size)}, acima do limite de ${mb(MAX_IMPORT_BYTES)}. Um backup do Palimpsesto costuma ter bem menos; confira se é o arquivo certo.` });
    if (!f.text.trim()) return setS({ step: 'error', name: f.name, error: 'O arquivo está vazio. Talvez o download ou a cópia não tenha terminado.' });
    await inspect(f.name, f.text);
  };

  const cancel = () => {
    setPw('');
    setS({ step: 'idle' });
  };

  const preview = useMemo(() => {
    if (s.step !== 'ready' || mode !== 'merge') return null;
    return mergeData(store.getState().data, s.res.data, dup, { importPreferences: prefs }).report;
  }, [s, mode, dup, prefs]);
  const loss = useMemo(() => (s.step === 'ready' && mode === 'replace' ? replaceLoss(store.getState().data, s.res.data) : null), [s, mode]);
  const nothingToMerge = !!preview && preview.totalAdded + preview.totalUpdated + preview.themes === 0 && !prefs;

  const apply = async () => {
    if (s.step !== 'ready') return;
    try {
      if (mode === 'replace') {
        const ok = fresh || await ask({
          title: 'Substituir todos os dados?',
          body:
            (loss && loss.totalMissing + loss.totalNewerHere > 0
              ? `${pl(loss.totalMissing + loss.totalNewerHere, 'registro deste aparelho será perdido', 'registros deste aparelho serão perdidos')}. `
              : '') +
            (loss?.themesMissing ? `${pl(loss.themesMissing, 'tema personalizado será removido', 'temas personalizados serão removidos')}. ` : '') + 'Uma cópia de segurança dos dados atuais será criada antes, e você pode desfazer logo em seguida.',
          confirm: 'Substituir',
          danger: true,
        });
        if (!ok) return;
        const undoKey = await store.replaceAll(s.res.data, `Antes de substituir pelos dados de ${s.name}`);
        noteImport('replace', s.res.meta.exportedAt);
        setS(
          fresh
            ? {
                step: 'done',
                message: `Seus dados chegaram: ${pl(s.res.counts.moodEntries, 'registro de humor', 'registros de humor')} e todo o resto do arquivo.`,
                notes: ['PIN, lembrete diário e widgets são de cada aparelho: não vêm no backup e precisam ser ligados de novo aqui.'],
              }
            : { step: 'done', message: 'Dados substituídos pelo conteúdo do arquivo.', undoKey },
        );
      } else {
        const { data, report } = mergeData(store.getState().data, s.res.data, dup, { importPreferences: prefs });
        const undoKey = await store.replaceAll(data, `Antes de mesclar ${s.name}`);
        noteImport('merge', s.res.meta.exportedAt);
        const parts = [pl(report.totalAdded, 'registro novo', 'registros novos'), pl(report.totalUpdated, 'atualizado', 'atualizados')];
        if (report.themes) parts.push(pl(report.themes, 'tema personalizado', 'temas personalizados'));
        if (report.totalKept) parts.push(`${pl(report.totalKept, 'mantido', 'mantidos')} como estava${report.totalKept === 1 ? '' : 'm'} neste aparelho`);
        setS({ step: 'done', message: `Mesclagem concluída: ${parts.join(', ')}.`, undoKey, notes: report.notes });
      }
    } catch (e: any) {
      setS({ step: 'error', name: s.name, error: `A importação foi interrompida e seus dados não foram alterados. (${e?.message ?? e})` });
    }
  };

  // O aviso de backup leva em conta o arquivo importado; desfazer devolve o que valia antes.
  const beforeImport = useRef<Partial<DeviceSettings> | null>(null);
  const noteImport = (m: 'replace' | 'merge', exportedAt: string) => {
    const { lastBackupAt, backupSnoozedUntil } = store.getState().device;
    beforeImport.current = { lastBackupAt, backupSnoozedUntil };
    store.setDevice(afterImport(m, exportedAt));
  };

  const undo = async (key: string) => {
    if (!(await ask({ title: 'Desfazer a importação?', body: 'Os dados voltam a ser exatamente como estavam antes de importar. O estado atual também fica guardado como cópia de segurança.', confirm: 'Desfazer' }))) return;
    try {
      await store.restoreSafetyCopy(key);
      if (beforeImport.current) store.setDevice(beforeImport.current);
      setS({ step: 'done', message: 'Importação desfeita: os dados voltaram a ser como antes.' });
    } catch (e: any) {
      toast(`Não foi possível desfazer: ${e?.message ?? e}. A cópia continua em “Cópias de segurança”.`, 6000);
    }
  };

  return (
    <Section title="Importar backup" kicker="Restaurar ou mesclar">
      <div className="card stack lg" ref={box}>
        {s.step === 'idle' || s.step === 'done' ? (
          <>
            {s.step === 'done' && (
              <div className="notice calm stack" style={{ gap: 8 }} role="status">
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  <CheckCircle2 size={18} style={{ flex: 'none' }} />
                  <span>
                    {s.message}
                    {s.undoKey && ' Uma cópia do estado anterior foi guardada.'}
                  </span>
                </div>
                {s.notes?.map((n) => (
                  <span key={n} className="xs">
                    {n}
                  </span>
                ))}
                {s.undoKey && (
                  <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => undo(s.undoKey!)}>
                    <Undo2 size={15} /> Desfazer esta importação
                  </button>
                )}
              </div>
            )}
            <p className="small muted" style={{ margin: 0 }}>
              Escolha o backup completo (.json) exportado pelo Palimpsesto. Ele é verificado antes de qualquer alteração — nada muda até você confirmar, e dá para desfazer depois.
            </p>
            <button className="btn secondary" onClick={pick}>
              <Upload size={16} /> Escolher arquivo
            </button>
          </>
        ) : s.step === 'checking' ? (
          <p className="small muted">Verificando o arquivo…</p>
        ) : s.step === 'password' ? (
          <>
            <p className="small" style={{ margin: 0 }}>
              <strong>{s.name}</strong> está protegido por senha.
            </p>
            {s.error && <div className="notice danger">{s.error}</div>}
            <Field label="Senha do backup">
              <input className="input" type="password" value={pw} autoFocus onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && pw && inspect(s.name, s.text, pw)} />
            </Field>
            <div className="row">
              <button className="btn ghost" onClick={cancel}>
                Cancelar
              </button>
              <button className="btn primary grow" disabled={!pw} onClick={() => inspect(s.name, s.text, pw)}>
                Abrir
              </button>
            </div>
          </>
        ) : s.step === 'error' ? (
          <>
            <div className="notice danger row" style={{ alignItems: 'flex-start' }} role="alert">
              <AlertTriangle size={18} style={{ flex: 'none' }} />
              <div>
                <strong>{s.name}</strong>: {s.error}
                {s.details && (
                  <ul className="xs" style={{ margin: '6px 0 0', paddingLeft: 16 }}>
                    {s.details.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              Seus dados atuais não foram alterados.
            </p>
            <button className="btn secondary" onClick={pick}>
              Escolher outro arquivo
            </button>
          </>
        ) : (
          <>
            <div className="notice calm row" style={{ alignItems: 'flex-start' }}>
              <CheckCircle2 size={18} style={{ flex: 'none' }} />
              <div>
                Arquivo válido e íntegro{s.res.meta.encrypted ? ' (protegido por senha)' : ''}.<br />
                <span className="xs">
                  Exportado em {s.res.meta.exportedAt ? fmtDate(s.res.meta.exportedAt, { withYear: true }) : '?'} · app {s.res.meta.appVersion} · formato {s.res.meta.formatVersion} · esquema{' '}
                  {s.res.meta.schemaVersion}
                  {s.res.migratedFrom < SCHEMA_VERSION ? ` (convertido do esquema ${s.res.migratedFrom} para o ${SCHEMA_VERSION})` : ''}
                </span>
              </div>
            </div>
            {s.res.range.from && (
              <p className="small" style={{ margin: 0 }}>
                Registros de {fmtDate(s.res.range.from, { withYear: true })} a {fmtDate(s.res.range.to!, { withYear: true })}.
              </p>
            )}
            <div className="list" aria-label="Conteúdo do arquivo">
              {COLLECTIONS.filter((c) => s.res.counts[c]).map((c) => {
                const p = preview?.perCollection[c];
                const change = p ? [p.added && `+${p.added} ${p.added === 1 ? 'novo' : 'novos'}`, p.updated && `${p.updated} ${p.updated === 1 ? 'atualizado' : 'atualizados'}`].filter(Boolean).join(' · ') : '';
                return (
                  <div key={c} className="list-row" style={{ minHeight: 40, padding: '8px 14px' }}>
                    <span className="grow small">{COLLECTION_LABELS[c]}</span>
                    <span className="small" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {s.res.counts[c]}
                    </span>
                    {p && (
                      <span className="xs faint" style={{ minWidth: 104, textAlign: 'right' }}>
                        {change || 'já está aqui'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            {s.res.integrity.notes.map((n) => (
              <p key={n} className="xs muted" style={{ margin: 0 }}>
                {n}
              </p>
            ))}
            {!fresh && (
            <Field label="Como importar">
              <Segmented
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'merge', label: 'Mesclar' },
                  { value: 'replace', label: 'Substituir' },
                ]}
              />
            </Field>
            )}
            {fresh ? (
              <p className="small muted" style={{ margin: 0 }}>
                Este aplicativo ainda está vazio. Tudo o que está no arquivo vem para cá, inclusive o tema e os nomes da escala.
              </p>
            ) : mode === 'merge' ? (
              <>
                <p className="small muted" style={{ margin: 0 }}>
                  Registros novos são acrescentados e nada deste aparelho é apagado. Quando o mesmo registro existe nos dois lados (mesmo identificador) e eles diferem:
                </p>
                <div className="stack" style={{ gap: 6 }} role="radiogroup" aria-label="Quando o mesmo registro difere">
                  {(
                    [
                      ['newest', 'Manter a versão editada mais recentemente (recomendado)'],
                      ['keepCurrent', 'Manter sempre a versão deste aparelho'],
                      ['preferImported', 'Usar sempre a versão do arquivo'],
                    ] as Array<[DuplicateStrategy, string]>
                  ).map(([v, l]) => (
                    <label key={v} className="row small" style={{ gap: 10 }}>
                      <input type="radio" name="dup" checked={dup === v} onChange={() => setDup(v)} /> {l}
                    </label>
                  ))}
                </div>
                {preview &&
                  (nothingToMerge ? (
                    <div className="notice calm small" role="status">
                      Nada a importar: tudo o que está no arquivo já está neste aparelho{preview.totalKept ? ` (${pl(preview.totalKept, 'registro difere', 'registros diferem')}, mas a regra escolhida mantém a versão daqui)` : ''}.
                    </div>
                  ) : (
                    <p className="xs muted" style={{ margin: 0 }} role="status">
                      Prévia: {pl(preview.totalAdded, 'registro novo', 'registros novos')}, {pl(preview.totalUpdated, 'atualizado', 'atualizados')}
                      {preview.totalKept ? `, ${pl(preview.totalKept, 'diferente mantido', 'diferentes mantidos')} como está neste aparelho` : ''}
                      {preview.totalIdentical ? `, ${pl(preview.totalIdentical, 'igual', 'iguais')}` : ''}
                      {preview.themes ? `; ${pl(preview.themes, 'tema personalizado', 'temas personalizados')} novo${preview.themes === 1 ? '' : 's'} ou atualizado${preview.themes === 1 ? '' : 's'}` : ''}.
                    </p>
                  ))}
                {preview?.notes.map((n) => (
                  <p key={n} className="xs muted" style={{ margin: 0 }}>
                    {n}
                  </p>
                ))}
                <div className="list">
                  <Toggle label="Usar também as preferências do arquivo" help="Tema ativo, nomes da escala e indicadores. Temas personalizados são sempre mesclados." checked={prefs} onChange={setPrefs} />
                </div>
              </>
            ) : (
              <>
                {loss && loss.totalMissing + loss.totalNewerHere + loss.themesMissing > 0 ? (
                  <div className="notice danger small stack" style={{ gap: 6 }} role="alert">
                    <strong>O que se perde ao substituir:</strong>
                    {loss.totalMissing > 0 && (
                      <span>
                        {pl(loss.totalMissing, 'registro deste aparelho não está no arquivo e será removido', 'registros deste aparelho não estão no arquivo e serão removidos')}:{' '}
                        {(Object.entries(loss.missing) as Array<[keyof typeof COLLECTION_LABELS, number]>).map(([c, n]) => `${COLLECTION_LABELS[c].toLowerCase()} (${n})`).join(', ')}.
                      </span>
                    )}
                    {loss.totalNewerHere > 0 && (
                      <span>
                        {pl(loss.totalNewerHere, 'registro foi alterado', 'registros foram alterados')} neste aparelho depois deste backup; {loss.totalNewerHere === 1 ? 'a alteração volta' : 'as alterações voltam'} à versão do arquivo.
                      </span>
                    )}
                    {loss.themesMissing > 0 && <span>{pl(loss.themesMissing, 'tema personalizado deste aparelho não está no arquivo e será removido', 'temas personalizados deste aparelho não estão no arquivo e serão removidos')}.</span>}
                    <span>Para não perder nada, use “Mesclar”.</span>
                  </div>
                ) : (
                  <div className="notice calm small" role="status">
                    Nenhum registro deste aparelho se perde: tudo o que está aqui também está no arquivo, na mesma versão ou mais nova.
                  </div>
                )}
                <p className="small muted" style={{ margin: 0 }}>
                  Substituir coloca no lugar exatamente o conteúdo do arquivo (inclusive tema e nomes da escala). Antes, uma cópia de segurança é criada, e dá para desfazer logo depois ou em “Cópias de segurança”. As
                  configurações de bloqueio deste aparelho são mantidas.
                </p>
                <Field label="Para confirmar, digite SUBSTITUIR">
                  <input className="input" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoCapitalize="characters" />
                </Field>
              </>
            )}
            <div className="row">
              <button className="btn ghost" onClick={cancel}>
                Cancelar
              </button>
              <button
                className={`btn ${mode === 'replace' && !fresh ? 'danger' : 'primary'} grow`}
                disabled={fresh ? false : mode === 'replace' ? confirmText.trim().toUpperCase() !== 'SUBSTITUIR' : nothingToMerge}
                onClick={apply}
              >
                {fresh ? 'Trazer meus dados' : mode === 'replace' ? 'Substituir dados' : 'Mesclar dados'}
              </button>
            </div>
          </>
        )}
      </div>
      {node}
    </Section>
  );
}

/* ------------------------------------------------------------------ */
function MarkdownExport() {
  const [from, setFrom] = useState(dayKey(periodPreset('90d').from));
  const [to, setTo] = useState(dayKey(new Date()));
  const [sections, setSections] = useState<MdSection[]>(MD_DEFAULT_SECTIONS);
  const [busy, setBusy] = useState(false);
  const preset = (k: '30d' | '90d' | '365d' | 'all') => {
    const data = store.getState().data;
    const first = [...data.moodEntries.map((m) => m.at), ...data.experiences.map((x) => x.at), ...data.events.map((e) => e.date)].sort()[0];
    setFrom(k === 'all' ? (first ?? dayKey(new Date())).slice(0, 10) : dayKey(periodPreset(k).from));
    setTo(dayKey(new Date()));
  };
  const toggle = (k: MdSection, on: boolean) => setSections(on ? (Object.keys(MD_SECTIONS) as MdSection[]).filter((x) => x === k || sections.includes(x)) : sections.filter((x) => x !== k));
  const run = async () => {
    setBusy(true);
    try {
      await store.flush();
      const md = buildMarkdown(store.getState().data, { from, to, sections });
      await deliverFile(`palimpsesto-registros-${from}-a-${to}.md`, md, 'text/markdown');
    } catch (e: any) {
      toast(`Não foi possível exportar: ${e?.message ?? e}`, 5000);
    } finally {
      setBusy(false);
    }
  };
  const row = (k: MdSection) => (
    <label key={k} className="row small" style={{ gap: 10 }}>
      <input type="checkbox" checked={sections.includes(k)} onChange={(e) => toggle(k, e.target.checked)} />
      {MD_SECTIONS[k]}
      {MD_DATED_SECTIONS.includes(k) ? '' : <span className="xs faint">(tudo)</span>}
    </label>
  );
  return (
    <Section title="Texto (Markdown)" kicker="Exportar para ler">
      <div className="card stack lg">
        <p className="small muted" style={{ margin: 0 }}>
          Seus registros como texto organizado por data, para ler, imprimir ou levar a um aplicativo de notas (Obsidian, Notion, Google Docs…). Não serve para restaurar: para isso, use o backup completo.
        </p>
        <div className="chips">
          <button className="chip" onClick={() => preset('30d')}>
            30 dias
          </button>
          <button className="chip" onClick={() => preset('90d')}>
            3 meses
          </button>
          <button className="chip" onClick={() => preset('365d')}>
            12 meses
          </button>
          <button className="chip" onClick={() => preset('all')}>
            Desde o início
          </button>
        </div>
        <div className="grid-2">
          <Field label="De">
            <input type="date" className="input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          </Field>
          <Field label="Até">
            <input type="date" className="input" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
          </Field>
        </div>
        <Field label="Incluir" help="Os itens marcados “(tudo)” não dependem do período.">
          <div className="stack" style={{ gap: 8 }}>
            {(Object.keys(MD_SECTIONS) as MdSection[]).filter((k) => !MD_PRIVATE_SECTIONS.includes(k)).map(row)}
          </div>
        </Field>
        <Field label="Só se você quiser" help="Ficam de fora por padrão, por privacidade. Cartas lacradas saem sem o texto.">
          <div className="stack" style={{ gap: 8 }}>
            {MD_PRIVATE_SECTIONS.map(row)}
          </div>
        </Field>
        <p className="xs muted" style={{ margin: 0 }}>
          O arquivo é gerado aqui e não é protegido por senha: qualquer pessoa com ele consegue ler. Você decide onde guardar e com quem compartilhar.
        </p>
        <button className="btn primary" disabled={!sections.length || busy} onClick={run}>
          <FileDown size={16} /> {busy ? 'Preparando…' : 'Exportar texto (.md)'}
        </button>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
function CsvExport() {
  const [range, setRange] = useState<'all' | '365d' | '90d'>('all');
  const from = range === 'all' ? undefined : dayKey(periodPreset(range).from);
  const run = async (kind: 'mood' | 'exp' | 'event' | 'sleep') => {
    const data = store.getState().data;
    const csv = kind === 'mood' ? moodCsv(data, from) : kind === 'exp' ? experiencesCsv(data, from) : kind === 'sleep' ? sleepCsv(data, from) : eventsCsv(data);
    await deliverFile(`palimpsesto-${{ mood: 'humor', exp: 'experiencias', event: 'acontecimentos', sleep: 'sono' }[kind]}-${stamp()}.csv`, csv, 'text/csv');
  };
  return (
    <Section title="Planilhas (CSV)" kicker="Exportar registros">
      <div className="card stack lg">
        <p className="small muted" style={{ margin: 0 }}>
          Para abrir em planilhas. Separador “;” e acentuação preservada. Os rótulos usam seus nomes atuais; os valores numéricos são fixos.
        </p>
        <Segmented
          value={range}
          onChange={setRange}
          options={[
            { value: '90d', label: '90 dias' },
            { value: '365d', label: '12 meses' },
            { value: 'all', label: 'Tudo' },
          ]}
        />
        <div className="grid-2">
          <button className="btn secondary" onClick={() => run('mood')}>
            Diário de humor
          </button>
          <button className="btn secondary" onClick={() => run('exp')}>
            Experiências
          </button>
          <button className="btn secondary" onClick={() => run('event')}>
            Acontecimentos
          </button>
          <button className="btn secondary" onClick={() => run('sleep')}>
            Sono
          </button>
        </div>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
function PdfReport() {
  const st = useStoreState();
  const systemDark = useSystemDark();
  const [from, setFrom] = useState(dayKey(periodPreset('30d').from));
  const [to, setTo] = useState(dayKey(new Date()));
  const [sections, setSections] = useState<ReportSection[]>(DEFAULT_SECTIONS);
  const [filters] = useSharedFilters();
  const [useFilters, setUseFilters] = useState(false);
  const hasFilters = activeCount(filters, false) > 0;
  const [busy, setBusy] = useState(false);
  const preset = (k: '30d' | '90d' | '365d') => {
    setFrom(dayKey(periodPreset(k).from));
    setTo(dayKey(new Date()));
  };
  const run = async () => {
    setBusy(true);
    try {
      const period = { from: new Date(from + 'T00:00:00'), to: new Date(to + 'T23:59:59.999') };
      const { buildReport } = await import('../../report/pdf');
      const ctx = contextFor(st.data);
      const f = { ...filters, type: 'mood' as const, period: 'all' as const };
      const bytes = buildReport(st.data, period, sections, resolveTokens({ ...st.data.preferences, appearance: 'light' }, systemDark), {
        entryFilter: useFilters && hasFilters ? (m) => matchMood(m, f, ctx) : undefined,
        filterLabel: useFilters && hasFilters ? describeFilters({ ...filters, type: 'all' }, st.data, (v) => valenceLabel(v, st.data.preferences.valenceLabels), false).join(', ') : undefined,
      });
      await deliverFile(`palimpsesto-relatorio-${from}-a-${to}.pdf`, bytes, 'application/pdf');
    } catch (e: any) {
      toast(`Não foi possível gerar o relatório: ${e?.message ?? e}`, 5000);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Relatório em PDF" kicker="Exportar">
      <div className="card stack lg">
        <div className="chips">
          <button className="chip" onClick={() => preset('30d')}>
            30 dias
          </button>
          <button className="chip" onClick={() => preset('90d')}>
            3 meses
          </button>
          <button className="chip" onClick={() => preset('365d')}>
            12 meses
          </button>
        </div>
        <div className="grid-2">
          <Field label="De">
            <input type="date" className="input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          </Field>
          <Field label="Até">
            <input type="date" className="input" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
          </Field>
        </div>
        <Field label="Incluir">
          <div className="stack" style={{ gap: 8 }}>
            {(Object.keys(REPORT_SECTIONS) as ReportSection[]).map((k) => (
              <label key={k} className="row small" style={{ gap: 10 }}>
                <input type="checkbox" checked={sections.includes(k)} onChange={(e) => setSections(e.target.checked ? [...sections, k] : sections.filter((x) => x !== k))} />
                {REPORT_SECTIONS[k]}
              </label>
            ))}
          </div>
        </Field>
        {hasFilters && (
          <div className="list">
            <Toggle
              label="Aplicar os filtros atuais da Trajetória"
              help={describeFilters({ ...filters, type: 'all' }, st.data, (v) => valenceLabel(v, st.data.preferences.valenceLabels), false).join(' · ')}
              checked={useFilters}
              onChange={setUseFilters}
            />
          </div>
        )}
        <p className="xs muted" style={{ margin: 0 }}>
          Nada sai do aparelho sem você escolher: o PDF é gerado aqui e você decide com quem compartilhar.
        </p>
        <button className="btn primary" disabled={!sections.length || busy} onClick={run}>
          <FileText size={16} /> {busy ? 'Gerando…' : 'Gerar PDF'}
        </button>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
function SafetyCopies() {
  const [list, setList] = useState<Array<{ key: string; reason: string; createdAt: string }>>([]);
  const { ask, node } = useConfirm();
  const st = useStoreState();
  useEffect(() => {
    store.listSafetyCopies().then(setList).catch(() => setList([]));
  }, [st.data]);
  return (
    <Section title="Cópias de segurança" kicker="Automáticas">
      <p className="small muted">Criadas antes de cada importação ou restauração. As cinco mais recentes ficam guardadas neste aparelho.</p>
      {list.length === 0 ? (
        <p className="small faint">Nenhuma cópia ainda.</p>
      ) : (
        <div className="list">
          {list.map((c) => (
            <div key={c.key} className="list-row">
              <History size={18} className="faint" />
              <div className="grow">
                <div className="title small">{c.reason}</div>
                <div className="meta">{c.createdAt ? `${fmtDate(c.createdAt, { withYear: true })}, ${new Date(c.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}</div>
              </div>
              <button
                className="btn ghost sm"
                onClick={async () => {
                  if (
                    await ask({
                      title: 'Restaurar esta cópia?',
                      body: 'Os dados atuais serão substituídos por esta cópia. Antes, o estado atual também será guardado como cópia.',
                      confirm: 'Restaurar',
                    })
                  ) {
                    try {
                      await store.restoreSafetyCopy(c.key);
                      toast('Cópia restaurada.');
                    } catch (e: any) {
                      toast(`Falha ao restaurar: ${e?.message ?? e}`, 5000);
                    }
                  }
                }}
              >
                Restaurar
              </button>
            </div>
          ))}
        </div>
      )}
      {node}
    </Section>
  );
}
