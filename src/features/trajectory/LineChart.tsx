/**
 * Gráfico em linha das oscilações de humor e energia.
 *
 * - Humor e energia compartilham UM eixo de 5 níveis (1…5); a legenda diz o que cada nível
 *   significa em cada série. Nenhum eixo duplo.
 * - Humor: linha contínua com marcadores circulares; energia: linha tracejada com marcadores
 *   quadrados — assim as séries se distinguem sem depender da cor.
 * - Lacunas (mais de 3 dias sem registro) interrompem a linha: ausência não é humor neutro.
 * - Toque, ponteiro ou setas do teclado selecionam um ponto; o detalhe mostra os nomes atuais
 *   da escala. Há também a lista de pontos em formato de tabela.
 */
import { useId, useMemo, useRef, useState } from 'react';
import { navigate } from '../../app/router';
import { useData } from '../../app/store';
import { energyLabel, valenceLabel } from '../../domain/scales';
import { dayKey, plural } from '../../domain/util';
import { axisTicks, gapCount, segments, type SeriesMode, type SeriesPoint } from '../../domain/series';
import { fmtDate } from '../../ui/components';
import { EnergyBars, TagList, ValenceMark } from '../../ui/pickers';
import { MoodSymbol } from '../../ui/symbols';
import { timeLabel } from '../journal/Journal';
import { MoodSheet } from '../journal/MoodSheet';

const W = 360;
const ML = 28;
const MR = 28;
// Margem de cima com espaço para o selo da data do ponto selecionado (fora da área dos pontos).
const MT = 26;
const MB = 34;

export interface LineChartProps {
  points: SeriesPoint[];
  showMood: boolean;
  showEnergy: boolean;
  /** Início e fim do período (AAAA-MM-DD, inclusive). */
  from: string;
  to: string;
  mode: SeriesMode;
  height?: number;
  /** Datas com registro de pensamentos de morte ou autolesão (1.16): faixa e marca discretas. */
  thoughtDays?: Set<string>;
}

const startOf = (day: string) => new Date(`${day}T00:00:00`).getTime();
const endOf = (day: string) => new Date(`${day}T23:59:59`).getTime();

export function pointTimeText(p: SeriesPoint): string {
  if (p.records > 1) return `${fmtDate(p.day, { weekday: true })} · ${p.records} registros`;
  if (p.precision === 'day') return `${fmtDate(p.day, { weekday: true })} · sem horário`;
  return `${fmtDate(p.day, { weekday: true })} · ${p.at.slice(11, 16)}`;
}

