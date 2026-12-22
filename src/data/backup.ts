/**
 * Formato de backup do Palimpsesto — ver docs/BACKUP_FORMAT.md.
 *
 * Arquivo simples:
 *   { format: "palimpsesto-backup", formatVersion: 1, schemaVersion, appVersion,
 *     exportedAt, counts, checksum: { algorithm: "SHA-256", value }, data }
 * Arquivo protegido por senha:
 *   { format: "palimpsesto-backup-encrypted", formatVersion: 1, kdf, cipher, payload }
 *   em que payload decifrado é exatamente o arquivo simples acima.
 */
import { SCHEMA_VERSION, type AppData, type CollectionName } from '../domain/schema';
import { canonicalJson, decryptText, encryptText, sha256Hex, type EncryptedEnvelope } from './crypto';
import { MD_MARKER } from './markdown';
import { countData, parseAppData, type IntegrityReport } from './validate';

export const BACKUP_FORMAT = 'palimpsesto-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const APP_VERSION = '1.19.0';

/**
 * Texto para quem abrir o arquivo num editor (1.18). Fica fora do checksum e é ignorado na
 * importação; versões antigas do app também o ignoram.
 */
export const BACKUP_ABOUT =
  'Backup do Palimpsesto (diário de humor e autoconhecimento). Para restaurar ou levar a outro aparelho: Palimpsesto → Ajustes → Seus dados → Importar backup. Não edite este arquivo: a verificação de integridade recusa arquivos alterados.';
const BACKUP_ABOUT_PROTECTED =
  'Backup do Palimpsesto protegido por senha. Para restaurar: Palimpsesto → Ajustes → Seus dados → Importar backup, e digite a senha usada ao exportar. Sem a senha, o conteúdo não pode ser lido.';

export interface BackupFile {
  about?: string;
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  counts: Record<string, number>;
  checksum: { algorithm: 'SHA-256'; value: string };
  data: AppData;
}

export async function buildBackup(data: AppData, now = new Date().toISOString()): Promise<BackupFile> {
  return {
    about: BACKUP_ABOUT,
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: data.schemaVersion,
    appVersion: APP_VERSION,
    exportedAt: now,
    counts: countData(data),
    checksum: { algorithm: 'SHA-256', value: await sha256Hex(canonicalJson(data)) },
    data,
  };
}

export async function exportBackupText(data: AppData, password?: string): Promise<string> {
  const file = await buildBackup(data);
  const plain = JSON.stringify(file, null, 2);
  if (!password) return plain;
  return JSON.stringify({ about: BACKUP_ABOUT_PROTECTED, ...(await encryptText(plain, password)) }, null, 2);
}

export type BackupInspection =
  | { kind: 'needs-password'; envelope: EncryptedEnvelope }
  | { kind: 'error'; error: string; details?: string[] }
  | {
      kind: 'ok';
      meta: { formatVersion: number; schemaVersion: number; appVersion: string; exportedAt: string; encrypted: boolean };
      data: AppData;
      counts: Record<CollectionName, number>;
      range: { from: string | null; to: string | null };
      integrity: IntegrityReport;
      migratedFrom: number;
    };

/**
 * Valida um arquivo de backup sem tocar nos dados atuais.
 * Etapas: JSON → formato → versão → (senha) → checksum → migração → esquema → integridade.
 */
/**
 * Reconhece arquivos escolhidos por engano (1.18): as outras exportações do próprio app (Markdown,
 * planilha CSV, relatório PDF) e arquivos que não são JSON, com uma explicação do que fazer.
 */
