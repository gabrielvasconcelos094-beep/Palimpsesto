import { useEffect, useState } from 'react';
import { ChevronDown, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { navigate } from '../../app/router';
import { store, useData } from '../../app/store';
import { removeWithUndo } from '../../app/undo';
import { toast } from '../../app/toast';
import type { IndicatorKey, MoodEntry } from '../../domain/schema';
import { energyLabel, INDICATORS, SLEEP_QUALITY, valenceLabel } from '../../domain/scales';
import { composeAt, dayKey } from '../../domain/util';
import { Field, AutoText, Sheet, fmtDate, useConfirm } from '../../ui/components';
import { ActivityPicker, ContextPicker, EmotionPicker, EnergyBars, EnergyPicker, LevelPicker, TagList, ValenceMark, ValencePicker } from '../../ui/pickers';
import { timeLabel } from './Journal';
import { PersonPicker } from '../map/PersonPicker';
import { nowWhen, WhenPicker } from '../../ui/WhenPicker';
import { nightLabel, sleepOf, SleepFields, type SleepValue } from '../../ui/SleepFields';

type Draft = Omit<MoodEntry, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };

const blank = (valence: number | null, day?: string | null): Draft => ({
  ...(day && day !== dayKey(new Date()) ? { at: composeAt(day, '12:00'), timePrecision: 'day' as const } : nowWhen()),
  valence: (valence ?? 0) as number,
  energy: null,
  emotionIds: [],
  indicators: {},
  tags: [],
  itemIds: [],
  personIds: [],
  note: '',
});

/** "Registrado em 25 nov, às 10:12 · alterado em …" — distingue quando aconteceu de quando foi escrito. */
export function RecordMeta({ createdAt, updatedAt, at }: { createdAt: string; updatedAt: string; at: string }) {
  const created = new Date(createdAt);
  const retro = dayKey(created) > at.slice(0, 10);
  const hm = (d: Date) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return (
    <p className="xs faint" style={{ margin: 0 }}>
      {retro ? 'Registro retroativo · ' : ''}Escrito em {fmtDate(createdAt, { withYear: true })}, {hm(created)}
      {updatedAt.slice(0, 16) !== createdAt.slice(0, 16) && ` · alterado em ${fmtDate(updatedAt, { withYear: true })}, ${hm(new Date(updatedAt))}`}
    </p>
  );
}

/**
 * Registro de humor. Só a valência é necessária: um toque e "Salvar".
 * Quando aconteceu fica visível (agora, hoje, ontem, outra data); todo o resto
 * é aprofundamento opcional.
 */
