/**
 * Mesclagem de dados importados com os dados atuais.
 * Registros são comparados pelo id (o mesmo registro em duas instalações
 * tem o mesmo id, pois ids são gerados uma única vez).
 */
import { COLLECTIONS, type AppData, type CollectionName } from '../domain/schema';
import { canonicalJson } from './crypto';
import { repairIntegrity } from './validate';

export type DuplicateStrategy = 'newest' | 'keepCurrent' | 'preferImported';

export interface MergeReport {
  perCollection: Record<CollectionName, { added: number; updated: number; kept: number; identical: number }>;
  totalAdded: number;
  totalUpdated: number;
  /** Diferentes nos dois lados, mas fica a versão deste aparelho (pela regra escolhida). */
  totalKept: number;
  totalIdentical: number;
  /** Temas personalizados que entram ou são atualizados (sempre mesclados, mesmo sem as preferências). */
  themes: number;
  /** Observações do reparo de integridade após mesclar (ex.: dois planos de segurança unidos). */
  notes: string[];
}

export function mergeData(
  current: AppData,
  incoming: AppData,
  strategy: DuplicateStrategy,
  opts: { importPreferences?: boolean } = {},
): { data: AppData; report: MergeReport } {
  const out: any = { ...current };
  const perCollection = {} as MergeReport['perCollection'];
  let totalAdded = 0;
  let totalUpdated = 0;
  let totalKept = 0;
  let totalIdentical = 0;

  for (const c of COLLECTIONS) {
    const stats = { added: 0, updated: 0, kept: 0, identical: 0 };
    const map = new Map<string, any>(((current as any)[c] as any[]).map((e) => [e.id, e]));
    for (const inc of (incoming as any)[c] as any[]) {
      const cur = map.get(inc.id);
      if (!cur) {
        map.set(inc.id, inc);
        stats.added++;
        continue;
      }
      if (canonicalJson(cur) === canonicalJson(inc)) {
        stats.identical++;
        continue;
      }
      const takeIncoming =
        strategy === 'preferImported' || (strategy === 'newest' && (inc.updatedAt ?? '') > (cur.updatedAt ?? ''));
      if (takeIncoming) {
        map.set(inc.id, inc);
        stats.updated++;
      } else stats.kept++;
    }
    out[c] = [...map.values()];
    perCollection[c] = stats;
    totalAdded += stats.added;
    totalUpdated += stats.updated;
    totalKept += stats.kept;
    totalIdentical += stats.identical;
  }

  // Preferências: temas personalizados sempre são mesclados; o restante só se pedido.
  const themes = new Map(current.preferences.customThemes.map((t) => [t.id, t]));
  let themeChanges = 0;
  for (const t of incoming.preferences.customThemes) {
    const cur = themes.get(t.id);
    if (cur && canonicalJson(cur) === canonicalJson(t)) continue;
    if (!cur || strategy === 'preferImported' || (strategy === 'newest' && t.updatedAt > cur.updatedAt)) {
      themes.set(t.id, t);
      themeChanges++;
    }
  }
  const basePrefs = opts.importPreferences ? incoming.preferences : current.preferences;
  out.preferences = { ...basePrefs, customThemes: [...themes.values()] };

  const { data, report } = repairIntegrity(out as AppData);
  return { data, report: { perCollection, totalAdded, totalUpdated, totalKept, totalIdentical, themes: themeChanges, notes: report.notes } };
}

/** Conteúdo nativo (emoções, fichas e perguntas do app) volta sozinho e não conta como perda. */
const isBuiltIn = (e: any) => e?.builtIn === true;

export interface ReplaceLoss {
  /** Registros deste aparelho que não existem no arquivo: somem ao substituir. */
  missing: Partial<Record<CollectionName, number>>;
  /** Registros que existem nos dois, mas foram alterados neste aparelho depois da versão do arquivo. */
  newerHere: Partial<Record<CollectionName, number>>;
  totalMissing: number;
  totalNewerHere: number;
  /** Temas personalizados deste aparelho que não estão no arquivo (as preferências são trocadas). */
  themesMissing: number;
}

/**
 * O que se perde ao SUBSTITUIR pelos dados do arquivo (1.18). Substituir por um backup antigo é o
 * caminho realista de perda de dados; a tela mostra isso antes, mesmo havendo cópia de segurança.
 */
export function replaceLoss(current: AppData, incoming: AppData): ReplaceLoss {
  const fileThemes = new Set(incoming.preferences.customThemes.map((t) => t.id));
  const out: ReplaceLoss = { missing: {}, newerHere: {}, totalMissing: 0, totalNewerHere: 0, themesMissing: current.preferences.customThemes.filter((t) => !fileThemes.has(t.id)).length };
  for (const c of COLLECTIONS) {
    const inc = new Map<string, any>(((incoming as any)[c] as any[]).map((e) => [e.id, e]));
    let missing = 0;
    let newer = 0;
    for (const cur of (current as any)[c] as any[]) {
      if (isBuiltIn(cur)) continue;
      const other = inc.get(cur.id);
      if (!other) missing++;
      else if ((cur.updatedAt ?? '') > (other.updatedAt ?? '') && canonicalJson(cur) !== canonicalJson(other)) newer++;
    }
    if (missing) out.missing[c] = missing;
    if (newer) out.newerHere[c] = newer;
    out.totalMissing += missing;
    out.totalNewerHere += newer;
  }
  return out;
}

/** Nada escrito pela pessoa ainda (só o conteúdo que vem com o app). */
export const isFresh = (data: AppData) => data.preferences.customThemes.length === 0 && COLLECTIONS.every((c) => ((data as any)[c] as any[]).every(isBuiltIn));
