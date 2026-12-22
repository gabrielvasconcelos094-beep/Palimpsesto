/**
 * Pensamentos de morte e autolesão (1.14): registrar e acompanhar ao longo do tempo,
 * com cuidado. Ver docs/PESQUISA.md §11.
 *
 * - Descritivo: tipos de pensamento (inspirados nas distinções da C-SSRS), quanto durou,
 *   o contexto, o que ajudou. Sem pontuação, sem nível de risco, sem "você está seguro(a)".
 * - O apoio é SEMPRE o mesmo, em qualquer registro (não depende do conteúdo, para não
 *   virar uma classificação de risco disfarçada). Só quando a pessoa diz que se machucou
 *   aparece a orientação de cuidar do ferimento — é uma informação prática, não um nível.
 * - Visível onde a pessoa olha (1.16): no início, no Diário, no gráfico de humor e na pauta
 *   da próxima consulta — dá para desligar em Ajustes. Fora da busca, das sugestões e dos
 *   widgets; no PDF só se a pessoa escolher.
 */
import { useMemo, useState } from 'react';
import { CalendarClock, ChevronDown, ChevronRight, HeartHandshake, Pencil, Phone, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { goBack, navigate, useRoute } from '../../app/router';
import { store, useData } from '../../app/store';
import { toast } from '../../app/toast';
import { removeWithUndo } from '../../app/undo';
import { valenceLabel } from '../../domain/scales';
import { THOUGHT_DURATIONS, type HardThought, type ThoughtKind } from '../../domain/schema';
import { kindDates, sameDayMood, THOUGHT_DURATION_LABELS, THOUGHT_GROUPS, THOUGHT_LABELS, thoughtAgendaReconcile, thoughtAgendaUpdate, thoughtDatesMissingFromAgenda, thoughtsBetween, weeklyDays } from '../../domain/thoughts';
import { agendaFor, upcoming, whoWithArticle } from '../../domain/care';
import type { Appointment } from '../../domain/schema';
import { RecordMeta } from '../journal/MoodSheet';
import { ThoughtListRow } from './ThoughtListRow';
import { dayKey, plural } from '../../domain/util';
import { AutoText, Field, fmtDate, MONTHS, Page, Section, Toggle, useConfirm } from '../../ui/components';
import { ContextPicker, TagList, ValenceMark } from '../../ui/pickers';
import { nowWhen, WhenPicker, type When } from '../../ui/WhenPicker';
import { timeLabel } from '../journal/Journal';
import { MoodSheet } from '../journal/MoodSheet';

/** Apoio fixo: o mesmo texto para qualquer registro. */
export function CrisisSupport({ selfHarmAct = false }: { selfHarmAct?: boolean }) {
  return (
    <div className="card stack" style={{ gap: 10, borderLeft: '3px solid var(--danger)' }}>
      <p style={{ margin: 0 }}>
        <strong>Você não precisa atravessar isso sozinho(a).</strong> Se estiver difícil agora, fale com alguém.
      </p>
      <ul className="small" style={{ paddingLeft: 18, margin: 0, lineHeight: 1.7 }}>
        <li>
          <strong>CVV</strong>, 24 h e gratuito: ligue <a href="tel:188">188</a> ou converse em cvv.org.br.
        </li>
        <li>
          Em perigo agora: <a href="tel:192">192</a> (SAMU) ou uma UPA ou pronto-socorro.
        </li>
        <li>Conte para quem te acompanha — psicóloga, psiquiatra — e, se puder, para alguém de confiança.</li>
        {selfHarmAct && <li>Se você se machucou, cuide do ferimento e procure atendimento se ele for profundo, não parar de sangrar ou se você tomou algo: 192 ou UPA.</li>}
      </ul>
      <div className="row wrap" style={{ gap: 8 }}>
        <a className="btn primary sm" href="tel:188">
          <Phone size={14} /> Ligar para o CVV (188)
        </a>
        <button className="btn sm" onClick={() => navigate('/guia/plano')}>
          <ShieldCheck size={14} /> Meu plano de segurança
        </button>
      </div>
    </div>
  );
}

/** Entrada na aba Consultas, junto do plano de segurança. */
export function ThoughtsEntry() {
  const data = useData();
  const last = [...data.hardThoughts].sort((a, b) => b.at.localeCompare(a.at))[0];
  return (
    <button className="card row" onClick={() => navigate('/guia/pensamentos')}>
      <span className="ico-tile" aria-hidden>
        <HeartHandshake size={18} strokeWidth={1.8} />
      </span>
      <div className="grow">
        <div className="h3">Pensamentos de morte e autolesão</div>
        <div className="small muted">{last ? `Último registro em ${fmtDate(last.at.slice(0, 10), { withYear: true })}.` : 'Um lugar reservado para registrar e acompanhar, se e quando precisar.'}</div>
      </div>
      <ChevronRight className="chev" size={18} />
    </button>
  );
}

export function ThoughtsPage() {
  const route = useRoute();
  const id = route.parts[2];
  if (id) return <ThoughtEditor id={id} />;
  return <ThoughtsHome />;
}

function ThoughtsHome() {
  const data = useData();
  const list = useMemo(() => [...data.hardThoughts].sort((a, b) => b.at.localeCompare(a.at)), [data.hardThoughts]);
  const weeks = useMemo(() => weeklyDays(data.hardThoughts, new Date(), 12, data.preferences.weekStartsOn), [data.hardThoughts, data.preferences.weekStartsOn]);
  const byMonth = new Map<string, HardThought[]>();
  for (const x of list) byMonth.set(x.at.slice(0, 7), [...(byMonth.get(x.at.slice(0, 7)) ?? []), x]);
  return (
    <Page back="/guia?t=acompanhamento" noNav kicker="Cuidado" title="Pensamentos de morte e autolesão" ghost="cuidado">
      <div className="stack lg">
        <p className="small muted" style={{ margin: 0 }}>
          Para registrar quando aparecerem pensamentos sobre a morte, de não querer existir, de se matar ou de se machucar — e ver, com quem te acompanha, como eles vêm e vão. É um
          registro seu, não uma avaliação: o app não pontua nem diz se você está em risco. Aparece no início, no Diário, no gráfico e na pauta da consulta (dá para esconder em Ajustes); fica fora da busca e dos widgets.
        </p>
        <CrisisSupport />
        <button className="btn primary block" onClick={() => navigate('/guia/pensamentos/novo')}>
          <Plus size={16} /> Registrar agora
        </button>

        {list.length > 0 && (
          <Section title="Últimas 12 semanas" kicker="Em quantas datas houve registro">
            <WeeksChart weeks={weeks} />
            <p className="xs faint" style={{ margin: '8px 0 0' }}>
              Conta datas, não intensidade. Uma semana sem registro pode ser uma semana sem esses pensamentos — ou só sem registro.
            </p>
          </Section>
        )}

        {[...byMonth.entries()].map(([month, items]) => (
          <Section key={month} kicker={`${MONTHS[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`}>
            <div className="list">
              {items.map((x) => (
                <ThoughtRow key={x.id} x={x} />
              ))}
            </div>
          </Section>
        ))}
        {!list.length && <p className="small faint" style={{ margin: 0 }}>Nenhum registro ainda.</p>}
      </div>
    </Page>
  );
}

function WeeksChart({ weeks }: { weeks: ReturnType<typeof weeklyDays> }) {
  const label = weeks.map((w) => `semana de ${fmtDate(w.start, { short: true })}: ${plural(w.thoughtDays, 'data', 'datas')} com pensamentos, ${w.selfHarmDays} com autolesão`).join('; ');
  return (
    <div className="card tight">
      <div role="img" aria-label={label} style={{ display: 'grid', gridTemplateColumns: `repeat(${weeks.length}, 1fr)`, gap: 4, alignItems: 'end', height: 96 }}>
        {weeks.map((w) => (
          <div key={w.start} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 2, height: '100%' }}>
            {w.selfHarmDays > 0 && <div style={{ height: `${(w.selfHarmDays / 7) * 100}%`, background: 'var(--accent-ink)', borderRadius: 3 }} />}
            {w.thoughtDays > 0 && <div style={{ height: `${(w.thoughtDays / 7) * 100}%`, background: 'var(--comp1-ink)', opacity: 0.75, borderRadius: 3 }} />}
            {!w.thoughtDays && !w.selfHarmDays && <div style={{ height: 2, background: 'var(--line)', borderRadius: 1 }} />}
          </div>
        ))}
      </div>
      <div className="row between xs faint" style={{ marginTop: 6 }}>
        <span>{fmtDate(weeks[0].start, { short: true })}</span>
        <span>esta semana</span>
      </div>
      <div className="chart-legend" style={{ marginTop: 6 }}>
        <span>
          <span className="level-dot" style={{ background: 'var(--comp1-ink)' }} /> pensamentos (datas)
        </span>
        <span>
          <span className="level-dot" style={{ background: 'var(--accent-ink)' }} /> autolesão (datas)
        </span>
      </div>
    </div>
  );
}