export function MoodSheet(props: { open: boolean; onClose: () => void; initialValence?: number | null; entryId?: string | null; initialDay?: string | null }) {
  const data = useData();
  const prefs = data.preferences;
  const existing = props.entryId ? data.moodEntries.find((m) => m.id === props.entryId) : undefined;
  const [draft, setDraft] = useState<Draft>(() => (existing ? { ...existing } : blank(props.initialValence ?? null, props.initialDay)));
  const [picked, setPicked] = useState<boolean>(!!existing || props.initialValence != null);
  const [more, setMore] = useState(false);
  // "Também tive pensamentos de morte…": ao salvar, abre esse registro com o mesmo momento.
  const [thoughts, setThoughts] = useState(false);
  const [pickerKey, setPickerKey] = useState(0);
  // Abrir um registro existente é consultar; editar pede "Editar" (1.17). Fechar a leitura não muda nada.
  const [editing, setEditing] = useState(!existing);
  // Sono: a noite da DATA do registro (uma por data), não um campo do registro.
  const [sleep, setSleep] = useState<SleepValue>(() => sleepOf(undefined));
  const [sleepTouched, setSleepTouched] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const sleepDate = draft.at.slice(0, 10);
  useEffect(() => {
    if (!props.open) return;
    setSleep(sleepOf(store.getState().data.sleepLogs.find((s) => s.date === sleepDate)));
    setSleepTouched(false);
  }, [props.open, sleepDate]);
  const { ask, node } = useConfirm();

  useEffect(() => {
    if (!props.open) return;
    const ex = props.entryId ? store.get('moodEntries', props.entryId) : undefined;
    setDraft(ex ? { ...ex } : blank(props.initialValence ?? null, props.initialDay));
    setPicked(!!ex || props.initialValence != null);
    setMore(!!ex && Object.keys(ex.indicators).length > 0);
    setSleepOpen(false);
    setThoughts(false);
    setEditing(!ex);
    setPickerKey((k) => k + 1);
  }, [props.open, props.entryId, props.initialValence, props.initialDay]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const save = () => {
    const saved = store.upsert('moodEntries', draft as MoodEntry);
    if (sleepTouched) store.setSleep(sleepDate, sleep);
    if (existing) setEditing(false);
    else props.onClose();
    if (thoughts) navigate(`/guia/pensamentos/novo?registro=${saved.id}`);
    else toast(existing ? 'Registro atualizado.' : 'Registrado.');
  };
  const remove = async () => {
    if (!existing) return;
    const ok = await ask({ title: 'Excluir este registro?', body: 'Ele será removido definitivamente.', confirm: 'Excluir', danger: true });
    if (!ok) return;
    removeWithUndo('moodEntries', existing.id, 'Registro excluído.');
    props.onClose();
  };
  const retro = draft.at.slice(0, 10) !== dayKey(new Date()) || draft.timePrecision !== 'exact';
  const linkedDiscoveries = existing ? data.discoveries.filter((d) => d.moodEntryIds.includes(existing.id)) : [];

  if (existing && !editing)
    return (
      <Sheet open={props.open} onClose={props.onClose} title="Registro de humor">
        <MoodView m={existing} />
        <div className="stack" style={{ gap: 6, marginTop: 16 }}>
          {linkedDiscoveries.map((d) => (
            <p key={d.id} className="xs" style={{ margin: 0 }}>
              Sustenta a descoberta “{d.title}”
            </p>
          ))}
          <button
            className="btn ghost sm"
            style={{ alignSelf: 'flex-start', paddingLeft: 0 }}
            onClick={() => {
              props.onClose();
              navigate(`/mapa/descoberta/nova?registro=${existing.id}`);
            }}
          >
            <Sparkles size={14} /> Anotar uma descoberta a partir deste registro
          </button>
        </div>
        <div className="row sheet-actions">
          <button className="icon-btn" aria-label="Excluir registro" onClick={remove} style={{ color: 'var(--danger)' }}>
            <Trash2 size={20} />
          </button>
          <button className="btn block" onClick={() => setEditing(true)}>
            <Pencil size={16} /> Editar
          </button>
        </div>
        {node}
      </Sheet>
    );

  return (
    <Sheet open={props.open} onClose={props.onClose} title={existing ? 'Editar registro' : retro ? 'Como você estava?' : 'Como você está?'}>
      <div className="stack lg">
        <WhenPicker key={pickerKey} value={draft} onChange={(w) => set(w)} allowNow={!existing} />

        <ValencePicker
          value={picked ? draft.valence : null}
          onChange={(v) => {
            set({ valence: v });
            setPicked(true);
          }}
        />

        {picked && !existing && prefs.showHardThoughts && (
          <label className="switch-row" style={{ borderLeft: '3px solid var(--danger)', paddingLeft: 12 }}>
            <div className="grow">
              <div>Também tive pensamentos de morte ou de me machucar</div>
              <div className="help">Ao salvar, abre esse registro — no mesmo horário, com o mesmo contexto. Fica no seu Diário e na pauta da consulta.</div>
            </div>
            <input type="checkbox" role="switch" className="switch" checked={thoughts} onChange={(e) => setThoughts(e.target.checked)} />
          </label>
        )}

        {picked && (
          <>
            <Field label="Emoções presentes" optional>
              <EmotionPicker value={draft.emotionIds} onChange={(emotionIds) => set({ emotionIds })} />
            </Field>

            {prefs.showEnergy && (
              <Field label="Energia" optional>
                <EnergyPicker value={draft.energy} onChange={(energy) => set({ energy })} />
              </Field>
            )}

            <Field label="Contexto" optional help="O que você relaciona a este momento — uma ou mais áreas, ou um marcador seu. Não precisa ser a causa.">
              <ContextPicker value={draft.tags} onChange={(tags) => set({ tags })} />
            </Field>
            <Field label="O que aconteceu?" optional>
              <AutoText value={draft.note} onChange={(note) => set({ note })} placeholder="Ex.: fiquei frustrado com uma dificuldade no trabalho." minRows={2} />
            </Field>

            <Field label="Pessoas" optional help="Quem teve a ver com este momento. Aparecem no Círculo das Relações (Mapa).">
              <PersonPicker value={draft.personIds ?? []} onChange={(personIds) => set({ personIds })} />
            </Field>

            <Field label="O que você fez ou estava fazendo?" optional help="Atividades ficam no seu repertório e alimentam a Trajetória.">
              <ActivityPicker value={draft.itemIds} onChange={(itemIds) => set({ itemIds })} />
            </Field>

            {prefs.trackSleep && (
              <div className="card tight stack" style={{ gap: 8 }}>
                <button className="row between" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer', textAlign: 'left' }} onClick={() => setSleepOpen(!sleepOpen)} aria-expanded={sleepOpen}>
                  <span>
                    <span className="small" style={{ fontWeight: 600 }}>
                      Sono · {nightLabel(sleepDate).replace('Noite de ', 'noite de ')}
                    </span>
                    <span className="xs muted" style={{ display: 'block' }}>
                      {sleep.hours != null || sleep.quality != null
                        ? [sleep.hours != null ? `${String(sleep.hours).replace('.', ',')} h` : null, sleep.quality != null ? SLEEP_QUALITY[sleep.quality - 1].label.toLowerCase() : null].filter(Boolean).join(' · ') + ' — vale para o dia todo'
                        : 'Uma vez por noite; vale para todos os registros do dia'}
                    </span>
                  </span>
                  <ChevronDown size={16} style={{ transform: sleepOpen ? 'rotate(180deg)' : undefined, transition: 'transform .2s', flex: 'none' }} />
                </button>
                {sleepOpen && (
                  <SleepFields
                    value={sleep}
                    onChange={(v) => {
                      setSleep(v);
                      setSleepTouched(true);
                    }}
                  />
                )}
              </div>
            )}

            {prefs.enabledIndicators.length > 0 && (
              <button className="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setMore(!more)} aria-expanded={more}>
                <ChevronDown size={16} style={{ transform: more ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }} />
                {more ? 'Ocultar indicadores' : 'Indicadores'}
              </button>
            )}

            {more && prefs.enabledIndicators.length > 0 && (
              <div className="stack lg">
                {prefs.enabledIndicators.map((k: IndicatorKey) => (
                  <Field key={k} label={INDICATORS[k].label} optional>
                    <LevelPicker
                      label={INDICATORS[k].label}
                      levels={INDICATORS[k].levels}
                      value={draft.indicators[k]}
                      onChange={(v) => {
                        const ind = { ...draft.indicators };
                        if (v === undefined) delete ind[k];
                        else ind[k] = v;
                        set({ indicators: ind });
                      }}
                    />
                  </Field>
                ))}
              </div>
            )}
          </>
        )}

        {existing && <RecordMeta createdAt={existing.createdAt} updatedAt={existing.updatedAt} at={existing.at} />}

        <div className="row sheet-actions">
          {existing && (
            <button className="icon-btn" aria-label="Excluir registro" onClick={remove} style={{ color: 'var(--danger)' }}>
              <Trash2 size={20} />
            </button>
          )}
          {existing && (
            <button
              className="btn"
              onClick={() => {
                setDraft({ ...existing });
                setSleep(sleepOf(store.getState().data.sleepLogs.find((x) => x.date === existing.at.slice(0, 10))));
                setSleepTouched(false);
                setEditing(false);
              }}
            >
              Cancelar
            </button>
          )}
          <button className="btn primary block" disabled={!picked} onClick={save}>
            {existing ? 'Salvar alterações' : thoughts ? 'Salvar e continuar' : 'Salvar'}
          </button>
        </div>
      </div>
      {node}
    </Sheet>
  );
}

/** Leitura de um registro de humor: o que foi registrado, organizado, sem campos editáveis. */
export function MoodView({ m }: { m: MoodEntry }) {
  const data = useData();
  const prefs = data.preferences;
  const emo = new Map(data.emotions.map((e) => [e.id, e.label]));
  const items = new Map(data.repertoire.map((r) => [r.id, r.name]));
  const people = new Map(data.people.map((p) => [p.id, p.name]));
  const night = prefs.trackSleep ? data.sleepLogs.find((x) => x.date === m.at.slice(0, 10)) : undefined;
  const ind = Object.entries(m.indicators) as Array<[IndicatorKey, number]>;
  return (
    <div className="stack lg">
      <div className="row" style={{ gap: 12 }}>
        <ValenceMark v={m.valence} size={40} />
        <div>
          <div className="h3">{valenceLabel(m.valence, prefs.valenceLabels)}</div>
          <div className="small muted">
            {fmtDate(m.at.slice(0, 10), { weekday: true, withYear: true })} · {timeLabel(m.at, m.timePrecision)}
          </div>
        </div>
      </div>
      <dl className="view-fields">
        {m.emotionIds.length > 0 && (
          <div>
            <dt>Emoções</dt>
            <dd>{m.emotionIds.map((id) => emo.get(id)).filter(Boolean).join(', ')}</dd>
          </div>
        )}
        {m.energy && (
          <div>
            <dt>Energia</dt>
            <dd className="row" style={{ gap: 8 }}>
              <EnergyBars e={m.energy} size={16} /> {energyLabel(m.energy, prefs.energyLabels)}
            </dd>
          </div>
        )}
        {m.tags.length > 0 && (
          <div>
            <dt>Contexto</dt>
            <dd>
              <TagList tags={m.tags} />
            </dd>
          </div>
        )}
        {m.note.trim() && (
          <div>
            <dt>O que aconteceu</dt>
            <dd style={{ whiteSpace: 'pre-wrap' }}>{m.note}</dd>
          </div>
        )}
        {(m.personIds ?? []).some((id) => people.has(id)) && (
          <div>
            <dt>Pessoas</dt>
            <dd>{(m.personIds ?? []).map((id) => people.get(id)).filter(Boolean).join(', ')}</dd>
          </div>
        )}
        {m.itemIds.length > 0 && (
          <div>
            <dt>O que você fez ou estava fazendo</dt>
            <dd>{m.itemIds.map((id) => items.get(id)).filter(Boolean).join(', ')}</dd>
          </div>
        )}
        {night && (night.hours != null || night.quality != null) && (
          <div>
            <dt>Sono · {nightLabel(night.date).replace('Noite de ', 'noite de ')}</dt>
            <dd>{[night.hours != null ? `${String(night.hours).replace('.', ',')} h` : null, night.quality != null ? SLEEP_QUALITY[night.quality - 1].label.toLowerCase() : null].filter(Boolean).join(' · ')}</dd>
          </div>
        )}
        {ind.map(([k, v]) => (
          <div key={k}>
            <dt>{INDICATORS[k].label}</dt>
            <dd>{INDICATORS[k].levels[v - 1] ?? v}</dd>
          </div>
        ))}
      </dl>
      {!m.emotionIds.length && !m.energy && !m.tags.length && !m.note.trim() && !m.itemIds.length && !(m.personIds ?? []).length && !ind.length && <p className="small faint" style={{ margin: 0 }}>Sem detalhes além do humor.</p>}
      <RecordMeta createdAt={m.createdAt} updatedAt={m.updatedAt} at={m.at} />
    </div>
  );
}
