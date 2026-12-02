/**
 * Widgets da tela inicial (Android).
 *
 * O app não desenha os widgets: ele entrega ao código nativo a APARÊNCIA atual
 * (cores do tema, estilo visual, nomes da escala e os ícones dos símbolos já
 * rasterizados em PNG) e o nativo os redesenha com RemoteViews, mesmo com o app
 * fechado. Nenhum dado pessoal é enviado — só aparência.
 *
 * Para o modo escuro do sistema, enviamos as duas variantes (clara e escura) e o
 * nativo escolhe pela configuração do aparelho no momento de desenhar.
 */
import { createElement, type ReactElement } from 'react';
import { Feather, Flag } from 'lucide-react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { Preferences } from '../domain/schema';
import { valenceLabel, VALENCE_VALUES } from '../domain/scales';
import { resolveTokens } from '../theme/resolve';
import { dayResult } from '../domain/valence';
import type { Tokens } from '../theme/tokens';
import { MoodSymbol, NATURE_LEVEL_COLORS, type SymbolSet } from '../ui/symbols';

export const ICON_PX = 128;

export interface WidgetVariant {
  bg: string;
  surface: string;
  ink: string;
  inkSoft: string;
  line: string;
  radius: number;
  /** Cor de cada nível da escala (−2…+2) e quatro matizes pastel do tema. */
  moodColors: string[];
  tints: string[];
  /** PNG em base64: os cinco níveis, de −2 a +2. */
  mood: string[];
  /** PNG em base64: experiência e acontecimento. */
  actions: string[];
  /** PNG em base64: as cinco plantas (sempre a família da natureza) para o widget da planta do dia. */
  plants: string[];
  /** PNG em base64: o vaso só com terra — sem registro hoje (ausência não é humor ruim). */
  pot: string;
}

export interface WidgetPayload {
  appearance: 'system' | 'light' | 'dark';
  style: 'minimal' | 'organic';
  labels: string[];
  variants: Partial<Record<'light' | 'dark', WidgetVariant>>;
}

/** Converte um SVG (texto) ou um emoji em PNG base64. Injetável para testes. */
export type Rasterizer = (item: { svg: string } | { emoji: string }, px: number) => Promise<string>;

/* ------------------------------------------------------------------------ */
/* SVG dos símbolos, sem variáveis CSS                                        */
/* ------------------------------------------------------------------------ */
const XMLNS = 'xmlns="http://www.w3.org/2000/svg"';

function withNamespace(svg: string) {
  return svg.includes('xmlns=') ? svg : svg.replace('<svg ', `<svg ${XMLNS} `);
}

/**
 * Marcação estática de um elemento. No app usa o react-dom que já vem no pacote
 * (renderiza num elemento solto, fora da página); só nos testes em Node, sem DOM,
 * usa react-dom/server — que assim fica fora do APK (~200 KB a menos, carregados a
 * cada abertura para atualizar os widgets).
 */
async function markup(el: ReactElement): Promise<string> {
  if (__NODE_RENDER__) {
    const { renderToStaticMarkup } = await import('react-dom/server');
    return renderToStaticMarkup(el);
  }
  const [{ createRoot }, { flushSync }] = await Promise.all([import('react-dom/client'), import('react-dom')]);
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(el));
  const html = host.innerHTML;
  root.unmount();
  return html;
}

/** SVG do símbolo `v` (−2…+2) da família `set`, com cores reais (nada de var(--…)). */
export async function symbolSvg(set: Exclude<SymbolSet, 'emoji'>, v: number, mood: string[], surface: string, size = ICON_PX): Promise<string> {
  const html = await markup(createElement(MoodSymbol, { v, set, size }));
  return withNamespace(html)
    .replace(/var\(--mood-(\d)\)/g, (_, n) => mood[Number(n) - 1])
    .replace(/var\(--surface\)/g, surface);
}

async function lucideSvg(icon: typeof Feather | typeof Flag, color: string, size = ICON_PX) {
  return withNamespace(await markup(createElement(icon, { size, color, strokeWidth: 1.7 })));
}