export function LineChart(props: LineChartProps) {
  const data = useData();
  const prefs = data.preferences;
  const uid = useId();
  const gid = 'lc' + uid.replace(/[^a-zA-Z0-9_-]/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  // A seleção é guardada pela identidade do ponto, não pela posição: ao trocar humor/energia a lista
  // visível muda de tamanho, e uma posição antiga apontaria para fora dela (tela branca, até a 1.17).
  const [selKey, setSelKey] = useState<string | null>(null);
  // Abrir um registro a partir do gráfico: leitura no lugar, sem sair da tela (1.17).
  const [openId, setOpenId] = useState<string | null>(null);
  const H = props.height ?? 244;
  const plotW = W - ML - MR;
  const plotH = H - MT - MB;

  const fromMs = startOf(props.from);
  const toMs = Math.max(endOf(props.to), fromMs + 86400000);
  const x = (t: number) => ML + ((t - fromMs) / (toMs - fromMs)) * plotW;
  const y = (level: number) => MT + ((5 - level) / 4) * plotH;

  const visible = useMemo(() => props.points.filter((p) => p.t >= fromMs && p.t <= toMs && ((props.showMood && p.mood !== null) || (props.showEnergy && p.energy !== null))), [props.points, props.showMood, props.showEnergy, fromMs, toMs]);
  const moodSegs = useMemo(() => (props.showMood ? segments(visible, 'mood') : []), [visible, props.showMood]);
  const energySegs = useMemo(() => (props.showEnergy ? segments(visible, 'energy') : []), [visible, props.showEnergy]);
  const dense = visible.length > 80;
  const ticks = useMemo(() => axisTicks(fromMs, toMs), [fromMs, toMs]);
  const dragging = useRef(false);
  const pointKey = (p: SeriesPoint) => `${p.ids[0]}@${p.t}`;
  const sel = selKey === null ? -1 : visible.findIndex((p) => pointKey(p) === selKey);
  const selected = sel >= 0 ? visible[sel] : null;
  const setSel = (i: number | null) => setSelKey(i === null || !visible[i] ? null : pointKey(visible[i]));

  const path = (seg: ReturnType<typeof segments>[number]) => seg.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ');

  const nearest = (clientX: number) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || !visible.length) return;
    const tx = fromMs + (((clientX - box.left) / box.width) * W - ML) / plotW * (toMs - fromMs);
    let best = 0;
    for (let i = 1; i < visible.length; i++) if (Math.abs(visible[i].t - tx) < Math.abs(visible[best].t - tx)) best = i;
    setSel(best);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!visible.length) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const d = e.key === 'ArrowRight' ? 1 : -1;
      setSel(sel < 0 ? (d > 0 ? 0 : visible.length - 1) : Math.max(0, Math.min(visible.length - 1, sel + d)));
    }
    if (e.key === 'Escape') setSel(null);
  };

  const desc = (() => {
    const parts: string[] = [];
    if (props.showMood) parts.push(`humor em ${plural(visible.filter((p) => p.mood !== null).length, 'ponto', 'pontos')}`);
    if (props.showEnergy) parts.push(`energia em ${plural(visible.filter((p) => p.energy !== null).length, 'ponto', 'pontos')}`);
    const th = [...(props.thoughtDays ?? [])].filter((d) => d >= props.from && d <= props.to).length;
    return `Gráfico em linha de ${parts.join(' e ')}, de ${fmtDate(props.from, { short: true })} a ${fmtDate(props.to, { short: true })}.${th ? ` ${plural(th, 'data', 'datas')} com registro de pensamentos de morte ou de se machucar, marcadas.` : ''} Use as setas para percorrer os pontos.`;
  })();

  const dayMs = 86400000;
  const thoughtMarks = useMemo(
    () => [...(props.thoughtDays ?? [])].filter((d) => d >= props.from && d <= props.to).map((d) => ({ d, t0: startOf(d), t1: startOf(d) + dayMs })),
    [props.thoughtDays, props.from, props.to],
  );
  const gaps = { mood: props.showMood ? gapCount(visible, 'mood') : 0, energy: props.showEnergy ? gapCount(visible, 'energy') : 0 };

  return (
    <div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="group"
        aria-label={desc}
        tabIndex={0}
        onKeyDown={onKey}
        // Tocar seleciona; arrastar na horizontal percorre os pontos (o deslize vertical continua rolando a página).
        onPointerDown={(e) => {
          dragging.current = true;
          nearest(e.clientX);
        }}
        onPointerMove={(e) => (dragging.current || e.pointerType === 'mouse') && nearest(e.clientX)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        onPointerLeave={() => (dragging.current = false)}
        style={{ touchAction: 'pan-y', display: 'block', outlineOffset: 2 }}
      >
        <title id={`${uid}-t`}>{desc}</title>
        <defs>
          {/* A cor da linha e da área acompanha o nível: cada altura tem a cor do seu nível. */}
          <linearGradient id={`${gid}-lv`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={y(5)} y2={y(1)}>
            {[5, 4, 3, 2, 1].map((lv, i) => (
              <stop key={lv} offset={`${i * 25}%`} stopColor={`var(--mood-${lv})`} />
            ))}
          </linearGradient>
          <linearGradient id={`${gid}-area`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={y(5)} y2={y(1)}>
            {[5, 4, 3, 2, 1].map((lv, i) => (
              <stop key={lv} offset={`${i * 25}%`} stopColor={`var(--mood-${lv})`} stopOpacity={0.16 - i * 0.02} />
            ))}
          </linearGradient>
        </defs>
        {/* faixas suaves de cada nível, para ler a altura de relance */}
        {props.showMood &&
          [1, 2, 3, 4, 5].map((lv) => (
            <rect key={`band${lv}`} x={ML} width={W - ML - MR} y={y(lv) - (y(1) - y(2)) / 2} height={y(1) - y(2)} fill={`var(--mood-${lv})`} opacity={0.055} />
          ))}
        {/* datas com registro de pensamentos difíceis: faixa vertical e marca no topo */}
        {thoughtMarks.map((m) => {
          const x0 = x(m.t0);
          const w = Math.max(3, x(m.t1) - x0);
          const cx = x0 + w / 2;
          return (
            <g key={`th${m.d}`} aria-hidden>
              <rect x={cx - w / 2} y={MT} width={w} height={plotH} fill="var(--danger)" opacity={0.09} />
              <path d={`M${cx - 4} ${MT - 8} L${cx + 4} ${MT - 8} L${cx} ${MT - 2} Z`} fill="var(--danger)" />
            </g>
          );
        })}
        {/* grade recessiva e eixo de níveis */}
        {[1, 2, 3, 4, 5].map((lv) => (
          <g key={lv}>
            <line x1={ML} x2={W - MR} y1={y(lv)} y2={y(lv)} stroke="var(--line)" strokeWidth={lv === 3 ? 1.2 : 1} strokeDasharray={lv === 3 ? undefined : '2 4'} />
            {/* Humor: símbolos da família escolhida à esquerda. Energia: ícones à direita. Mesmas 5 posições. */}
            {props.showMood ? (
              <g transform={`translate(${ML - 23} ${y(lv) - 8})`}>
                <MoodSymbol v={lv - 3} set={prefs.symbolSet} size={16} />
              </g>
            ) : (
              <g transform={`translate(${ML - 20} ${y(lv) - 6})`}>
                <EnergyBars e={lv} size={12} />
              </g>
            )}
            {props.showMood && props.showEnergy && (
              <g transform={`translate(${W - MR + 8} ${y(lv) - 6})`}>
                <EnergyBars e={lv} size={12} />
              </g>
            )}
          </g>
        ))}
        {ticks.map((k) => {
          const isSel = selected !== null && selected.day === dayKey(new Date(k.t));
          return (
            <g key={k.t}>
              <line x1={x(k.t)} x2={x(k.t)} y1={H - MB} y2={H - MB + (k.label ? 4 : 2.5)} stroke="var(--line-strong)" />
              {k.label && (
                <text x={x(k.t)} y={H - MB + 14} textAnchor="middle" fontSize={10} fontWeight={isSel ? 700 : 400} fill={isSel ? 'var(--ink)' : 'var(--ink-faint)'}>
                  {k.label}
                </text>
              )}
              {k.sub && (
                <text x={x(k.t)} y={H - MB + 26} textAnchor="middle" fontSize={9} fill="var(--ink-faint)">
                  {k.sub}
                </text>
              )}
            </g>
          );
        })}

        {/* energia (tracejada) por baixo, humor (contínua) por cima */}
        {energySegs.map((s, i) => (
          <path key={`e${i}`} d={path(s)} fill="none" stroke="var(--comp1-ink)" strokeWidth={2} strokeDasharray="6 4" strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {moodSegs.map((s, i) =>
          s.points.length > 1 ? (
            <path
              key={`a${i}`}
              d={`${path(s)} L${x(s.points[s.points.length - 1].t).toFixed(1)} ${y(1).toFixed(1)} L${x(s.points[0].t).toFixed(1)} ${y(1).toFixed(1)} Z`}
              fill={`url(#${gid}-area)`}
              stroke="none"
            />
          ) : null,
        )}
        {moodSegs.map((s, i) => (
          <path key={`m${i}`} className="mood-line" d={path(s)} fill="none" stroke={`url(#${gid}-lv)`} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        ))}

        {energySegs.flatMap((s) =>
          s.points
            .filter((p) => !dense || s.points.length === 1 || p.point === selected)
            .map((p) => (
              <rect key={`e${p.point.ids[0]}-${p.t}`} x={x(p.t) - 3.5} y={y(p.v) - 3.5} width={7} height={7} rx={1.5} fill="var(--surface)" stroke="var(--comp1-ink)" strokeWidth={2} />
            )),
        )}
        {moodSegs.flatMap((s) =>
          s.points
            .filter((p) => !dense || s.points.length === 1 || p.point === selected)
            .map((p) => <circle key={`m${p.point.ids[0]}-${p.t}`} cx={x(p.t)} cy={y(p.v)} r={4.5} fill={`var(--mood-${p.v})`} stroke="var(--surface)" strokeWidth={2} />),
        )}

        {/* seleção */}
        {selected && (
          <g pointerEvents="none">
            <line x1={x(selected.t)} x2={x(selected.t)} y1={17} y2={H - MB} stroke="var(--ink-soft)" strokeWidth={1} strokeDasharray="3 3" />
            {/* a data do ponto, no topo da linha indicadora */}
            <g transform={`translate(${Math.min(W - MR - 26, Math.max(ML + 26, x(selected.t)))} 3)`}>
              <rect x={-26} y={-1} width={52} height={15} rx={7.5} fill="var(--ink)" />
              <text x={0} y={10} textAnchor="middle" fontSize={9.5} fontWeight={600} fill="var(--bg)">
                {fmtDate(selected.day, { short: true }).replace(/ de /g, ' ')}
              </text>
            </g>
            {props.showEnergy && selected.energy !== null && (
              <rect x={x(selected.t) - 5} y={y(selected.energy) - 5} width={10} height={10} rx={2} fill="var(--comp1-ink)" stroke="var(--surface)" strokeWidth={2} />
            )}
            {props.showMood && selected.mood !== null && <circle cx={x(selected.t)} cy={y(selected.mood)} r={7} fill={`var(--mood-${selected.mood})`} stroke="var(--ink)" strokeWidth={2} />}
          </g>
        )}

        {!visible.length && (
          <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={12} fill="var(--ink-faint)">
            Sem registros neste recorte
          </text>
        )}
      </svg>

      {/* legenda sempre visível */}
      <div className="chart-legend">
        {props.showMood && (
          <span>
            <svg width={26} height={10} aria-hidden>
              <defs>
                <linearGradient id={`${gid}-lg`} gradientUnits="userSpaceOnUse" x1={1} x2={25} y1={0} y2={0}>
                  {[1, 2, 3, 4, 5].map((lv, i) => (
                    <stop key={lv} offset={`${i * 25}%`} stopColor={`var(--mood-${lv})`} />
                  ))}
                </linearGradient>
              </defs>
              <line x1={1} x2={25} y1={5} y2={5} stroke={`url(#${gid}-lg)`} strokeWidth={2.6} strokeLinecap="round" />
              <circle cx={13} cy={5} r={3.5} fill="var(--mood-4)" stroke="var(--surface)" strokeWidth={1.5} />
            </svg>
            Humor, à esquerda ({valenceLabel(-2, prefs.valenceLabels).toLowerCase()} → {valenceLabel(2, prefs.valenceLabels).toLowerCase()})
          </span>
        )}
        {props.showEnergy && (
          <span>
            <svg width={26} height={10} aria-hidden>
              <line x1={1} x2={25} y1={5} y2={5} stroke="var(--comp1-ink)" strokeWidth={2} strokeDasharray="5 3" strokeLinecap="round" />
              <rect x={9.5} y={1.5} width={7} height={7} rx={1.5} fill="var(--surface)" stroke="var(--comp1-ink)" strokeWidth={2} />
            </svg>
            Energia{props.showMood ? ', à direita' : ''} ({energyLabel(1, prefs.energyLabels).toLowerCase()} → {energyLabel(5, prefs.energyLabels).toLowerCase()})
          </span>
        )}
        {thoughtMarks.length > 0 && (
          <span>
            <svg width={14} height={10} aria-hidden>
              <rect x={4} y={0} width={6} height={10} fill="var(--danger)" opacity={0.18} />
              <path d="M3 0 L11 0 L7 5 Z" fill="var(--danger)" />
            </svg>
            Pensamentos de morte ou de se machucar ({thoughtMarks.length} {thoughtMarks.length === 1 ? 'data' : 'datas'})
          </span>
        )}
      </div>
      {gaps.mood + gaps.energy > 0 && (
        <p className="xs faint" style={{ margin: '8px 0 0' }}>
          A linha é interrompida quando passam mais de 3 dias sem registro — dias sem registro não contam como neutros.
        </p>
      )}

      {/* detalhe do ponto selecionado */}
      <div className="card tight" style={{ marginTop: 10, minHeight: 64 }} aria-live="polite">
        {selected ? (
          <div className="stack" style={{ gap: 6 }}>
            <div className="small faint">{pointTimeText(selected)}</div>
            {selected.mood !== null && props.showMood && (
              <div className="row" style={{ gap: 8 }}>
                <ValenceMark v={selected.mood - 3} size={20} />
                <span>
                  {valenceLabel(selected.mood - 3, prefs.valenceLabels)}
                  {selected.records > 1 ? ' (resultado do dia)' : ''}
                </span>
              </div>
            )}
            {selected.energy !== null && props.showEnergy && (
              <div className="row" style={{ gap: 8 }}>
                <EnergyBars e={selected.energy} size={16} />
                <span>
                  {energyLabel(selected.energy, prefs.energyLabels)}
                  {selected.records > 1 ? ' (resultado do dia)' : ''}
                </span>
              </div>
            )}
            {selected.emotionIds.length > 0 && (
              <div className="small muted">
                {selected.emotionIds
                  .map((id) => data.emotions.find((e) => e.id === id)?.label)
                  .filter(Boolean)
                  .join(', ')}
              </div>
            )}
            {(() => {
              // Contextos marcados nos registros deste ponto.
              const tags = [...new Set(data.moodEntries.filter((m) => selected.ids.includes(m.id)).flatMap((m) => m.tags))];
              return tags.length > 0 && <TagList tags={tags} />;
            })()}
            {props.thoughtDays?.has(selected.day) && (
              <button className="link-btn xs" style={{ alignSelf: 'flex-start', color: 'var(--danger)' }} onClick={() => navigate(`/diario?de=${selected.day}&ate=${selected.day}`)}>
                Nesta data há registro de pensamentos de morte ou de se machucar
              </button>
            )}
            {selected.records > 1 && (
              <div className="list" aria-label="Registros desta data">
                {data.moodEntries
                  .filter((m) => selected.ids.includes(m.id))
                  .sort((x, y) => x.at.localeCompare(y.at))
                  .map((m) => (
                    <button key={m.id} className="list-row" style={{ minHeight: 44, padding: '6px 10px' }} onClick={() => setOpenId(m.id)}>
                      <ValenceMark v={m.valence} size={22} />
                      <div className="grow">
                        <div className="small">{valenceLabel(m.valence, prefs.valenceLabels)}</div>
                        {m.emotionIds.length > 0 && (
                          <div className="xs muted">
                            {m.emotionIds
                              .map((id) => data.emotions.find((e) => e.id === id)?.label)
                              .filter(Boolean)
                              .join(', ')}
                          </div>
                        )}
                      </div>
                      <span className="xs faint">{timeLabel(m.at, m.timePrecision)}</span>
                    </button>
                  ))}
              </div>
            )}
            <button
              className="btn ghost sm"
              style={{ alignSelf: 'flex-start', paddingLeft: 0 }}
              onClick={() => (props.mode === 'record' && selected.records === 1 ? setOpenId(selected.ids[0]) : navigate(`/diario?de=${selected.day}&ate=${selected.day}`))}
            >
              {props.mode === 'record' && selected.records === 1 ? 'Abrir este registro' : 'Ver os registros desta data'}
            </button>
          </div>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>
            Toque no gráfico ou arraste o dedo na horizontal para percorrer os pontos (ou use as setas do teclado). {props.mode === 'day' ? 'Cada ponto é o resultado da data: a média dos registros arredondada ao nível mais próximo.' : 'Cada ponto é um registro.'}
          </p>
        )}
      </div>
      <MoodSheet open={!!openId} entryId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

/** Os mesmos pontos em formato de tabela (alternativa acessível ao gráfico). */
export function SeriesTable({ points, showMood, showEnergy, limit = 60 }: { points: SeriesPoint[]; showMood: boolean; showEnergy: boolean; limit?: number }) {
  const prefs = useData().preferences;
  const rows = [...points].filter((p) => (showMood && p.mood !== null) || (showEnergy && p.energy !== null)).reverse().slice(0, limit);
  return (
    <details>
      <summary className="small" style={{ cursor: 'pointer' }}>
        Ver como tabela ({rows.length}
        {points.length > rows.length ? ` mais recentes de ${points.length}` : ''})
      </summary>
      <div style={{ overflowX: 'auto', marginTop: 8 }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Quando</th>
              {showMood && <th>Humor</th>}
              {showEnergy && <th>Energia</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.ids.join('|')}>
                <td>{pointTimeText(p)}</td>
                {showMood && (
                  <td>
                    {p.mood === null ? (
                      '—'
                    ) : (
                      <span className="cell-level">
                        <span className="level-dot" style={{ background: `var(--mood-${p.mood})` }} />
                        {valenceLabel(p.mood - 3, prefs.valenceLabels)}
                      </span>
                    )}
                  </td>
                )}
                {showEnergy && (
                  <td>
                    {p.energy === null ? (
                      '—'
                    ) : (
                      <span className="cell-level">
                        <EnergyBars e={p.energy} size={11} />
                        {energyLabel(p.energy, prefs.energyLabels)}
                      </span>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export { dayKey };