function ThoughtRow({ x }: { x: HardThought }) {
  const data = useData();
  const mood = sameDayMood(data.moodEntries, x.at.slice(0, 10));
  const emo = new Map(data.emotions.map((e) => [e.id, e.label.toLowerCase()]));
  return (
    <button className="list-row" style={{ alignItems: 'flex-start' }} onClick={() => navigate(`/guia/pensamentos/${x.id}`)}>
      <div className="grow">
        <div className="xs faint">
          {fmtDate(x.at.slice(0, 10), { weekday: true })} · {timeLabel(x.at, x.timePrecision)}
          {x.duration ? ` · ${THOUGHT_DURATION_LABELS[x.duration].toLowerCase()}` : ''}
        </div>
        <div className="small" style={{ marginTop: 2 }}>
          {x.kinds.map((k) => THOUGHT_LABELS[k]).join(' · ')}
        </div>
        {x.helped.trim() && <div className="xs muted" style={{ marginTop: 2 }}>O que ajudou: {x.helped.trim()}</div>}
        {x.tags.length > 0 && (
          <div style={{ marginTop: 6 }}>
            <TagList tags={x.tags} />
          </div>
        )}
        {mood.records > 0 && mood.result !== null && (
          <div className="row xs muted" style={{ gap: 6, marginTop: 6 }}>
            <ValenceMark v={mood.result} size={16} />
            <span>
              Humor nesse dia: {valenceLabel(mood.result, data.preferences.valenceLabels).toLowerCase()}
              {mood.emotionIds.length ? ` · ${mood.emotionIds.map((id) => emo.get(id)).filter(Boolean).slice(0, 3).join(', ')}` : ''}
            </span>
          </div>
        )}
      </div>
      <ChevronRight className="chev" size={18} />
    </button>
  );
}