export function detectWrongFile(textValue: string): string | null {
  const head = textValue.replace(/^\ufeff/, '').trimStart().slice(0, 400);
  const restore = 'Para restaurar ou mesclar, escolha o backup completo (arquivo .json, gerado em “Backup completo”).';
  if (head.startsWith(MD_MARKER) || head.startsWith('# Palimpsesto'))
    return `Este é o texto em Markdown exportado pelo Palimpsesto: ele serve para ler e guardar, não para restaurar. ${restore}`;
  if (head.startsWith('%PDF')) return `Este é um relatório em PDF: ele serve para ler e compartilhar, não para restaurar. ${restore}`;
  const first = head.split(/\r?\n/)[0] ?? '';
  if (first.startsWith('id;') || (first.split(';').length >= 4 && !first.startsWith('{')))
    return `Esta é uma planilha (CSV) exportada para abrir no Excel ou no Planilhas: ela não guarda tudo e não serve para restaurar. ${restore}`;
  if (!head.startsWith('{') && !head.startsWith('[')) return `Este arquivo não é um backup do Palimpsesto (não é um arquivo JSON). ${restore}`;
  return null;
}

export async function inspectBackup(textValue: string, password?: string): Promise<BackupInspection> {
  const wrong = detectWrongFile(textValue);
  if (wrong) return { kind: 'error', error: wrong };
  let raw: any;
  try {
    raw = JSON.parse(textValue.replace(/^\ufeff/, ''));
  } catch {
    return { kind: 'error', error: 'O arquivo parece um JSON, mas está incompleto ou corrompido (talvez a cópia ou o download não terminou). Tente exportar o backup de novo.' };
  }
  if (!raw || typeof raw !== 'object') return { kind: 'error', error: 'Arquivo vazio ou irreconhecível.' };

  let encrypted = false;
  if (raw.format === 'palimpsesto-backup-encrypted') {
    if (raw.formatVersion !== 1 || !raw.kdf || !raw.cipher || typeof raw.payload !== 'string')
      return { kind: 'error', error: 'Arquivo protegido com estrutura desconhecida.' };
    if (!password) return { kind: 'needs-password', envelope: raw };
    try {
      raw = JSON.parse(await decryptText(raw, password));
      encrypted = true;
    } catch (e: any) {
      return { kind: 'error', error: e?.message ?? 'Não foi possível abrir o arquivo.' };
    }
  }

  if (raw.format !== BACKUP_FORMAT)
    return { kind: 'error', error: 'Este arquivo não foi reconhecido como um backup do Palimpsesto.' };
  if (typeof raw.formatVersion !== 'number' || raw.formatVersion > BACKUP_FORMAT_VERSION)
    return {
      kind: 'error',
      error: `Formato de backup versão ${raw.formatVersion} não suportado por esta versão do aplicativo. Atualize o Palimpsesto.`,
    };
  if (!raw.data || typeof raw.data !== 'object') return { kind: 'error', error: 'O arquivo não contém dados.' };
  if (typeof raw.data.schemaVersion === 'number' && raw.data.schemaVersion > SCHEMA_VERSION)
    return {
      kind: 'error',
      error: `Backup criado por uma versão mais nova do Palimpsesto (esquema ${raw.data.schemaVersion}). Atualize o aplicativo para importá-lo.`,
    };

  if (raw.checksum?.value) {
    const actual = await sha256Hex(canonicalJson(raw.data));
    if (actual !== raw.checksum.value)
      return {
        kind: 'error',
        error: 'A verificação de integridade falhou: o conteúdo foi alterado ou está corrompido. Nada foi importado.',
      };
  }

  const parsed = parseAppData(raw.data);
  if (!parsed.ok) return { kind: 'error', error: parsed.error, details: parsed.details };

  return {
    kind: 'ok',
    meta: {
      formatVersion: raw.formatVersion,
      schemaVersion: raw.data.schemaVersion,
      appVersion: String(raw.appVersion ?? '?'),
      exportedAt: String(raw.exportedAt ?? ''),
      encrypted,
    },
    data: parsed.data,
    counts: countData(parsed.data),
    range: dateRange(parsed.data),
    integrity: parsed.integrity,
    migratedFrom: parsed.migratedFrom,
  };
}

export function dateRange(data: AppData): { from: string | null; to: string | null } {
  const dates = [...data.moodEntries.map((m) => m.at), ...data.experiences.map((e) => e.at)].sort();
  return { from: dates[0] ?? null, to: dates[dates.length - 1] ?? null };
}
