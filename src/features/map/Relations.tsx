/**
 * Círculo das Relações (1.17). Ver src/domain/relations.ts para os princípios.
 *
 * - Distância do centro = proximidade (três anéis + "fora do círculo").
 * - Cor = como você se sente na relação: verde-azulado (faz bem), vermelho (mal-estar),
 *   metade de cada (as duas coisas), cinza (pouco de um e de outro). Halo = intensidade.
 * - Comparar com uma data passada mostra de onde cada pessoa veio (traço e marca vazada).
 * - Abrir uma pessoa é consultar; editar e atualizar pedem um toque explícito.
 */
import { useMemo, useState } from 'react';
import { ChevronRight, Pencil, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { goBack, navigate, useRoute } from '../../app/router';
import { store, useData } from '../../app/store';
import { toast } from '../../app/toast';
import { removeWithUndo } from '../../app/undo';
import {
  changesBetween,
  GROUP_LABELS,
  historyOf,
  initials,
  intensity,
  layout,
  LEVEL_LABELS,
  MIN_MOOD_RECORDS,
  moodByPerson,
  readCircle,
  RING_LABELS,
  RING_ORDER,
  RING_RADIUS,
  shortName,
  stateAt,
  tone,
  TONE_LABELS,
  withState,
  type Placed,
  type RelationChange,
  type Tone,
} from '../../domain/relations';
import { valenceLabel } from '../../domain/scales';
import { PERSON_GROUPS, RELATION_RINGS, type MoodEntry, type Person, type PersonGroup, type RelationRing, type RelationState } from '../../domain/schema';
import { addDays, dayKey } from '../../domain/util';
import { AutoText, Empty, Field, fmtDate, Page, Section, Segmented, Sheet, useConfirm } from '../../ui/components';
import { ValenceMark } from '../../ui/pickers';
import { MoodSheet } from '../journal/MoodSheet';
import { timeLabel } from '../journal/Journal';

const TONE_COLOR: Record<Tone, string> = { good: 'var(--rel-good)', hard: 'var(--rel-hard)', mixed: 'var(--rel-good)', faint: 'var(--rel-faint)' };

/* ------------------------------------------------------------------ */
/* Desenho de uma pessoa                                               */
/* ------------------------------------------------------------------ */

/** O ponto de uma pessoa: cor pelo tom, metade-metade quando são as duas coisas, halo pela intensidade. */
function PersonDot({ s, r = 8, uid }: { s: Pick<RelationState, 'support' | 'strain'>; r?: number; uid: string }) {
  const t = tone(s);
  const halo = intensity(s);
  return (
    <>
      {halo > 0 && <circle r={r + 2 + halo * 2.6} fill={t === 'hard' ? 'var(--rel-hard)' : t === 'faint' ? 'var(--rel-faint)' : 'var(--rel-good)'} opacity={0.1 + halo * 0.05} />}
      {t === 'mixed' && halo > 0 && <circle r={r + 2 + halo * 2.6} fill="none" stroke="var(--rel-hard)" strokeOpacity={0.35} strokeWidth={1.6} strokeDasharray="3 3" />}
      {t === 'mixed' ? (
        <>
          <clipPath id={uid}>
            <rect x={-r} y={-r} width={r} height={r * 2} />
          </clipPath>
          <circle r={r} fill="var(--rel-hard)" />
          <circle r={r} fill="var(--rel-good)" clipPath={`url(#${uid})`} />
        </>
      ) : (
        <circle r={r} fill={TONE_COLOR[t]} />
      )}
      <circle r={r} fill="none" stroke="var(--surface)" strokeWidth={1.6} />
    </>
  );
}

/** Legenda pequena, sempre visível. */
function Legend() {
  const sample = (s: { support: number; strain: number }, id: string) => (
    <svg width={22} height={22} viewBox="-11 -11 22 22" aria-hidden>
      <PersonDot s={s} r={5} uid={id} />
    </svg>
  );
  return (
    <div className="chart-legend">
      <span className="ring-key">
        <svg width={30} height={30} viewBox="-15 -15 30 30" aria-hidden>
          <circle r={14} fill="none" stroke="var(--ink-faint)" strokeDasharray="2 2.5" />
          <circle r={10.5} fill="none" stroke="var(--ink-faint)" />
          <circle r={7} fill="none" stroke="var(--ink-faint)" />
          <circle r={3.5} fill="none" stroke="var(--ink-faint)" />
          <circle r={2} fill="var(--ink)" />
        </svg>
        do centro para fora: muito perto, perto, mais longe; tracejado: fora do círculo
      </span>
      <span>{sample({ support: 2, strain: 0 }, 'lg-g')} me faz bem</span>
      <span>{sample({ support: 0, strain: 2 }, 'lg-h')} mal-estar</span>
      <span>{sample({ support: 2, strain: 2 }, 'lg-m')} as duas coisas</span>
      <span>{sample({ support: 1, strain: 1 }, 'lg-f')} pouco de cada</span>
      <span>o halo cresce com a intensidade</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* O círculo                                                           */
/* ------------------------------------------------------------------ */

const SIZE = 340;
const C = SIZE / 2;
const R = C - 8;
const pos = (angle: number, r: number) => {
  const a = ((angle - 90) * Math.PI) / 180;
  return { x: C + Math.cos(a) * r * R, y: C + Math.sin(a) * r * R };
};

function Circle({
  people,
  placed,
  ghosts,
  selected,
  onSelect,
}: {
  people: Map<string, Person>;
  placed: Placed[];
  ghosts: Map<string, Placed>;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  // Rótulos só quando cabem: no anel de dentro, com muita gente, ficam as iniciais.
  const perRing = new Map<RelationRing, number>();
  for (const p of placed) perRing.set(p.ring, (perRing.get(p.ring) ?? 0) + 1);
  const desc = `Círculo das relações: ${RELATION_RINGS.map((r) => `${RING_LABELS[r].label.toLowerCase()}, ${perRing.get(r) ?? 0}`).join('; ')}.`;
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width="100%" role="group" aria-label={desc} style={{ display: 'block', maxWidth: 460, margin: '0 auto', overflow: 'visible' }}>
      {/* anéis: o de dentro mais marcado; "fora do círculo" tracejado */}
      <circle cx={C} cy={C} r={RING_RADIUS.outside * R} fill="none" stroke="var(--line)" strokeDasharray="2 5" />
      {(['outer', 'middle', 'inner'] as const).map((ring, i) => {
        const outerEdge = ring === 'outer' ? (RING_RADIUS.outer + RING_RADIUS.outside) / 2 - 0.02 : ring === 'middle' ? (RING_RADIUS.middle + RING_RADIUS.outer) / 2 : (RING_RADIUS.inner + RING_RADIUS.middle) / 2;
        return <circle key={ring} cx={C} cy={C} r={outerEdge * R} fill="var(--ink)" opacity={0.025 + i * 0.02} stroke="var(--line)" />;
      })}
      {/* você */}
      <circle cx={C} cy={C} r={13} fill="var(--ink)" />
      <text x={C} y={C + 3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="var(--bg)" aria-hidden>
        eu
      </text>

      {/* de onde vieram (na comparação) */}
      {placed.map((p) => {
        const g = ghosts.get(p.id);
        if (!g || (g.ring === p.ring && Math.abs(g.r - p.r) < 0.01)) return null;
        const a = pos(g.angle, g.r);
        const b = pos(p.angle, p.r);
        return (
          <g key={`g${p.id}`} aria-hidden>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--ink-soft)" strokeWidth={1.2} strokeDasharray="3 3" />
            <circle cx={a.x} cy={a.y} r={5} fill="var(--surface)" stroke={TONE_COLOR[tone(g.state)]} strokeWidth={1.8} />
          </g>
        );
      })}

      {placed.map((p) => {
        const person = people.get(p.id)!;
        const { x, y } = pos(p.angle, p.r);
        const crowded = (perRing.get(p.ring) ?? 0) > (p.ring === 'inner' ? 6 : p.ring === 'middle' ? 10 : 14);
        // Rótulo para fora do centro, na direção do ponto.
        const a = ((p.angle - 90) * Math.PI) / 180;
        const lx = Math.cos(a) * 15;
        const ly = Math.sin(a) * 15 + 3.5;
        const anchor = Math.abs(Math.cos(a)) < 0.35 ? 'middle' : Math.cos(a) > 0 ? 'start' : 'end';
        const on = selected === p.id;
        const s = p.state;
        return (
          <g
            key={p.id}
            transform={`translate(${x} ${y})`}
            role="button"
            tabIndex={0}
            aria-label={`${person.name}: ${RING_LABELS[p.ring].label.toLowerCase()}; ${TONE_LABELS[tone(s)].toLowerCase()} (faz bem: ${LEVEL_LABELS[s.support].toLowerCase()}; mal-estar: ${LEVEL_LABELS[s.strain].toLowerCase()})`}
            aria-pressed={on}
            onClick={() => onSelect(on ? null : p.id)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(on ? null : p.id))}
            style={{ cursor: 'pointer', opacity: p.ring === 'outside' && !on ? 0.72 : 1 }}
          >
            <circle r={18} fill="transparent" />
            {on && <circle r={13} fill="none" stroke="var(--ink)" strokeWidth={1.6} />}
            <PersonDot s={s} uid={`d${p.id}`} />
            <text x={lx} y={ly} textAnchor={anchor} fontSize={on ? 10.5 : 9.5} fontWeight={on ? 700 : 500} fill="var(--ink)" stroke="var(--bg)" strokeWidth={3} paintOrder="stroke" aria-hidden>
              {crowded && !on ? initials(person.name) : shortName(person.name)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Aba "Relações" do Mapa                                              */
/* ------------------------------------------------------------------ */

type Compare = 'agora' | '3m' | '6m' | '12m';
const COMPARE_DAYS: Record<Exclude<Compare, 'agora'>, number> = { '3m': 91, '6m': 182, '12m': 365 };

export function RelationsHome() {
  const data = useData();
  const [selected, setSelected] = useState<string | null>(null);
  const [compare, setCompare] = useState<Compare>('agora');
  const today = dayKey(new Date());
  const cmpDate = compare === 'agora' ? null : dayKey(addDays(new Date(), -COMPARE_DAYS[compare]));
  const people = useMemo(() => new Map(data.people.map((p) => [p.id, p])), [data.people]);
  const placed = useMemo(() => layout(data.people), [data.people]);
  const ghosts = useMemo(() => new Map(cmpDate ? layout(data.people, cmpDate).map((g) => [g.id, g]) : []), [data.people, cmpDate]);
  const reading = useMemo(() => readCircle(data.people), [data.people]);
  // As leituras de mudança usam a comparação escolhida; sem ela, os últimos 3 meses.
  const since = cmpDate ?? dayKey(addDays(new Date(), -COMPARE_DAYS['3m']));
  const changes = useMemo(() => changesBetween(data.people, since, today), [data.people, since, today]);
  const moods = useMemo(() => moodByPerson(data.moodEntries).filter((m) => people.has(m.id)), [data.moodEntries, people]);
  const sel = selected ? people.get(selected) : undefined;

  if (!data.people.length)
    return (
      <div style={{ marginTop: 20 }}>
        <Empty
          title="Seu círculo das relações"
          action={
            <button className="btn primary" onClick={() => navigate('/mapa/pessoa/nova')}>
              <UserPlus size={16} /> Adicionar uma pessoa
            </button>
          }
        >
          Você no centro; as pessoas mais perto ou mais longe, conforme a proximidade que você sente. A cor mostra como você se sente na relação — o que faz bem, o que causa
          mal-estar, ou as duas coisas. É um retrato da sua experiência, não um julgamento de ninguém, e pode mudar: cada atualização fica no histórico.
        </Empty>
      </div>
    );

  return (
    <div className="stack lg" style={{ marginTop: 18 }}>
      <p className="small muted" style={{ margin: 0 }}>
        Um retrato da sua experiência nas relações — não um julgamento das pessoas. Toque numa pessoa para ver ou atualizar.
      </p>
      <Segmented
        ariaLabel="Comparar com"
        value={compare}
        onChange={(c) => setCompare(c)}
        options={[
          { value: 'agora', label: 'Agora' },
          { value: '3m', label: 'vs. 3 meses' },
          { value: '6m', label: 'vs. 6 meses' },
          { value: '12m', label: 'vs. 1 ano' },
        ]}
      />
      <div className="card relations-card">
        <Circle people={people} placed={placed} ghosts={ghosts} selected={selected} onSelect={setSelected} />
        <Legend />
        {cmpDate && (
          <p className="xs muted" style={{ margin: '6px 0 0' }}>
            A marca vazada mostra onde a pessoa estava em {fmtDate(cmpDate, { withYear: true })}; o traço, o caminho até hoje.
          </p>
        )}
      </div>

      {sel && <SelectedCard p={sel} cmpDate={cmpDate} onClose={() => setSelected(null)} />}

      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn sm" onClick={() => navigate('/mapa/pessoa/nova')}>
          <UserPlus size={15} /> Adicionar pessoa
        </button>
      </div>

      {reading.unplaced.length > 0 && (
        <Section kicker="Ainda sem lugar no círculo">
          <p className="xs muted" style={{ margin: '-4px 0 8px' }}>
            Adicionadas a partir de um registro de humor. Toque para dizer onde estão e como você se sente.
          </p>
          <div className="list">
            {reading.unplaced.map((id) => (
              <PersonRow key={id} p={people.get(id)!} />
            ))}
          </div>
        </Section>
      )}

      <Readings reading={reading} changes={changes} since={since} people={people} />

      {moods.length > 0 && <MoodWithPeople moods={moods} people={people} entries={data.moodEntries} />}

      <Section kicker="Todas as pessoas, por proximidade">
        {RELATION_RINGS.map((ring) => {
          const list = placed.filter((p) => p.ring === ring).map((p) => people.get(p.id)!);
          if (!list.length) return null;
          return (
            <div key={ring} style={{ marginBottom: 12 }}>
              <p className="xs faint" style={{ margin: '0 0 6px' }}>
                {RING_LABELS[ring].label} · {list.length}
              </p>
              <div className="list">
                {list.map((p) => (
                  <PersonRow key={p.id} p={p} />
                ))}
              </div>
            </div>
          );
        })}
      </Section>
    </div>
  );
}

function PersonRow({ p }: { p: Person }) {
  const s = stateAt(p);
  return (
    <button className="list-row" onClick={() => navigate(`/mapa/pessoa/${p.id}`)}>
      <svg width={26} height={26} viewBox="-13 -13 26 26" aria-hidden style={{ flex: 'none' }}>
        {s ? <PersonDot s={s} r={6} uid={`row${p.id}`} /> : <circle r={6} fill="none" stroke="var(--ink-faint)" strokeDasharray="2 2" />}
      </svg>
      <div className="grow">
        <div className="title">{p.name}</div>
        <div className="meta">{s ? `${GROUP_LABELS[p.group]} · ${TONE_LABELS[tone(s)].toLowerCase()} · desde ${fmtDate(s.date, { short: true })}` : GROUP_LABELS[p.group]}</div>
      </div>
      <ChevronRight className="chev" size={18} />
    </button>
  );
}

function SelectedCard({ p, cmpDate, onClose }: { p: Person; cmpDate: string | null; onClose: () => void }) {
  const s = stateAt(p)!;
  const before = cmpDate ? stateAt(p, cmpDate) : undefined;
  return (
    <div className="card tight stack" style={{ gap: 8 }} aria-live="polite">
      <div className="row between">
        <strong>{p.name}</strong>
        <button className="icon-btn" aria-label="Fechar" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <StateLine s={s} />
      {cmpDate && (
        <div className="xs muted">
          {before
            ? `Em ${fmtDate(cmpDate, { short: true })}: ${RING_LABELS[before.ring].label.toLowerCase()}, ${TONE_LABELS[tone(before)].toLowerCase()}.`
            : `Ainda não estava no seu círculo em ${fmtDate(cmpDate, { short: true })}.`}
        </div>
      )}
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => navigate(`/mapa/pessoa/${p.id}`)}>
        Abrir <ChevronRight size={14} />
      </button>
    </div>
  );
}

/** "Muito perto · Me faz bem (muito) · mal-estar: um pouco". */
function StateLine({ s }: { s: RelationState }) {
  return (
    <div className="small">
      <span style={{ fontWeight: 600 }}>{RING_LABELS[s.ring].label}</span> · {TONE_LABELS[tone(s)]}
      <div className="row wrap xs muted" style={{ gap: 12, marginTop: 4 }}>
        <Bars label="Faz bem" v={s.support} color="var(--rel-good)" />
        <Bars label="Mal-estar" v={s.strain} color="var(--rel-hard)" />
      </div>
    </div>
  );
}

function Bars({ label, v, color }: { label: string; v: number; color: string }) {
  return (
    <span className="row" style={{ gap: 6 }} aria-label={`${label}: ${LEVEL_LABELS[v].toLowerCase()}`}>
      {label}
      <span className="row" style={{ gap: 2 }} aria-hidden>
        {[1, 2, 3].map((i) => (
          <span key={i} style={{ width: 12, height: 6, borderRadius: 2, background: i <= v ? color : 'var(--line)' }} />
        ))}
      </span>
      <span aria-hidden>{LEVEL_LABELS[v].toLowerCase()}</span>
    </span>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Leituras descritivas — perguntas para pensar, não conclusões. */
function Readings({ reading, changes, since, people }: { reading: ReturnType<typeof readCircle>; changes: RelationChange[]; since: string; people: Map<string, Person> }) {
  const names = (ids: string[]) => ids.map((id) => people.get(id)?.name).filter(Boolean) as string[];
  const byKind = (k: RelationChange['kind']) => changes.filter((c) => c.kind === k).map((c) => c.id);
  const felt = changes.filter((c) => c.before && (Math.abs(c.dSupport) >= 2 || Math.abs(c.dStrain) >= 2));
  const blocks: Array<{ title: string; text: string; ids: string[] }> = [
    { title: 'Perto, e com mal-estar', text: 'Continuam ocupando um lugar próximo, e você tem sentido mal-estar nessas relações.', ids: reading.closeStrain },
    { title: 'As duas coisas', text: 'Fazem bem e causam mal-estar ao mesmo tempo. Relações assim costumam pedir mais de nós — e merecem atenção, não um veredito.', ids: reading.mixed },
    { title: 'Mais longe, mas fazem (ou já fizeram) bem', text: 'Talvez valha pensar se você gostaria de se reaproximar de alguém aqui.', ids: reading.distantGood },
    { title: 'Aproximaram-se', text: `Desde ${fmtDate(since, { short: true })}.`, ids: byKind('closer') },
    { title: 'Afastaram-se', text: `Desde ${fmtDate(since, { short: true })}.`, ids: byKind('farther') },
    { title: 'Saíram do círculo', text: `Desde ${fmtDate(since, { short: true })}. Continuam no histórico.`, ids: byKind('left') },
    { title: 'Voltaram ao círculo', text: `Desde ${fmtDate(since, { short: true })}.`, ids: byKind('returned') },
    { title: 'Chegaram ao círculo', text: `Desde ${fmtDate(since, { short: true })}.`, ids: byKind('entered') },
  ].filter((b) => b.ids.length);
  if (!blocks.length && !felt.length) return null;
  return (
    <Section kicker="O que o círculo mostra" title="Para pensar">
      <div className="stack" style={{ gap: 10 }}>
        {blocks.map((b) => (
          <div key={b.title} className="card tight">
            <div className="small" style={{ fontWeight: 600 }}>
              {b.title}
            </div>
            <div className="row wrap" style={{ gap: 6, margin: '6px 0' }}>
              {b.ids.map((id) => (
                <button key={id} className="chip" onClick={() => navigate(`/mapa/pessoa/${id}`)}>
                  {people.get(id)?.name}
                </button>
              ))}
            </div>
            <div className="xs muted">{b.text}</div>
          </div>
        ))}
        {felt.length > 0 && (
          <div className="card tight">
            <div className="small" style={{ fontWeight: 600 }}>
              Como você se sente mudou bastante
            </div>
            <ul className="plain-list xs" style={{ margin: '6px 0', gap: 4 }}>
              {felt.map((c) => (
                <li key={c.id}>
                  <button className="link-btn" onClick={() => navigate(`/mapa/pessoa/${c.id}`)}>
                    {people.get(c.id)?.name}
                  </button>
                  : {TONE_LABELS[tone(c.before!)].toLowerCase()} → {TONE_LABELS[tone(c.after)].toLowerCase()}
                </li>
              ))}
            </ul>
            <div className="xs muted">Desde {fmtDate(since, { short: true })}.</div>
          </div>
        )}
        <p className="xs faint" style={{ margin: 0 }}>
          {names(reading.closeStrain).length + names(reading.mixed).length ? 'Leituras descritivas do que você registrou — perguntas, não diagnósticos sobre ninguém.' : 'Leituras descritivas do que você registrou.'}
        </p>
      </div>
    </Section>
  );
}

/** Distribuição do humor nos registros com cada pessoa (com registros suficientes). */
function MoodWithPeople({ moods, people, entries }: { moods: ReturnType<typeof moodByPerson>; people: Map<string, Person>; entries: MoodEntry[] }) {
  const data = useData();
  const labels = data.preferences.valenceLabels;
  const enough = moods.filter((m) => m.records >= MIN_MOOD_RECORDS);
  const few = moods.filter((m) => m.records < MIN_MOOD_RECORDS);
  const all = entries.length;
  return (
    <Section kicker="Nos seus registros de humor" title="Com quem">
      <p className="xs muted" style={{ margin: '-4px 0 10px' }}>
        Como foi o humor nos registros em que você marcou cada pessoa. Mostra o que aconteceu junto, não a causa — e depende de quando você costuma marcar alguém.
      </p>
      {enough.length > 0 && (
        <div className="stack" style={{ gap: 10 }}>
          {enough.map((m) => (
            <button key={m.id} className="card tight" style={{ textAlign: 'left' }} onClick={() => navigate(`/mapa/pessoa/${m.id}`)}>
              <div className="row between small">
                <strong>{people.get(m.id)?.name}</strong>
                <span className="xs muted">
                  {plural(m.records, 'registro', 'registros')} em {plural(m.dates, 'data', 'datas')}
                </span>
              </div>
              <ShareBarLabeled shares={m.shares} labels={labels} />
            </button>
          ))}
        </div>
      )}
      {few.length > 0 && (
        <p className="xs faint" style={{ margin: '8px 0 0' }}>
          Com poucos registros ainda (menos de {MIN_MOOD_RECORDS}): {few.map((m) => `${people.get(m.id)?.name} (${m.records})`).join(', ')}.
        </p>
      )}
      <p className="xs faint" style={{ margin: '8px 0 0' }}>
        {plural(all, 'registro', 'registros')} de humor no total.
      </p>
    </Section>
  );
}

function ShareBar({ shares, labels }: { shares: number[]; labels: Array<string | null> }) {
  const desc = shares
    .map((s, i) => (s > 0 ? `${valenceLabel(i - 2, labels)}: ${Math.round(s * 100)}%` : ''))
    .filter(Boolean)
    .join('; ');
  return (
    <div role="img" aria-label={desc} className="row" style={{ height: 10, borderRadius: 5, overflow: 'hidden', marginTop: 8, gap: 0 }}>
      {shares.map((s, i) => (s > 0 ? <span key={i} style={{ width: `${s * 100}%`, height: '100%', background: `var(--mood-${i + 1})` }} /> : null))}
    </div>
  );
}

/** Barra com as pontas nomeadas. */
function ShareBarLabeled({ shares, labels }: { shares: number[]; labels: Array<string | null> }) {
  return (
    <div>
      <ShareBar shares={shares} labels={labels} />
      <div className="row between xs faint" style={{ marginTop: 3 }}>
        <span>← {valenceLabel(-2, labels).toLowerCase()}</span>
        <span>{valenceLabel(2, labels).toLowerCase()} →</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Página de uma pessoa                                                */
/* ------------------------------------------------------------------ */

export function PersonPage() {
  const route = useRoute();
  const id = route.parts[2];
  const data = useData();
  if (id === 'nova') return <NewPerson />;
  const p = data.people.find((x) => x.id === id);
  if (!p)
    return (
      <Page back="/mapa?t=relacoes" noNav title="Pessoa não encontrada">
        <span />
      </Page>
    );
  return <PersonView p={p} />;
}

function NewPerson() {
  const route = useRoute();
  const [name, setName] = useState(route.query.get('nome') ?? '');
  const [group, setGroup] = useState<PersonGroup>('amizade');
  const [state, setState] = useState<RelationState>({ date: dayKey(new Date()), ring: 'middle', support: 2, strain: 0, note: '' });
  const save = () => {
    const p = store.upsert('people', { name: name.trim(), group, history: [state] });
    navigate(`/mapa/pessoa/${p.id}`, { replace: true });
    toast(`${p.name} está no seu círculo.`);
  };
  return (
    <Page back="/mapa?t=relacoes" noNav kicker="Círculo das relações" title="Adicionar pessoa" ghost="relações">
      <div className="stack lg">
        <Field label="Nome ou apelido" help="Só você vê. Pode ser um apelido ou uma inicial.">
          <input className="input" value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} placeholder="Ex.: Mãe, Ana, colega do estágio" />
        </Field>
        <GroupPicker value={group} onChange={setGroup} />
        <StateFields value={state} onChange={setState} withDate={false} />
        <button className="btn primary block" disabled={!name.trim()} onClick={save}>
          Adicionar ao círculo
        </button>
      </div>
    </Page>
  );
}

function GroupPicker({ value, onChange }: { value: PersonGroup; onChange: (g: PersonGroup) => void }) {
  return (
    <Field label="Que relação é">
      <div className="chips" role="group" aria-label="Que relação é">
        {PERSON_GROUPS.map((g) => (
          <button key={g} className="chip" aria-pressed={value === g} onClick={() => onChange(g)}>
            {GROUP_LABELS[g]}
          </button>
        ))}
      </div>
    </Field>
  );
}

/** Onde a pessoa está e como você se sente — o "momento" da relação. */
function StateFields({ value, onChange, withDate = true }: { value: RelationState; onChange: (s: RelationState) => void; withDate?: boolean }) {
  const set = (p: Partial<RelationState>) => onChange({ ...value, ...p });
  return (
    <>
      {withDate && (
        <Field label="Quando" help="Hoje, ou uma data passada para contar a história desta relação.">
          <input type="date" className="input" value={value.date} max={dayKey(new Date())} onChange={(e) => e.target.value && set({ date: e.target.value })} />
        </Field>
      )}
      <Field label="Quão perto você sente esta pessoa?">
        <div className="stack" style={{ gap: 8 }} role="radiogroup" aria-label="Proximidade">
          {RELATION_RINGS.map((ring) => (
            <button key={ring} role="radio" aria-checked={value.ring === ring} className="card tight row" style={{ gap: 12, textAlign: 'left', ...(value.ring === ring ? { borderColor: 'var(--ink)', background: 'var(--surface-2)' } : {}) }} onClick={() => set({ ring })}>
              <RingIcon ring={ring} />
              <span className="grow">
                <span style={{ fontWeight: 600, display: 'block' }}>{RING_LABELS[ring].label}</span>
                <span className="xs muted">{RING_LABELS[ring].hint}</span>
              </span>
            </button>
          ))}
        </div>
      </Field>
      <LevelField label="O quanto esta relação te faz bem?" value={value.support} onChange={(support) => set({ support })} color="var(--rel-good)" />
      <LevelField label="O quanto esta relação te causa mal-estar?" value={value.strain} onChange={(strain) => set({ strain })} color="var(--rel-hard)" />
      <p className="xs muted" style={{ margin: '-6px 0 0' }}>
        São duas perguntas porque uma relação pode fazer as duas coisas. A resposta é sobre como você se sente agora — não sobre quem a pessoa é.
      </p>
    </>
  );
}

function RingIcon({ ring }: { ring: RelationRing }) {
  const k = RING_ORDER[ring];
  const r = [6, 11, 16, 20][k];
  return (
    <svg width={44} height={44} viewBox="-22 -22 44 44" aria-hidden style={{ flex: 'none' }}>
      <circle r={20} fill="none" stroke="var(--line)" strokeDasharray="2 3" />
      <circle r={16} fill="none" stroke="var(--line)" />
      <circle r={11} fill="none" stroke="var(--line)" />
      <circle r={3.5} fill="var(--ink)" />
      <circle cx={r} cy={0} r={3.5} fill="var(--accent-ink)" />
    </svg>
  );
}

function LevelField({ label, value, onChange, color }: { label: string; value: number; onChange: (v: number) => void; color: string }) {
  return (
    <Field label={label}>
      <div className="scale compact" role="radiogroup" aria-label={label}>
        {LEVEL_LABELS.map((l, i) => (
          <button key={l} role="radio" aria-checked={value === i} aria-pressed={value === i} onClick={() => onChange(i)} style={value === i && i > 0 ? { boxShadow: `inset 0 -3px 0 ${color}` } : undefined}>
            <span>{l}</span>
          </button>
        ))}
      </div>
    </Field>
  );
}

function PersonView({ p }: { p: Person }) {
  const data = useData();
  const { ask, node } = useConfirm();
  const [editing, setEditing] = useState(false);
  const [stateOpen, setStateOpen] = useState(false);
  const [openMood, setOpenMood] = useState<string | null>(null);
  const s = stateAt(p);
  const hist = historyOf(p);
  const linked = useMemo(() => data.moodEntries.filter((m) => m.personIds?.includes(p.id)).sort((a, b) => b.at.localeCompare(a.at)), [data.moodEntries, p.id]);
  const mood = moodByPerson(linked)[0];

  const del = async () => {
    if (await ask({ title: `Excluir ${p.name}?`, body: 'O histórico desta relação será excluído. Os registros de humor continuam, sem a marcação. Dá para desfazer logo em seguida.', confirm: 'Excluir', danger: true })) {
      removeWithUndo('people', p.id, 'Pessoa excluída.');
      goBack('/mapa?t=relacoes');
    }
  };

  if (editing) return <PersonEdit p={p} onDone={() => setEditing(false)} />;

  const texts: Array<[string, string]> = [
    ['Como me sinto nesta relação', p.feel],
    ['O que é bom nela', p.good],
    ['O que me incomoda', p.hard],
    ['O que valorizo nesta pessoa', p.valued],
    ['O que acho difícil nela', p.difficult],
  ];
  return (
    <Page
      back="/mapa?t=relacoes"
      noNav
      kicker={`Círculo das relações · ${GROUP_LABELS[p.group]}`}
      title={p.name}
      ghost="relações"
      actions={
        <>
          <button className="btn ghost sm" onClick={() => setEditing(true)}>
            <Pencil size={15} /> Editar
          </button>
          <button className="icon-btn" aria-label={`Excluir ${p.name}`} style={{ color: 'var(--danger)' }} onClick={del}>
            <Trash2 size={19} />
          </button>
        </>
      }
    >
      <div className="stack lg">
        <div className="card stack" style={{ gap: 10 }}>
          {s ? (
            <>
              <div className="xs faint">Desde {fmtDate(s.date, { withYear: true })}</div>
              <StateLine s={s} />
              {s.note.trim() && <p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{s.note}</p>}
            </>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              Ainda sem lugar no círculo.
            </p>
          )}
          <button className="btn primary sm" style={{ alignSelf: 'flex-start' }} onClick={() => setStateOpen(true)}>
            <Plus size={15} /> {s ? 'Atualizar como está esta relação' : 'Pôr no círculo'}
          </button>
        </div>

        {hist.length > 1 && (
          <Section kicker="Como esta relação mudou">
            <HistoryChart hist={hist} />
          </Section>
        )}
        {hist.length > 0 && (
          <Section kicker={hist.length > 1 ? 'Momentos' : 'Momento'}>
            <div className="list">
              {[...hist].reverse().map((h) => (
                <div key={h.date} className="list-row" style={{ alignItems: 'flex-start' }}>
                  <svg width={24} height={24} viewBox="-12 -12 24 24" aria-hidden style={{ flex: 'none', marginTop: 2 }}>
                    <PersonDot s={h} r={5} uid={`h${p.id}${h.date}`} />
                  </svg>
                  <div className="grow">
                    <div className="xs faint">{fmtDate(h.date, { withYear: true })}</div>
                    <div className="small">
                      {RING_LABELS[h.ring].label} · faz bem: {LEVEL_LABELS[h.support].toLowerCase()} · mal-estar: {LEVEL_LABELS[h.strain].toLowerCase()}
                    </div>
                    {h.note.trim() && <div className="xs muted" style={{ marginTop: 2, whiteSpace: 'pre-wrap' }}>{h.note}</div>}
                  </div>
                  <button
                    className="icon-btn"
                    aria-label={`Excluir o momento de ${fmtDate(h.date, { short: true })}`}
                    onClick={async () => {
                      if (await ask({ title: 'Excluir este momento?', body: 'Só este momento sai do histórico.', confirm: 'Excluir', danger: true })) {
                        store.patch('people', p.id, { history: p.history.filter((x) => x.date !== h.date) });
                        toast('Momento excluído.');
                      }
                    }}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>
          </Section>
        )}

        {texts.some(([, v]) => v.trim()) ? (
          <Section kicker="Nas suas palavras">
            <dl className="view-fields">
              {texts
                .filter(([, v]) => v.trim())
                .map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd style={{ whiteSpace: 'pre-wrap' }}>{v}</dd>
                  </div>
                ))}
            </dl>
          </Section>
        ) : (
          <button className="card tight row" style={{ gap: 10, textAlign: 'left' }} onClick={() => setEditing(true)}>
            <Pencil size={16} />
            <span className="grow small">Escrever como você se sente nesta relação, o que é bom, o que incomoda…</span>
            <ChevronRight className="chev" size={18} />
          </button>
        )}

        <Section kicker="Nos seus registros de humor">
          {linked.length ? (
            <>
              <p className="small" style={{ margin: 0 }}>
                {p.name} aparece em {plural(linked.length, 'registro', 'registros')} de humor{mood ? `, em ${plural(mood.dates, 'data', 'datas')}` : ''}.
              </p>
              {mood && mood.records >= MIN_MOOD_RECORDS && <ShareBarLabeled shares={mood.shares} labels={data.preferences.valenceLabels} />}
              {mood && mood.records < MIN_MOOD_RECORDS && <p className="xs faint" style={{ margin: '4px 0 0' }}>Com mais registros, aparece a distribuição do humor.</p>}
              <div className="list" style={{ marginTop: 10 }}>
                {linked.slice(0, 8).map((m) => (
                  <button key={m.id} className="list-row" onClick={() => setOpenMood(m.id)}>
                    <ValenceMark v={m.valence} size={22} />
                    <div className="grow">
                      <div className="small">{valenceLabel(m.valence, data.preferences.valenceLabels)}</div>
                      {m.note && <div className="xs muted" style={{ display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{m.note}</div>}
                    </div>
                    <span className="xs faint">
                      {fmtDate(m.at.slice(0, 10), { short: true })} · {timeLabel(m.at, m.timePrecision)}
                    </span>
                  </button>
                ))}
              </div>
              <p className="xs faint" style={{ margin: '6px 0 0' }}>
                O que aconteceu junto, não a causa.
              </p>
            </>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              Ao registrar o humor, em “Pessoas”, marque {p.name} quando ela tiver a ver com o momento. Com o tempo, aparece aqui como foram esses registros.
            </p>
          )}
        </Section>
      </div>
      <StateSheet open={stateOpen} p={p} onClose={() => setStateOpen(false)} />
      <MoodSheet open={!!openMood} entryId={openMood} onClose={() => setOpenMood(null)} />
      {node}
    </Page>
  );
}

/** Linha do tempo: a proximidade em degraus (de cima = mais perto) e o tom de cada momento. */
function HistoryChart({ hist }: { hist: RelationState[] }) {
  const W = 340;
  const H = 140;
  const ML = 70;
  const MR = 14;
  const t0 = new Date(hist[0].date + 'T12:00:00').getTime();
  const t1 = Math.max(new Date(dayKey(new Date()) + 'T12:00:00').getTime(), t0 + 86400000);
  const x = (d: string) => ML + ((new Date(d + 'T12:00:00').getTime() - t0) / (t1 - t0)) * (W - ML - MR);
  const y = (ring: RelationRing) => 16 + RING_ORDER[ring] * 32;
  const pts = hist.map((h) => ({ x: x(h.date), y: y(h.ring), h }));
  const path = pts.map((p, i) => (i ? `H${p.x.toFixed(1)} V${p.y}` : `M${p.x.toFixed(1)} ${p.y}`)).join(' ') + ` H${W - MR}`;
  const desc = hist.map((h) => `${fmtDate(h.date, { short: true })}: ${RING_LABELS[h.ring].label.toLowerCase()}, ${TONE_LABELS[tone(h)].toLowerCase()}`).join('; ');
  return (
    <div className="card tight">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Histórico da relação: ${desc}`} style={{ display: 'block' }}>
        {RELATION_RINGS.map((r) => (
          <g key={r}>
            <line x1={ML} x2={W - MR} y1={y(r)} y2={y(r)} stroke="var(--line)" strokeDasharray={r === 'outside' ? '2 4' : undefined} />
            <text x={ML - 8} y={y(r) + 3.5} textAnchor="end" fontSize={9.5} fill="var(--ink-faint)">
              {RING_LABELS[r].label}
            </text>
          </g>
        ))}
        <path d={path} fill="none" stroke="var(--ink-soft)" strokeWidth={1.6} />
        {pts.map((p) => (
          <g key={p.h.date} transform={`translate(${p.x} ${p.y})`}>
            <PersonDot s={p.h} r={5.5} uid={`hc${p.h.date}`} />
          </g>
        ))}
        <text x={ML} y={H - 4} fontSize={9} fill="var(--ink-faint)">
          {fmtDate(hist[0].date, { short: true })}
        </text>
        <text x={W - MR} y={H - 4} textAnchor="end" fontSize={9} fill="var(--ink-faint)">
          hoje
        </text>
      </svg>
    </div>
  );
}

function StateSheet({ open, p, onClose }: { open: boolean; p: Person; onClose: () => void }) {
  const cur = stateAt(p);
  const [state, setState] = useState<RelationState>(() => ({ ...(cur ?? { ring: 'middle', support: 2, strain: 0 }), date: dayKey(new Date()), note: '' }));
  const existingSameDay = p.history.find((h) => h.date === state.date);
  return (
    <Sheet open={open} onClose={onClose} title={cur ? 'Como está esta relação' : `Onde ${p.name} está`}>
      <div className="stack lg">
        <StateFields value={state} onChange={setState} />
        <Field label="O que mudou?" optional>
          <AutoText value={state.note} onChange={(note) => setState({ ...state, note })} placeholder="Ex.: depois da conversa de domingo, fiquei mais à vontade." minRows={2} />
        </Field>
        {existingSameDay && <p className="xs muted" style={{ margin: 0 }}>Já há um momento em {fmtDate(state.date, { short: true })}; ele será substituído por este.</p>}
        <button
          className="btn primary block"
          onClick={() => {
            store.patch('people', p.id, { history: withState(p.history, { ...state, note: state.note.trim() }) });
            toast('Guardado no histórico desta relação.');
            onClose();
          }}
        >
          Guardar este momento
        </button>
        <p className="xs faint" style={{ margin: 0 }}>
          Os momentos anteriores continuam no histórico.
        </p>
      </div>
    </Sheet>
  );
}

function PersonEdit({ p, onDone }: { p: Person; onDone: () => void }) {
  const [d, setD] = useState({ name: p.name, group: p.group, feel: p.feel, good: p.good, hard: p.hard, valued: p.valued, difficult: p.difficult });
  const set = (x: Partial<typeof d>) => setD({ ...d, ...x });
  const fields: Array<[keyof typeof d, string, string]> = [
    ['feel', 'Como me sinto nesta relação', 'Ex.: em casa, à vontade; às vezes cobrada.'],
    ['good', 'O que é bom nela', 'O que esta relação traz de bom para você.'],
    ['hard', 'O que me incomoda', 'O que pesa, o que te deixa mal.'],
    ['valued', 'O que valorizo nesta pessoa', 'Qualidades que você percebe.'],
    ['difficult', 'O que acho difícil nela', 'Características que, para você, são difíceis.'],
  ];
  return (
    <Page back="/mapa?t=relacoes" noNav kicker="Círculo das relações" title={`Editar · ${p.name}`} ghost="relações">
      <div className="stack lg">
        <Field label="Nome ou apelido">
          <input className="input" value={d.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <GroupPicker value={d.group} onChange={(group) => set({ group })} />
        <p className="xs muted" style={{ margin: 0 }}>
          A sua percepção, hoje — pode mudar e você pode reescrever quando quiser.
        </p>
        {fields.map(([k, label, ph]) => (
          <Field key={k} label={label} optional>
            <AutoText value={d[k] as string} onChange={(v) => set({ [k]: v })} placeholder={ph} minRows={2} />
          </Field>
        ))}
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" onClick={onDone}>
            Cancelar
          </button>
          <button
            className="btn primary grow"
            disabled={!d.name.trim()}
            onClick={() => {
              store.patch('people', p.id, { ...d, name: d.name.trim() });
              toast('Alterações guardadas.');
              onDone();
            }}
          >
            Salvar alterações
          </button>
        </div>
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Pessoas no registro de humor                                        */
/* ------------------------------------------------------------------ */

/** Escolher pessoas num registro de humor; dá para acrescentar alguém pelo nome. */
export function PersonPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const data = useData();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  // Mais perto primeiro; fora do círculo e sem lugar no fim.
  const list = [...data.people].sort((a, b) => {
    const ra = stateAt(a);
    const rb = stateAt(b);
    return (ra ? RING_ORDER[ra.ring] : 4) - (rb ? RING_ORDER[rb.ring] : 4) || a.name.localeCompare(b.name, 'pt-BR');
  });
  const add = () => {
    const n = name.trim();
    if (!n) return;
    const existing = data.people.find((p) => p.name.trim().toLocaleLowerCase('pt-BR') === n.toLocaleLowerCase('pt-BR'));
    const p = existing ?? store.upsert('people', { name: n });
    if (!value.includes(p.id)) onChange([...value, p.id]);
    setName('');
    setAdding(false);
  };
  return (
    <div className="chips" role="group" aria-label="Pessoas">
      {list.map((p) => {
        const on = value.includes(p.id);
        return (
          <button key={p.id} className="chip" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== p.id) : [...value, p.id])}>
            {p.name}
          </button>
        );
      })}
      {adding ? (
        <span className="row" style={{ gap: 6 }}>
          <input className="input" style={{ width: 150, minHeight: 36 }} value={name} autoFocus maxLength={80} placeholder="Nome ou apelido" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} aria-label="Nome da pessoa" />
          <button className="btn sm" disabled={!name.trim()} onClick={add}>
            Acrescentar
          </button>
        </span>
      ) : (
        <button className="chip add" onClick={() => setAdding(true)}>
          <Plus size={14} /> pessoa
        </button>
      )}
    </div>
  );
}