type Draft = When & Pick<HardThought, 'kinds' | 'duration' | 'tags' | 'helped' | 'note'>;

function ThoughtEditor({ id }: { id: string }) {
  const data = useData();
  const route = useRoute();
  const existing = id !== 'novo' ? data.hardThoughts.find((x) => x.id === id) : undefined;
  const { ask, node } = useConfirm();
  const [draft, setDraft] = useState<Draft>(() => {
    if (existing)
      return { at: existing.at, timePrecision: existing.timePrecision, kinds: existing.kinds, duration: existing.duration, tags: existing.tags, helped: existing.helped, note: existing.note };
    // Vindo do registro de humor (?de=humor&registro=id): mesmo momento e mesmo contexto.
    const mood = route.query.get('registro') ? data.moodEntries.find((m) => m.id === route.query.get('registro')) : undefined;
    return { ...(mood ? { at: mood.at, timePrecision: mood.timePrecision } : nowWhen()), kinds: [], duration: null, tags: mood ? [...mood.tags] : [], helped: '', note: '' };
  });
  const [toAgenda, setToAgenda] = useState(true);
  // Abrir um registro é consultar; editar pede um toque em "Editar" (1.17).
  const [editing, setEditing] = useState(!existing);
  const [saved, setSaved] = useState<HardThought | null>(null);
  const [moodOpen, setMoodOpen] = useState(false);
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const toggle = (k: ThoughtKind) => set({ kinds: draft.kinds.includes(k) ? draft.kinds.filter((x) => x !== k) : [...draft.kinds, k] });

  if (id !== 'novo' && !existing && !saved)
    return (
      <Page back="/guia/pensamentos" noNav title="Registro não encontrado">
        <span />
      </Page>
    );

  // Depois de salvar: o mesmo apoio de sempre, e só então a opção de voltar.
  if (saved)
    return (
      <Page back="/guia/pensamentos" noNav kicker="Registrado" title="Obrigado por registrar" ghost="cuidado">
        <div className="stack lg">
          <p className="small muted" style={{ margin: 0 }}>
            Ficou guardado só neste aparelho. Levar esses registros para quem te acompanha costuma ajudar a entender quando e por que esses pensamentos aparecem.
          </p>
          <CrisisSupport selfHarmAct={saved.kinds.includes('autolesao')} />
          <SavedNext saved={saved} onMood={() => setMoodOpen(true)} />
          {saved.helped.trim() && <AddToPlan text={saved.helped.trim()} />}
          <button className="btn block" onClick={() => navigate('/guia/pensamentos', { replace: true })}>
            Ver meus registros
          </button>
        </div>
        <MoodSheet open={moodOpen} onClose={() => setMoodOpen(false)} />
      </Page>
    );

  const remove = async () => {
    if (!existing) return;
    if (await ask({ title: 'Excluir este registro?', body: 'Dá para desfazer logo em seguida.', confirm: 'Excluir', danger: true })) {
      removeWithUndo('hardThoughts', existing.id, 'Registro excluído.');
      syncAgenda();
      goBack('/guia/pensamentos');
    }
  };

  if (existing && !editing)
    return (
      <Page
        back="/guia/pensamentos"
        noNav
        kicker="Pensamentos de morte e autolesão"
        title={fmtDate(existing.at.slice(0, 10), { weekday: true, withYear: true })}
        ghost="cuidado"
        actions={
          <>
            <button className="btn ghost sm" onClick={() => setEditing(true)}>
              <Pencil size={15} /> Editar
            </button>
            <button className="icon-btn" aria-label="Excluir registro" style={{ color: 'var(--danger)' }} onClick={remove}>
              <Trash2 size={19} />
            </button>
          </>
        }
      >
        <ThoughtView x={existing} />
        {node}
      </Page>
    );

  const save = () => {
    const x = store.upsert('hardThoughts', { ...existing, ...draft, helped: draft.helped.trim(), note: draft.note.trim() });
    if (existing && existing.at.slice(0, 10) !== x.at.slice(0, 10)) syncAgenda({ from: existing.at.slice(0, 10), to: x.at.slice(0, 10) });
    if (!existing && toAgenda) {
      const u = thoughtAgendaUpdate(store.getState().data.agenda, x.at.slice(0, 10));
      if (u.id) store.patch('agenda', u.id, { text: u.text, dates: u.dates });
      else store.upsert('agenda', { text: u.text, dates: u.dates, forWhom: 'ambos', source: 'thoughts' });
    }
    if (existing) {
      toast('Registro atualizado.');
      setEditing(false);
    } else {
      setSaved(x);
      // A confirmação fica no endereço do registro: "Registrar" de novo abre um formulário limpo.
      navigate(`/guia/pensamentos/${x.id}`, { replace: true });
    }
  };

  return (
    <Page
      back="/guia/pensamentos"
      noNav
      kicker="Pensamentos de morte e autolesão"
      title={existing ? 'Editar registro' : 'Registrar'}
      ghost="cuidado"
      actions={
        existing && (
          <button className="icon-btn" aria-label="Excluir registro" style={{ color: 'var(--danger)' }} onClick={remove}>
            <Trash2 size={19} />
          </button>
        )
      }
    >
      <div className="stack lg">
        <WhenPicker value={draft} onChange={(w) => set(w)} allowNow={!existing} />
        {THOUGHT_GROUPS.map((g) => (
          <Field key={g.title} label={g.title} optional={g.title !== 'Pensamentos'}>
            <div className="chips" role="group" aria-label={g.title}>
              {g.kinds.map((k) => (
                <button key={k} className="chip" aria-pressed={draft.kinds.includes(k)} onClick={() => toggle(k)}>
                  {THOUGHT_LABELS[k]}
                </button>
              ))}
            </div>
          </Field>
        ))}
        <Field label="Quanto tempo durou" optional>
          <div className="chips" role="group" aria-label="Duração">
            {THOUGHT_DURATIONS.map((d) => (
              <button key={d} className="chip" aria-pressed={draft.duration === d} onClick={() => set({ duration: draft.duration === d ? null : d })}>
                {THOUGHT_DURATION_LABELS[d]}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Contexto" optional help="O que estava acontecendo — os mesmos marcadores do registro de humor.">
          <ContextPicker value={draft.tags} onChange={(tags) => set({ tags })} />
        </Field>
        <Field label="O que ajudou ou o que você fez" optional help="Pode virar parte do seu plano de segurança.">
          <AutoText value={draft.helped} onChange={(helped) => set({ helped })} placeholder="Ex.: liguei para minha irmã; tomei um banho; saí de casa" minRows={2} />
        </Field>
        <Field label="Anotação" optional>
          <AutoText value={draft.note} onChange={(note) => set({ note })} placeholder="O que quiser lembrar ou levar para a consulta." minRows={2} />
        </Field>
        {!existing && (
          <Toggle
            label="Levar para a pauta da próxima consulta"
            help="Junta as datas num único assunto da pauta, para você não esquecer de contar. Sem o conteúdo — só as datas."
            checked={toAgenda}
            onChange={setToAgenda}
          />
        )}
        <button className="btn primary block" disabled={!draft.kinds.length} onClick={save}>
          {existing ? 'Salvar alterações' : 'Salvar'}
        </button>
        {existing && (
          <button
            className="btn ghost block"
            onClick={() => {
              setDraft({ at: existing.at, timePrecision: existing.timePrecision, kinds: existing.kinds, duration: existing.duration, tags: existing.tags, helped: existing.helped, note: existing.note });
              setEditing(false);
            }}
          >
            Cancelar
          </button>
        )}
        {!draft.kinds.length && <p className="xs faint" style={{ margin: 0 }}>Marque ao menos um dos itens acima.</p>}
        <CrisisSupport selfHarmAct={draft.kinds.includes('autolesao')} />
      </div>
      {node}
    </Page>
  );
}

/** A pauta acompanha os registros: datas sem registro saem; uma data mudada vai junto. */
function syncAgenda(moved?: { from: string; to: string }) {
  const d = store.getState().data;
  const r = thoughtAgendaReconcile(d.agenda, d.hardThoughts, moved);
  if (!r) return;
  if (r.remove) store.remove('agenda', r.id);
  else store.patch('agenda', r.id, { text: r.text, dates: r.dates });
}

/** Consulta de um registro, sem campos editáveis. */
function ThoughtView({ x }: { x: HardThought }) {
  const data = useData();
  const mood = sameDayMood(data.moodEntries, x.at.slice(0, 10));
  const emo = new Map(data.emotions.map((e) => [e.id, e.label.toLowerCase()]));
  const inAgenda = data.agenda.find((a) => a.source === 'thoughts' && a.dates.includes(x.at.slice(0, 10)));
  return (
    <div className="stack lg">
      <dl className="view-fields">
        <div>
          <dt>Quando</dt>
          <dd>
            {timeLabel(x.at, x.timePrecision)}
            {x.duration ? ` · durou ${THOUGHT_DURATION_LABELS[x.duration].toLowerCase()}` : ''}
          </dd>
        </div>
        <div>
          <dt>O que veio</dt>
          <dd>
            <ul className="plain-list">
              {x.kinds.map((k) => (
                <li key={k}>{THOUGHT_LABELS[k]}</li>
              ))}
            </ul>
          </dd>
        </div>
        {x.tags.length > 0 && (
          <div>
            <dt>Contexto</dt>
            <dd>
              <TagList tags={x.tags} />
            </dd>
          </div>
        )}
        {x.helped.trim() && (
          <div>
            <dt>O que ajudou ou o que você fez</dt>
            <dd style={{ whiteSpace: 'pre-wrap' }}>{x.helped}</dd>
          </div>
        )}
        {x.note.trim() && (
          <div>
            <dt>Anotação</dt>
            <dd style={{ whiteSpace: 'pre-wrap' }}>{x.note}</dd>
          </div>
        )}
        {mood.records > 0 && mood.result !== null && (
          <div>
            <dt>Humor nesse dia</dt>
            <dd className="row" style={{ gap: 6 }}>
              <ValenceMark v={mood.result} size={18} />
              {valenceLabel(mood.result, data.preferences.valenceLabels)}
              {mood.emotionIds.length ? ` · ${mood.emotionIds.map((id) => emo.get(id)).filter(Boolean).slice(0, 3).join(', ')}` : ''}
            </dd>
          </div>
        )}
        {inAgenda && (
          <div>
            <dt>Pauta</dt>
            <dd>{inAgenda.doneAt ? `Conversado na consulta (${fmtDate(inAgenda.doneAt, { short: true })}).` : 'Na pauta da próxima consulta.'}</dd>
          </div>
        )}
      </dl>
      <RecordMeta createdAt={x.createdAt} updatedAt={x.updatedAt} at={x.at} />
      <CrisisSupport selfHarmAct={x.kinds.includes('autolesao')} />
    </div>
  );
}

/**
 * Na consulta (Antes e Durante): os registros do período, lidos diretamente dos dados — não
 * de uma cópia. Fechado por padrão (a tela pode estar à vista de outra pessoa); abre com um
 * toque. Mostra o que ficou fora da pauta e permite acrescentar.
 */
export function SessionThoughts({ a, from, to }: { a: Appointment; from: string; to: string }) {
  const data = useData();
  const [open, setOpen] = useState(false);
  const list = useMemo(() => thoughtsBetween(data.hardThoughts, from, to), [data.hardThoughts, from, to]);
  if (!list.length) return null;
  const dates = new Set(list.map((x) => x.at.slice(0, 10))).size;
  const missing = thoughtDatesMissingFromAgenda(data.agenda, data.hardThoughts, from, to);
  const openItem = data.agenda.find((x) => x.source === 'thoughts' && !x.doneAt);
  const visibleHere = !!openItem && agendaFor([openItem], a).length > 0;
  const addMissing = () => {
    let agenda = store.getState().data.agenda;
    for (const d of missing) {
      const u = thoughtAgendaUpdate(agenda, d);
      if (u.id) store.patch('agenda', u.id, { text: u.text, dates: u.dates });
      else store.upsert('agenda', { text: u.text, dates: u.dates, forWhom: 'ambos', source: 'thoughts' });
      agenda = store.getState().data.agenda;
    }
    toast(`Acrescentado à pauta (${missing.length} ${missing.length === 1 ? 'data' : 'datas'}).`);
  };
  return (
    <div className="card tight stack" style={{ gap: 10, boxShadow: 'inset 3px 0 0 var(--danger)' }}>
      <button
        className="row between"
        style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer' }}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          <span className="small" style={{ fontWeight: 600, display: 'block' }}>
            Pensamentos de morte ou autolesão no período
          </span>
          <span className="xs muted">
            {dates} {dates === 1 ? 'data' : 'datas'}, {list.length} {list.length === 1 ? 'registro' : 'registros'} · {open ? 'toque para fechar' : 'toque para ver'}
          </span>
        </span>
        <ChevronDown size={16} style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .2s', flex: 'none' }} />
      </button>
      {open && (
        <>
          <ul className="plain-list xs muted" aria-label="Em quantas datas, por tipo">
            {kindDates(list).map(({ kind, dates: n }) => (
              <li key={kind}>
                {THOUGHT_LABELS[kind]}: {n} {n === 1 ? 'data' : 'datas'}
              </li>
            ))}
          </ul>
          <div className="list">
            {[...list].reverse().map((x) => (
              <ThoughtListRow key={x.id} x={x} withDate />
            ))}
          </div>
        </>
      )}
      {missing.length > 0 ? (
        <div className="row wrap" style={{ gap: 8 }}>
          <span className="xs muted grow">
            {missing.length === dates ? 'Ainda não está na pauta.' : `${missing.length} ${missing.length === 1 ? 'data ainda não está' : 'datas ainda não estão'} na pauta.`}
          </span>
          <button className="btn sm" onClick={addMissing}>
            <Plus size={14} /> Pôr na pauta
          </button>
        </div>
      ) : (
        visibleHere && <span className="xs muted">Está na pauta desta consulta.</span>
      )}
    </div>
  );
}

/**
 * Depois de salvar: o humor de agora (o último registro do dia pode ser de antes destes
 * pensamentos — o app não muda nem cria um humor sozinho) e onde o registro foi parar.
 */
function SavedNext({ saved, onMood }: { saved: HardThought; onMood: () => void }) {
  const data = useData();
  const day = saved.at.slice(0, 10);
  const today = day === dayKey(new Date());
  const after = data.moodEntries.some((m) => m.at.slice(0, 10) === day && m.at >= saved.at);
  const inAgenda = data.agenda.find((a) => a.source === 'thoughts' && !a.doneAt && a.dates.includes(day));
  const next = upcoming(data.appointments)[0];
  return (
    <div className="stack" style={{ gap: 10 }}>
      {today && !after && (
        <div className="card tight row" style={{ gap: 10 }}>
          <div className="grow small">Quer registrar também como você está agora? O humor fica do jeito que você escolher — o app não marca nada sozinho.</div>
          <button className="btn sm primary" onClick={onMood}>
            Como estou
          </button>
        </div>
      )}
      {inAgenda && (
        <button className="card tight row" style={{ gap: 10, textAlign: 'left' }} onClick={() => navigate(next ? `/guia/consulta/${next.id}` : '/guia?t=acompanhamento')}>
          <CalendarClock size={18} aria-hidden />
          <div className="grow small">
            Está na pauta {next ? `da consulta ${next.forWhom === 'outro' ? '' : `com ${whoWithArticle(next.forWhom, next.professionalGender)} `}de ${fmtDate(next.date)}` : 'da próxima consulta'}
            {inAgenda.dates.length > 1 ? `, com ${inAgenda.dates.length} datas` : ''}.
          </div>
          <ChevronRight className="chev" size={18} />
        </button>
      )}
    </div>
  );
}

/** Leva "o que ajudou" para o passo 2 do plano de segurança (o que posso fazer sozinho). */
function AddToPlan({ text }: { text: string }) {
  const data = useData();
  const plan = data.safetyPlans[0];
  const already = !!plan?.copingAlone.some((l) => l.trim().toLowerCase() === text.toLowerCase());
  const [done, setDone] = useState(already);
  if (done) return <p className="xs muted" style={{ margin: 0 }}>“{text}” está no seu plano de segurança.</p>;
  return (
    <div className="card tight row" style={{ gap: 10 }}>
      <div className="grow small">
        Levar “{text}” para o seu plano de segurança, em “o que posso fazer sozinho(a)”?
      </div>
      <button
        className="btn sm"
        onClick={() => {
          if (plan) store.patch('safetyPlans', plan.id, { copingAlone: [...plan.copingAlone, text].slice(0, 30) });
          else store.upsert('safetyPlans', { copingAlone: [text] });
          setDone(true);
          toast('Acrescentado ao plano de segurança.');
        }}
      >
        Acrescentar
      </button>
    </div>
  );
}

