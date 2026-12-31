import { useRef, useState } from 'react';
import { Link2, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { goBack, navigate, useRoute } from '../../app/router';
import { store, useData } from '../../app/store';
import { removeWithUndo } from '../../app/undo';
import { KIND_LABELS, OUTCOME_LABELS, OUTCOME_ORDER } from '../../domain/scales';
import type { Experience, Outcome, RepertoireKind } from '../../domain/schema';
import { AutoText, Field, Page, Section, Sheet, useConfirm } from '../../ui/components';
import { describeWhen, nowWhen, WhenPicker } from '../../ui/WhenPicker';
import { composeAt } from '../../domain/util';
import { RecordMeta } from './MoodSheet';
import { EmotionPicker, TagInput, TagList, ValenceMark, ValencePicker } from '../../ui/pickers';
import { valenceLabel } from '../../domain/scales';
import { PeopleField, PersonPicker } from '../map/PersonPicker';
import { useAutosave } from '../../ui/useAutosave';
import { PercentSlider } from '../../ui/PercentSlider';
import { DISTORTION_LABELS } from '../../domain/scales';
import { DISTORTIONS } from '../../domain/schema';
import { ChevronDown } from 'lucide-react';

type Draft = Omit<Experience, 'id' | 'createdAt' | 'updatedAt'>;

const fields: Array<[keyof Draft, string, string]> = [
  ['whatIDid', 'O que você fez diante da situação?', 'Reações, escolhas, gestos…'],
  ['whatHelped', 'O que ajudou?', ''],
  ['whatWorsened', 'O que piorou?', ''],
];

export function ExperienceEditor() {
  const route = useRoute();
  const data = useData();
  const paramId = route.parts[2];
  const isNew = paramId === 'nova';
  const existing = !isNew ? data.experiences.find((x) => x.id === paramId) : undefined;
  const [draft, setDraft] = useState<Draft>(() =>
    existing
      ? { ...existing }
      : {
          ...(route.query.get('dia') ? { at: composeAt(route.query.get('dia')!, '12:00'), timePrecision: 'day' as const } : nowWhen()),
          title: '',
          whatHappened: '',
          feelingBefore: null,
          emotionIds: [],
          personIds: [],
          whatIDid: '',
          whatHelped: '',
          whatWorsened: '',
          feelingAfter: null,
          howIFeltAfter: '',
          learned: '',
          tags: [],
          situationId: route.query.get('situacao'),
          intensityBefore: null,
          thoughts: '',
          beliefBefore: null,
          distortions: [],
          evidenceFor: '',
          evidenceAgainst: '',
          alternativeThought: '',
          beliefAfter: null,
          intensityAfter: null,
        },
  );
  const [linkOpen, setLinkOpen] = useState(false);
  // Abrir uma experiência é reler; editar pede "Editar" (1.17). Uma nova já começa editando.
  const [editing, setEditing] = useState(isNew);
  const startedNew = useRef(isNew);
  const { ask, node } = useConfirm();
  const meaningful = (d: Draft) =>
    !!(d.title.trim() || d.whatHappened.trim() || d.learned.trim() || d.whatHelped.trim() || d.whatIDid.trim() || d.thoughts.trim() || d.feelingBefore !== null || d.emotionIds.length);
  const auto = useAutosave('experiences', draft, {
    initialId: existing?.id ?? null,
    meaningful,
    onCreated: (id) => navigate(`/diario/experiencia/${id}`, { replace: true }),
  });
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  if (!isNew && !existing && !auto.id.current) {
    return (
      <Page back="/diario" title="Experiência não encontrada" noNav>
        <p className="muted">Ela pode ter sido excluída.</p>
      </Page>
    );
  }

  const expId = auto.id.current;
  const uses = expId ? data.uses.filter((u) => u.experienceId === expId) : [];
  const situation = draft.situationId ? data.situations.find((s) => s.id === draft.situationId) : undefined;

  const ensureId = () => {
    if (auto.id.current) return auto.id.current;
    const saved = store.upsert('experiences', { ...draft, title: draft.title || 'Experiência' });
    auto.id.current = saved.id;
    navigate(`/diario/experiencia/${saved.id}`, { replace: true });
    return saved.id;
  };

  const link = (itemId: string) => {
    const id = ensureId();
    if (data.uses.some((u) => u.experienceId === id && u.itemId === itemId)) return;
    store.upsert('uses', { itemId, at: draft.at, outcome: 'unknown', tags: draft.tags, note: '', experienceId: id });
  };

  const remove = async () => {
    const ok = await ask({
      title: 'Excluir esta experiência?',
      body: 'O registro e as avaliações de estratégias feitas nele serão removidos.',
      confirm: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    auto.cancel();
    if (auto.id.current) removeWithUndo('experiences', auto.id.current, 'Experiência excluída.');
    goBack('/diario');
  };

  if (existing && !editing)
    return (
      <Page
        back="/diario"
        noNav
        kicker={describeWhen(existing).replace(/^./, (c) => c.toUpperCase())}
        title={existing.title || 'Experiência'}
        ghost="vivido"
        actions={
          <>
            <button className="btn ghost sm" onClick={() => setEditing(true)}>
              <Pencil size={15} /> Editar
            </button>
            <button className="icon-btn" aria-label="Excluir" onClick={remove} style={{ color: 'var(--danger)' }}>
              <Trash2 size={20} />
            </button>
          </>
        }
      >
        <ExperienceView x={existing} />
        {node}
      </Page>
    );

  return (
    <Page
      back="/diario"
      noNav
      kicker={describeWhen(draft).replace(/^./, (c) => c.toUpperCase())}
      title={isNew && !expId ? 'Nova experiência' : draft.title || 'Experiência'}
      ghost="vivido"
      actions={
        expId && (
          <button className="icon-btn" aria-label="Excluir" onClick={remove} style={{ color: 'var(--danger)' }}>
            <Trash2 size={20} />
          </button>
        )
      }
    >
      <div className="stack lg">
        {situation && (
          <div className="notice calm">
            Parte da situação <strong>{situation.title}</strong>.
          </div>
        )}
        <Field label="Título" optional>
          <input className="input" value={draft.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} placeholder="Um nome curto para lembrar" />
        </Field>
        <Field label="O que aconteceu?" optional>
          <AutoText writing value={draft.whatHappened} onChange={(whatHappened) => set({ whatHappened })} placeholder="Conte do seu jeito…" />
        </Field>
        <WhenPicker value={draft} onChange={(w) => set(w)} allowNow={!existing && !route.query.get('dia')} />
        <Field label="Como você estava se sentindo?" optional>
          <ValencePicker value={draft.feelingBefore} onChange={(feelingBefore) => set({ feelingBefore: draft.feelingBefore === feelingBefore ? null : feelingBefore })} />
        </Field>
        <Field label="Emoções que apareceram" optional>
          <EmotionPicker value={draft.emotionIds} onChange={(emotionIds) => set({ emotionIds })} />
          <div style={{ marginTop: 10 }}>
            <PercentSlider label="Intensidade da emoção mais forte" low="fraca" high="a mais forte possível" value={draft.intensityBefore} onChange={(intensityBefore) => set({ intensityBefore })} />
          </div>
        </Field>
        <ThoughtRecord draft={draft} set={set} />
        {fields.map(([k, label, ph]) => (
          <Field key={k} label={label} optional>
            <AutoText value={draft[k] as string} onChange={(v) => set({ [k]: v })} placeholder={ph} minRows={2} />
          </Field>
        ))}

        <Section kicker="Do seu repertório" className="">
          <p className="small muted" style={{ marginTop: -4 }}>
            Vincule o que você usou ou viveu e diga como funcionou <em>nesta</em> situação.
          </p>
          {uses.length > 0 && (
            <div className="list" style={{ marginBottom: 10 }}>
              {uses.map((u) => {
                const item = data.repertoire.find((i) => i.id === u.itemId);
                return (
                  <div key={u.id} className="list-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <div className="row between">
                      <strong>{item?.name}</strong>
                      <button className="btn danger-ghost sm" onClick={() => store.remove('uses', u.id)}>
                        Desvincular
                      </button>
                    </div>
                    <select
                      className="select"
                      value={u.outcome}
                      aria-label={`Como funcionou: ${item?.name}`}
                      onChange={(e) => store.patch('uses', u.id, { outcome: e.target.value as Outcome })}
                    >
                      {OUTCOME_ORDER.map((o) => (
                        <option key={o} value={o}>
                          {OUTCOME_LABELS[o]}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          )}
          <button className="btn secondary" onClick={() => setLinkOpen(true)}>
            <Link2 size={16} /> Vincular do repertório
          </button>
        </Section>

        <Field label="Como você se sentiu depois?" optional>
          <ValencePicker value={draft.feelingAfter} onChange={(feelingAfter) => set({ feelingAfter: draft.feelingAfter === feelingAfter ? null : feelingAfter })} />
          {draft.intensityBefore != null && (
            <div style={{ margin: '10px 0' }}>
              <PercentSlider label="Intensidade daquela emoção agora" low="fraca" high="a mais forte possível" value={draft.intensityAfter} onChange={(intensityAfter) => set({ intensityAfter })} />
            </div>
          )}
          <AutoText value={draft.howIFeltAfter} onChange={(howIFeltAfter) => set({ howIFeltAfter })} placeholder="Em palavras, se quiser" minRows={2} />
        </Field>
        <Field label="O que você aprendeu com essa experiência?" optional>
          <AutoText writing value={draft.learned} onChange={(learned) => set({ learned })} placeholder="Algo que vale guardar…" />
        </Field>
        {draft.learned.trim().length > 3 && (
          <button
            className="btn secondary"
            onClick={() => {
              const id = ensureId();
              navigate(`/mapa/descoberta/nova?de=${id}`);
            }}
          >
            <Sparkles size={16} /> Transformar o aprendizado em descoberta
          </button>
        )}
        <Field label="Pessoas" optional help="Quem fez parte. Os nomes ficam só aqui e no Círculo das Relações.">
          <PersonPicker value={draft.personIds} onChange={(personIds) => set({ personIds })} />
        </Field>
        <Field label="Marcadores" optional help="Ajudam a reencontrar esta experiência em situações parecidas.">
          <TagInput value={draft.tags} onChange={(tags) => set({ tags })} />
        </Field>
        {existing && <RecordMeta createdAt={existing.createdAt} updatedAt={existing.updatedAt} at={existing.at} />}
        <p className="xs faint">{auto.savedAt || expId ? 'Salvo automaticamente.' : 'Será salvo automaticamente assim que tiver conteúdo.'}</p>
        <button className="btn primary block" onClick={() => (startedNew.current ? goBack('/diario') : (auto.saveNow(), setEditing(false)))}>
          Concluir
        </button>
      </div>
      <LinkSheet open={linkOpen} onClose={() => setLinkOpen(false)} onPick={(id) => link(id)} excluded={uses.map((u) => u.itemId)} />
      {node}
    </Page>
  );
}

export function LinkSheet(props: { open: boolean; onClose: () => void; onPick: (itemId: string) => void; excluded: string[] }) {
  const data = useData();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<RepertoireKind>('strategy');
  const groups: RepertoireKind[] = ['strategy', 'resource', 'drain'];
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Vincular do repertório">
      <div className="stack lg">
        {groups.map((k) => {
          const list = data.repertoire.filter((i) => i.kind === k && !i.archived && !props.excluded.includes(i.id));
          if (!list.length) return null;
          return (
            <div key={k}>
              <p className="kicker">{KIND_LABELS[k].plural}</p>
              <div className="chips">
                {list.map((i) => (
                  <button
                    key={i.id}
                    className="chip"
                    onClick={() => {
                      props.onPick(i.id);
                      props.onClose();
                    }}
                  >
                    {i.name}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
        <div className="card dashed stack">
          <p className="label" style={{ margin: 0 }}>
            Criar novo item
          </p>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Caminhar sem destino" maxLength={200} />
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value as RepertoireKind)}>
            <option value="strategy">Estratégia</option>
            <option value="resource">Algo que me faz bem</option>
            <option value="drain">Algo que me desgasta</option>
          </select>
          <button
            className="btn primary"
            disabled={!name.trim()}
            onClick={() => {
              const it = store.upsert('repertoire', { kind, name: name.trim() });
              props.onPick(it.id);
              setName('');
              props.onClose();
            }}
          >
            <Plus size={16} /> Criar e vincular
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/**
 * Registro de Pensamentos, adaptado do RPD (Registro de Pensamentos Disfuncionais,
 * Beck): o que passou pela cabeça, quanto você acreditou, armadilhas de pensamento
 * e — se quiser — examinar o pensamento e construir um mais equilibrado.
 * Tudo opcional; não substitui o trabalho feito com a(o) psicóloga(o).
 */
function ThoughtRecord({ draft, set }: { draft: Draft; set: (p: Partial<Draft>) => void }) {
  const examined = !!(draft.evidenceFor || draft.evidenceAgainst || draft.alternativeThought || draft.beliefAfter != null);
  const [open, setOpen] = useState(examined);
  const [showTraps, setShowTraps] = useState(draft.distortions.length > 0);
  return (
    <div className="card stack lg" style={{ borderLeft: '3px solid var(--comp1-ink)' }}>
      <div>
        <p className="kicker" style={{ margin: 0 }}>
          Registro de pensamentos
        </p>
        <p className="xs muted" style={{ margin: '2px 0 0' }}>
          Adaptado do RPD, usado na terapia cognitivo-comportamental. Opcional.
        </p>
      </div>
      <Field label="O que passou pela sua cabeça?" optional help="Pensamentos ou imagens que vieram no momento, do jeito que vieram. Ex.: “vão achar que sou incompetente”.">
        <AutoText value={draft.thoughts} onChange={(thoughts) => set({ thoughts })} placeholder="Pensei que…" minRows={2} />
      </Field>
      {draft.thoughts.trim() && (
        <>
          <PercentSlider label="Quanto você acreditou nesse pensamento?" value={draft.beliefBefore} onChange={(beliefBefore) => set({ beliefBefore })} />
          <div className="stack" style={{ gap: 6 }}>
            <button className="btn ghost sm" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => setShowTraps(!showTraps)} aria-expanded={showTraps}>
              <ChevronDown size={14} style={{ transform: showTraps ? 'rotate(180deg)' : undefined }} /> Reconhece alguma armadilha de pensamento?
              {draft.distortions.length ? ` (${draft.distortions.length})` : ''}
            </button>
            {showTraps && (
              <div className="trap-list" role="group" aria-label="Armadilhas de pensamento">
                {DISTORTIONS.map((d) => {
                  const on = draft.distortions.includes(d);
                  return (
                    <button key={d} aria-pressed={on} onClick={() => set({ distortions: on ? draft.distortions.filter((x) => x !== d) : [...draft.distortions, d] })}>
                      <strong>{DISTORTION_LABELS[d].label}</strong>
                      <span>{DISTORTION_LABELS[d].hint}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <button className="btn secondary sm" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(!open)} aria-expanded={open}>
            <ChevronDown size={14} style={{ transform: open ? 'rotate(180deg)' : undefined }} /> Examinar o pensamento
          </button>
          {open && (
            <div className="stack lg">
              <Field label="O que apoia esse pensamento?" optional help="Fatos, não impressões.">
                <AutoText value={draft.evidenceFor} onChange={(evidenceFor) => set({ evidenceFor })} minRows={2} />
              </Field>
              <Field label="O que não combina com ele?" optional help="Outros fatos, outras vezes em que foi diferente, o que você diria a um amigo.">
                <AutoText value={draft.evidenceAgainst} onChange={(evidenceAgainst) => set({ evidenceAgainst })} minRows={2} />
              </Field>
              <Field label="Um pensamento mais equilibrado" optional help="Não precisa ser positivo — só mais justo com os fatos.">
                <AutoText value={draft.alternativeThought} onChange={(alternativeThought) => set({ alternativeThought })} minRows={2} />
              </Field>
              <PercentSlider label="Agora, quanto acredita no pensamento original?" value={draft.beliefAfter} onChange={(beliefAfter) => set({ beliefAfter })} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Releitura de uma experiência: só o que foi escrito, na ordem do formulário. */
function ExperienceView({ x }: { x: Experience }) {
  const data = useData();
  const labels = data.preferences.valenceLabels;
  const emo = new Map(data.emotions.map((e) => [e.id, e.label]));
  const uses = data.uses.filter((u) => u.experienceId === x.id);
  const situation = x.situationId ? data.situations.find((s) => s.id === x.situationId) : undefined;
  const text = (label: string, v: string) =>
    v.trim() ? (
      <div>
        <dt>{label}</dt>
        <dd style={{ whiteSpace: 'pre-wrap' }}>{v}</dd>
      </div>
    ) : null;
  const feeling = (label: string, v: number | null, pct: number | null) =>
    v != null || pct != null ? (
      <div>
        <dt>{label}</dt>
        <dd className="row" style={{ gap: 8 }}>
          {v != null && <ValenceMark v={v} size={20} />}
          {v != null ? valenceLabel(v, labels) : ''}
          {pct != null ? `${v != null ? ' · ' : ''}intensidade ${pct}%` : ''}
        </dd>
      </div>
    ) : null;
  const examined = x.thoughts.trim() || x.evidenceFor.trim() || x.evidenceAgainst.trim() || x.alternativeThought.trim();
  return (
    <div className="stack lg">
      {situation && (
        <button className="notice calm" style={{ textAlign: 'left' }} onClick={() => navigate(`/guia/situacao/${situation.id}`)}>
          Parte da situação <strong>{situation.title}</strong>.
        </button>
      )}
      <dl className="view-fields">
        {text('O que aconteceu', x.whatHappened)}
        {feeling('Como estava antes', x.feelingBefore, x.intensityBefore)}
        {x.emotionIds.length > 0 && (
          <div>
            <dt>Emoções</dt>
            <dd>{x.emotionIds.map((id) => emo.get(id)).filter(Boolean).join(', ')}</dd>
          </div>
        )}
      </dl>
      {examined && (
        <div className="card stack" style={{ borderLeft: '3px solid var(--comp1-ink)' }}>
          <p className="kicker" style={{ margin: 0 }}>
            Registro de pensamentos
          </p>
          <dl className="view-fields">
            {text(`O que passou pela cabeça${x.beliefBefore != null ? ` (acreditei ${x.beliefBefore}%)` : ''}`, x.thoughts)}
            {x.distortions.length > 0 && (
              <div>
                <dt>Armadilhas de pensamento</dt>
                <dd>{x.distortions.map((d) => DISTORTION_LABELS[d].label).join(', ')}</dd>
              </div>
            )}
            {text('O que apoia', x.evidenceFor)}
            {text('O que não combina', x.evidenceAgainst)}
            {text('Pensamento mais equilibrado', x.alternativeThought)}
            {x.beliefAfter != null && (
              <div>
                <dt>Depois, quanto acreditei no pensamento original</dt>
                <dd>{x.beliefAfter}%</dd>
              </div>
            )}
          </dl>
        </div>
      )}
      <dl className="view-fields">
        {text('O que fiz', x.whatIDid)}
        {text('O que ajudou', x.whatHelped)}
        {text('O que piorou', x.whatWorsened)}
        {uses.length > 0 && (
          <div>
            <dt>Do repertório</dt>
            <dd>
              <ul className="plain-list">
                {uses.map((u) => (
                  <li key={u.id}>
                    {data.repertoire.find((i) => i.id === u.itemId)?.name} — {OUTCOME_LABELS[u.outcome].toLowerCase()}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
        {feeling('Como fiquei depois', x.feelingAfter, x.intensityAfter)}
        {text('Em palavras', x.howIFeltAfter)}
        {text('O que aprendi', x.learned)}
        <PeopleField ids={x.personIds} />
        {x.tags.length > 0 && (
          <div>
            <dt>Marcadores</dt>
            <dd>
              <TagList tags={x.tags} />
            </dd>
          </div>
        )}
      </dl>
      {x.learned.trim().length > 3 && (
        <button className="btn secondary" style={{ alignSelf: 'flex-start' }} onClick={() => navigate(`/mapa/descoberta/nova?de=${x.id}`)}>
          <Sparkles size={16} /> Transformar o aprendizado em descoberta
        </button>
      )}
      <RecordMeta createdAt={x.createdAt} updatedAt={x.updatedAt} at={x.at} />
    </div>
  );
}