const EMOJI = ['😣', '🙁', '😐', '🙂', '😄'];
export const canvasRasterizer: Rasterizer = async (item, px) => {
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d')!;
  if ('emoji' in item) {
    ctx.font = `${Math.round(px * 0.78)}px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.emoji, px / 2, px / 2 + px * 0.04);
  } else {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Falha ao desenhar o símbolo.'));
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(item.svg);
    });
    ctx.drawImage(img, 0, 0, px, px);
  }
  return canvas.toDataURL('image/png').split(',')[1];
};

/* ------------------------------------------------------------------------ */
/* Carga completa                                                            */
/* ------------------------------------------------------------------------ */
async function variantFor(t: Tokens, set: SymbolSet, organic: boolean, raster: Rasterizer): Promise<WidgetVariant> {
  const mood = organic ? t.moodOrganic : t.mood;
  const mk = async (v: number) =>
    set === 'emoji' ? raster({ emoji: EMOJI[v + 2] }, ICON_PX) : raster({ svg: await symbolSvg(set, v, mood, t.surface) }, ICON_PX);
  return {
    bg: t.bg,
    surface: t.surface,
    ink: t.ink,
    inkSoft: t.inkSoft,
    line: t.line,
    radius: t.radius,
    // Com a família da natureza (cores próprias), os poços seguem as cores das plantas.
    moodColors: set === 'nature' ? [...NATURE_LEVEL_COLORS] : [...mood],
    tints: [...t.tints],
    mood: await Promise.all(VALENCE_VALUES.map(mk)),
    actions: [await raster({ svg: await lucideSvg(Feather, t.primaryInk) }, ICON_PX), await raster({ svg: await lucideSvg(Flag, t.primaryInk) }, ICON_PX)],
    plants: await Promise.all(VALENCE_VALUES.map(async (v) => raster({ svg: await symbolSvg('nature', v, mood, t.surface) }, ICON_PX))),
    pot: await raster({ svg: potSvg(t.inkSoft) }, ICON_PX),
  };
}

/** O vaso vazio: o mesmo monte de terra das plantas da natureza, com uma semente. */
export function potSvg(ink: string, size = ICON_PX): string {
  return `<svg ${XMLNS} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"><path d="M4.6 21.6C6.6 19.7 17.4 19.7 19.4 21.6Z" fill="#D6BFA9" fill-opacity="0.85"/><path d="M4.2 21.6H19.8" stroke="${ink}" stroke-opacity="0.45" stroke-width="1.2" stroke-linecap="round"/><ellipse cx="12" cy="19.9" rx="0.9" ry="0.6" fill="#8A6A4F"/></svg>`;
}

/* ------------------------------------------------------------------------ */
/* Planta do dia                                                             */
/* ------------------------------------------------------------------------ */
export interface TodayPlant {
  /** Data a que o estado se refere (AAAA-MM-DD); o widget ignora se não for hoje. */
  date: string;
  /** Resultado do dia (−2…+2) ou null sem registro. */
  level: number | null;
  /** Rótulo do nível (nomes da escala da pessoa). */
  label: string;
  /** Com PIN ativado: o widget não mostra o humor. */
  hidden: boolean;
}

/** O estado da planta do dia: resultado de hoje pela regra do calendário; nada acumulado. */
export function todayPlant(entries: Array<{ at: string; valence: number }>, today: string, labels: Preferences['valenceLabels'], hidden: boolean): TodayPlant {
  const level = dayResult(entries.filter((m) => m.at.slice(0, 10) === today).map((m) => m.valence));
  return { date: today, level: hidden ? null : level, label: !hidden && level !== null ? valenceLabel(level, labels) : '', hidden };
}

export async function syncToday(t: TodayPlant): Promise<void> {
  if (import.meta.env.DEV) (window as any).__widgetToday = t;
  if (Capacitor.isNativePlatform() || import.meta.env.DEV) await Widgets.setToday(t);
}

export async function buildWidgetPayload(prefs: Preferences, raster: Rasterizer = canvasRasterizer): Promise<WidgetPayload> {
  const custom = prefs.customThemes.find((t) => t.id === prefs.themeId);
  const organic = prefs.visualStyle === 'organic';
  const variants: WidgetPayload['variants'] = {};
  let appearance: WidgetPayload['appearance'] = prefs.appearance;
  if (custom) {
    // Tema personalizado tem aparência única, definida pelas cores escolhidas.
    const t = resolveTokens(prefs, false);
    appearance = t.dark ? 'dark' : 'light';
    variants[appearance] = await variantFor(t, prefs.symbolSet, organic, raster);
  } else {
    variants.light = await variantFor(resolveTokens({ ...prefs, appearance: 'light' }, false), prefs.symbolSet, organic, raster);
    variants.dark = await variantFor(resolveTokens({ ...prefs, appearance: 'dark' }, true), prefs.symbolSet, organic, raster);
  }
  return {
    appearance,
    style: prefs.visualStyle,
    labels: VALENCE_VALUES.map((v) => valenceLabel(v, prefs.valenceLabels)),
    variants,
  };
}

/** Chave que muda quando algo que afeta a aparência dos widgets muda. */
export function widgetAppearanceKey(prefs: Preferences): string {
  const custom = prefs.customThemes.find((t) => t.id === prefs.themeId);
  return JSON.stringify([prefs.symbolSet, prefs.themeId, prefs.appearance, prefs.visualStyle, prefs.valenceLabels, custom ? [custom.colors, custom.radius, custom.updatedAt] : null]);
}

/* ------------------------------------------------------------------------ */
/* Plugin nativo                                                             */
/* ------------------------------------------------------------------------ */
export interface PalimpsestoWidgetsPlugin {
  updateWidgets(payload: WidgetPayload): Promise<void>;
  setToday(t: TodayPlant): Promise<void>;
  consumeLaunchAction(): Promise<{ action: string | null }>;
  addListener(event: 'widgetAction', fn: (e: { action: string }) => void): Promise<{ remove: () => Promise<void> }>;
}

// Uma única instância web, mesmo com chamadas simultâneas (ouvinte e consulta de abertura).
let webImpl: Promise<any> | null = null;
export const Widgets = registerPlugin<PalimpsestoWidgetsPlugin>('PalimpsestoWidgets', {
  web: () => (webImpl ??= import('./widgetsWeb').then((m) => new m.WidgetsWeb())),
});

export async function syncWidgets(prefs: Preferences): Promise<void> {
  const payload = await buildWidgetPayload(prefs);
  if (import.meta.env.DEV) (window as any).__widgetLast = payload;
  if (Capacitor.isNativePlatform() || import.meta.env.DEV) await Widgets.updateWidgets(payload);
}
