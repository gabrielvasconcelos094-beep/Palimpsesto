import { useEffect, useMemo, useState } from 'react';
import { BookOpen, BookOpenText, Compass, Feather, HardDriveDownload, Heart, Leaf, LifeBuoy, Mail, Search, Settings, Sparkles } from 'lucide-react';
import { timeLabel } from '../journal/Journal';
import { navigate, useRoute } from '../../app/router';
import { parseValence } from '../../app/widgetActions';
import { store, useData, useStoreState } from '../../app/store';
import { pickResurface } from '../../domain/analytics';
import { energyLabel, valenceLabel, VALENCE_VALUES } from '../../domain/scales';
import { isUpcoming } from '../../domain/situations';
import { dailyQuestion } from '../../domain/daily';
import { useHardMoment } from '../care/HardMoment';
import { supportFor, supportTarget, type SupportKind } from '../../domain/support';
import { addDays, dayKey, fold, plural, seededRandom } from '../../domain/util';
import { backupDue, reviewPrompt } from '../../domain/nudges';
import { fmtDate, Page, Section, WEEKDAYS, MONTHS } from '../../ui/components';
import { MoodDot, ValenceMark } from '../../ui/pickers';
import { MoodSheet } from '../journal/MoodSheet';
import { SITUATION_TEMPLATES } from '../../domain/seed';
import { daySeries } from '../../domain/series';
import { SleepSheet } from '../../ui/SleepFields';
import { SLEEP_QUALITY } from '../../domain/scales';
import { CalendarClock, Handshake, Moon, X } from 'lucide-react';
import { standingAgreements, upcoming, whoLabel } from '../../domain/care';
import { thoughtDaySet, thoughtsOn } from '../../domain/thoughts';
import { ThoughtListRow } from '../care/ThoughtListRow';
import type { HardThought, MoodEntry } from '../../domain/schema';

/**
 * Os últimos sete dias num relance: o símbolo de cada data é o resultado do
 * dia (média dos registros arredondada; ver `dayResult`). Dias vazios ficam vazios —
 * não é sequência, nem meta: lacunas não são problema.
 */
function WeekStrip({ now }: { now: Date }) {
  const data = useData();
  const labels = data.preferences.valenceLabels;
  const days = useMemo(() => {
    const keys = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
      return { key: dayKey(d), d };
    });
    const first = keys[0].key;
    const pts = new Map(daySeries(data.moodEntries.filter((m) => m.at.slice(0, 10) >= first)).map((p) => [p.day, p]));
    const th = data.preferences.showHardThoughts ? thoughtDaySet(data.hardThoughts, first) : new Set<string>();
    return keys.map((k) => ({ ...k, p: pts.get(k.key), th: th.has(k.key) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.moodEntries, data.hardThoughts, data.preferences.showHardThoughts, dayKey(now)]);
  if (!days.some((d) => d.p || d.th)) return null;
  return (
    <Section kicker="Últimos 7 dias" action={<button className="btn ghost sm" onClick={() => navigate('/trajetoria')}>Trajetória</button>}>
      <div className="week-strip" role="list">
        {days.map(({ key, d, p, th }, i) => {
          const name = `${WEEKDAYS[d.getDay()]}, ${d.getDate()}`;
          const v = p?.mood != null ? p.mood - 3 : null;
          return (
            <div key={key} role="listitem">
            <button
              className={`week-day${i === 6 ? ' today' : ''}`}
              disabled={!p && !th}
              aria-label={`${p ? `${name}: ${valenceLabel(v!, labels)}${p.records > 1 ? ` (resultado de ${p.records} registros)` : ''}` : `${name}: sem registro de humor`}${th ? '; registro de pensamentos de morte ou de se machucar' : ''}`}
              onClick={() => navigate(`/diario?de=${key}&ate=${key}`)}
            >
              <span className="wd">{i === 6 ? 'hoje' : WEEKDAYS[d.getDay()].slice(0, 3).toLowerCase()}</span>
              {v != null ? <ValenceMark v={v} size={26} /> : <span className="week-empty" aria-hidden />}
              {th && <span className="week-thought" aria-hidden />}
            </button>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

function greeting(d: Date) {
  const h = d.getHours();
  if (h < 5) return 'Boa noite';
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function openHardDay() {
  const d = store.getState().data;
  const s = d.situations.find((x) => !x.archived && x.tags.some((t) => fold(t) === 'dia dificil'));
  if (s) return navigate(`/guia/situacao/${s.id}`);
  const t = SITUATION_TEMPLATES[0];
  const created = store.upsert('situations', { title: t.title, tags: t.tags, description: 'Um lugar para o que você já sabe que ajuda quando o dia pesa.' });
  navigate(`/guia/situacao/${created.id}`);
}

export function Today() {
  const data = useData();
  const hardMoment = useHardMoment();
  const now = new Date();
  const route = useRoute();
  // Aberto por um widget (?novo=humor&v=2): o registro já vem com a valência escolhida.
  const novo = route.query.get('novo');
  const novoValence = parseValence(route.query.get('v'));
  const [sheet, setSheet] = useState<{ open: boolean; valence: number | null; id: string | null }>({ open: false, valence: null, id: null });
  useEffect(() => {
    if (novo === 'humor') setSheet({ open: true, valence: novoValence, id: null });
  }, [novo, novoValence]);
  const labels = data.preferences.valenceLabels;
  const emo = useMemo(() => new Map(data.emotions.map((e) => [e.id, e.label])), [data.emotions]);

  const todayKey = dayKey(now);
  const todays = data.moodEntries.filter((m) => m.at.slice(0, 10) === todayKey).sort((a, b) => b.at.localeCompare(a.at));
  // Pensamentos de morte/autolesão de hoje, junto dos registros de humor (1.16).
  const todaysThoughts = data.preferences.showHardThoughts ? thoughtsOn(data.hardThoughts, todayKey).reverse() : [];
  const todayItems: Array<{ at: string; m?: MoodEntry; t?: HardThought }> = [...todays.map((m) => ({ at: m.at, m })), ...todaysThoughts.map((t) => ({ at: t.at, t }))].sort((a, b) =>
    b.at.localeCompare(a.at),
  );
  // O último humor de hoje é de ANTES dos pensamentos? Então ele não diz como você está agora.
  const moodBefore = todaysThoughts.length > 0 && (!todays.length || todays[0].at < todaysThoughts[0].at) ? (todays[0] ?? null) : undefined;
  const lettersReady = data.letters.filter((l) => l.openAt && !l.openedAt && l.openAt.slice(0, 10) <= todayKey);
  const upcoming = data.situations.filter((s) => isUpcoming(s, now)).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  const layer = useMemo(
    () => (data.preferences.resurfacing ? pickResurface(data, now, seededRandom(todayKey)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.answers, data.experiences, data.discoveries, data.notes, data.reviews, todayKey, data.preferences.resurfacing],
  );
  const question = useMemo(() => dailyQuestion(data, todayKey), [data.questions, data.answers, data.sections, todayKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const openLayer = () => {
    if (!layer) return;
    if (layer.kind === 'answer') {
      const a = data.answers.find((x) => x.id === layer.id);
      if (a) navigate(`/mapa/pergunta/${a.questionId}`);
    } else if (layer.kind === 'experience') navigate(`/diario/experiencia/${layer.id}`);
    else if (layer.kind === 'discovery') navigate(`/mapa/descoberta/${layer.id}`);
    else if (layer.kind === 'review') {
      const r = data.reviews.find((x) => x.id === layer.id);
      if (r) navigate(`/trajetoria/releitura?k=${r.kind}&d=${r.start}`);
    }
    else {
      const n = data.notes.find((x) => x.id === layer.id);
      if (n) navigate(`/mapa/ficha/${n.sectionId}`);
    }
  };

  return (
    <Page
      kicker={`${WEEKDAYS[now.getDay()]}, ${now.getDate()} de ${MONTHS[now.getMonth()]}`}
      title={greeting(now)}
      ghost="hoje"
      actions={
        <>
          <button className="icon-btn" aria-label="Buscar" onClick={() => navigate('/busca')}>
            <Search size={21} strokeWidth={1.6} />
          </button>
          <button className="icon-btn" aria-label="Ajustes" onClick={() => navigate('/ajustes')}>
            <Settings size={22} strokeWidth={1.6} />
          </button>
        </>
      }
    >
      <div className="card feature">
        <p className="h3" style={{ marginBottom: 14 }}>
          Como você está agora?
        </p>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          {VALENCE_VALUES.map((v) => (
            <button
              key={v}
              className="icon-btn"
              style={{ width: 'min(52px, 18%)', minWidth: 0, height: 52 }}
              aria-label={valenceLabel(v, labels)}
              onClick={() => setSheet({ open: true, valence: v, id: null })}
            >
              <ValenceMark v={v} size={38} />
            </button>
          ))}
        </div>
        <div className="row between xs faint" style={{ marginTop: 6, padding: '0 6px' }}>
          <span>{valenceLabel(-2, labels)}</span>
          <span>{valenceLabel(2, labels)}</span>
        </div>
      </div>

      {/* Atalhos logo abaixo do registro de humor: o que mais se faz depois de abrir o app. */}
      <nav className="quick" aria-label="Atalhos">
        {(
          [
            [Feather, 'Experiência', 'Registrar uma experiência', () => navigate('/diario/experiencia/nova')],
            [LifeBuoy, 'Dia difícil', 'Para dias difíceis', hardMoment],
            [Sparkles, 'Descoberta', 'Anotar uma descoberta', () => navigate('/mapa/descoberta/nova')],
            [BookOpen, 'Carta', 'Escrever para mim', () => navigate('/guia/carta/nova')],
          ] as const
        ).map(([I, short, full, go]) => (
          <button key={short} className="quick-btn" aria-label={full} onClick={go}>
            <span className="ico-tile" aria-hidden>
              <I size={19} strokeWidth={1.8} />
            </span>
            <span className="quick-label" aria-hidden>
              {short}
            </span>
          </button>
        ))}
      </nav>

      {data.preferences.trackSleep && <NightRow day={todayKey} />}
      <NextAppointmentRow today={todayKey} />
      <AgreementsRows today={todayKey} />

      <WeekStrip now={now} />

      {todayItems.length > 0 && (
        <Section kicker="Registros de hoje">
          {moodBefore !== undefined && (
            <div className="card tight row" style={{ gap: 10, marginBottom: 10 }}>
              <div className="grow small">
                {moodBefore
                  ? `Seu último humor de hoje (${valenceLabel(moodBefore.valence, labels).toLowerCase()}, ${timeLabel(moodBefore.at, moodBefore.timePrecision)}) é de antes desses pensamentos. Como você está agora?`
                  : 'Você registrou pensamentos difíceis hoje. Quer registrar também como você está?'}
              </div>
              <button className="btn sm primary" onClick={() => setSheet({ open: true, valence: null, id: null })}>
                Registrar
              </button>
            </div>
          )}
          <div className="list">
            {todayItems.map(({ m, t }) =>
              t ? (
                <ThoughtListRow key={t.id} x={t} />
              ) : (
              m && <button key={m.id} className="list-row" onClick={() => setSheet({ open: true, valence: null, id: m.id })}>
                <MoodDot v={m.valence} />
                <div className="grow">
                  <div className="title">{valenceLabel(m.valence, labels)}</div>
                  <div className="meta">
                    {[m.emotionIds.map((id) => emo.get(id)).filter(Boolean).join(', '), m.energy ? energyLabel(m.energy, data.preferences.energyLabels) : '']
                      .filter(Boolean)
                      .join(' · ') || 'Sem detalhes'}
                  </div>
                </div>
                <span className="xs faint">{timeLabel(m.at, m.timePrecision)}</span>
              </button>
              ),
            )}
          </div>
        </Section>
      )}

      {data.preferences.supportSuggestions && <SupportCard onOpenEntry={(id) => setSheet({ open: true, valence: null, id })} />}
      <HardThoughtsNudge />

      {lettersReady.length > 0 && (
        <Section kicker="Cartas para hoje">
          <div className="stack">
            {lettersReady.map((l) => (
              <button key={l.id} className="card accent row" onClick={() => navigate(`/guia/carta/${l.id}`)}>
                <Mail size={20} />
                <div className="grow">
                  <div className="h3">{l.title || 'Uma carta para você'}</div>
                  <div className="small muted">Escrita em {fmtDate(l.createdAt, { withYear: true })}. Ela pode ser aberta.</div>
                </div>
              </button>
            ))}
          </div>
        </Section>
      )}

      {upcoming.length > 0 && (
        <Section kicker="Vem aí">
          <div className="list">
            {upcoming.map((s) => (
              <button key={s.id} className="list-row" onClick={() => navigate(`/guia/situacao/${s.id}`)}>
                <div className="grow">
                  <div className="title">{s.title}</div>
                  <div className="meta">{fmtDate(s.date!, { weekday: true })} · rever o que você já sabe</div>
                </div>
              </button>
            ))}
          </div>
        </Section>
      )}

      {layer && (
        <Section kicker="Uma camada antiga">
          <button className="card" onClick={openLayer}>
            <p className="xs faint" style={{ margin: 0 }}>
              {fmtDate(layer.at, { withYear: true })} · {layer.title}
            </p>
            <p className="quote" style={{ margin: '8px 0 0', display: '-webkit-box', WebkitLineClamp: 5, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {layer.excerpt}
            </p>
            <p className="small muted" style={{ margin: '10px 0 0' }}>
              Isso ainda é verdade? Você pode reler, reescrever ou deixar como está.
            </p>
          </button>
        </Section>
      )}

      <QuietNudge now={now} />

      {question && (
        <Section kicker="Uma pergunta, se quiser">
          <button className="card soft" onClick={() => navigate(`/mapa/pergunta/${question.id}`)}>
            <p className="quote" style={{ margin: 0 }}>
              {question.text}
            </p>
            <p className="xs muted" style={{ margin: '8px 0 0' }}>
              {data.sections.find((s) => s.id === question.sectionId)?.title}
            </p>
          </button>
        </Section>
      )}


      <MoodSheet
        open={sheet.open}
        onClose={() => {
          setSheet({ ...sheet, open: false });
          if (novo) navigate('/', { replace: true });
        }}
        initialValence={sheet.valence}
        entryId={sheet.id}
      />
    </Page>
  );
}

/**
 * No máximo um aviso por vez, sempre dispensável, e nunca depois de um registro difícil: backup
 * (os dados só existem neste aparelho) ou o convite para reler o mês que terminou.
 */
function QuietNudge({ now }: { now: Date }) {
  const data = useData();
  const device = useStoreState().device;
  const target = supportTarget(data);
  if ((target && target.valence < 0) || thoughtsOn(data.hardThoughts, dayKey(now)).length) return null;
  const due = backupDue(data, device, now);
  const month = due ? null : reviewPrompt(data, device, now);
  if (!due && !month) return null;
  const name = month ? MONTHS[Number(month.slice(5, 7)) - 1] : '';
  const open = () => navigate(due ? '/ajustes/dados' : `/trajetoria/releitura?k=month&d=${month}-01`);
  const later = () => store.setDevice(due ? { backupSnoozedUntil: dayKey(addDays(now, 14)) } : { dismissedReview: month });
  return (
    <div className="card row nudge" style={{ alignItems: 'flex-start', marginTop: 26 }}>
      <span className="ico-tile" aria-hidden>
        {due ? <HardDriveDownload size={18} strokeWidth={1.8} /> : <BookOpenText size={18} strokeWidth={1.8} />}
      </span>
      <div className="grow">
        <div className="title">{due ? (due.daysSince === null ? 'Ainda não há backup deste aparelho' : 'Faz tempo que não há backup') : `${name.replace(/^./, (c) => c.toUpperCase())} terminou`}</div>
        <p className="small muted" style={{ margin: '4px 0 0' }}>
          {due
            ? due.daysSince === null
              ? 'Se o celular se perder, o que você registrou aqui pode se perder junto. Um backup leva um minuto.'
              : `O último backup tem ${due.daysSince} dias; depois dele vieram ${plural(due.fresh, 'registro', 'registros')}.`
            : 'Quer reler o mês pelas coisas que você escreveu?'}
        </p>
        <div className="row wrap" style={{ marginTop: 8, gap: 4 }}>
          <button className="btn secondary sm" onClick={open}>
            {due ? 'Fazer backup' : `Reler ${name}`}
          </button>
          <button className="btn ghost sm" onClick={later}>
            Agora não
          </button>
        </div>
      </div>
    </div>
  );
}

/** "Como foi a noite?" — a noite que terminou hoje, uma vez só. */
function NightRow({ day }: { day: string }) {
  const data = useData();
  const [open, setOpen] = useState(false);
  const log = data.sleepLogs.find((s) => s.date === day);
  const summary = log
    ? [log.hours != null ? `${String(log.hours).replace('.', ',')} h` : null, log.quality != null ? SLEEP_QUALITY[log.quality - 1].label.toLowerCase() : null].filter(Boolean).join(' · ')
    : null;
  return (
    <>
      <button className="list-row row-card" onClick={() => setOpen(true)}>
        <span className="ico-tile" aria-hidden>
          <Moon size={18} strokeWidth={1.8} />
        </span>
        <div className="grow">
          <div className="title">{log ? 'Noite registrada' : 'Como foi a noite?'}</div>
          <div className="meta">{summary || (log ? 'Toque para completar' : 'Horas, qualidade e dificuldades — uma vez por noite')}</div>
        </div>
        <span className="xs faint">{log ? 'Editar' : 'Registrar'}</span>
      </button>
      <SleepSheet open={open} date={day} onClose={() => setOpen(false)} />
    </>
  );
}

/** Consulta nos próximos 7 dias: um lembrete discreto, sem cobrança. */
function NextAppointmentRow({ today }: { today: string }) {
  const data = useData();
  const next = upcoming(data.appointments)[0];
  if (!next) return null;
  const days = Math.round((new Date(next.date + 'T12:00:00').getTime() - new Date(today + 'T12:00:00').getTime()) / 86400000);
  if (days > 7) return null;
  const when = days === 0 ? 'hoje' : days === 1 ? 'amanhã' : `em ${days} dias`;
  return (
    <button className="list-row row-card" onClick={() => navigate(`/guia/consulta/${next.id}`)}>
      <span className="ico-tile" aria-hidden>
        <CalendarClock size={18} strokeWidth={1.8} />
      </span>
      <div className="grow">
        <div className="title">
          {next.forWhom === 'outro' ? next.professional || 'Consulta' : whoLabel(next.forWhom, next.professionalGender)} {when}
          {next.time ? `, ${next.time}` : ''}
        </div>
        <div className="meta">
          {next.professional && next.forWhom !== 'outro' ? `${next.professional} · ` : ''}
          {days === 0 ? 'Abrir durante a consulta: anotar, pauta, gráfico' : 'Preparar: pauta, perguntas e pedidos'}
        </div>
      </div>
    </button>
  );
}

/**
 * "Para este momento": depois de um registro difícil (≤ intermediário, nas últimas
 * horas), o que você mesmo(a) já registrou no Guia para aquele contexto ou emoção.
 * Possibilidades, não prescrições; cada uma leva ao registro de origem.
 */
function SupportCard({ onOpenEntry }: { onOpenEntry: (id: string) => void }) {
  const data = useData();
  const device = useStoreState().device;
  const entry = supportTarget(data);
  const list = useMemo(() => (entry ? supportFor(data, entry) : []), [data, entry]);
  if (!entry || !list.length || device.dismissedSupport.includes(entry.id)) return null;
  const emo = new Map(data.emotions.map((e) => [e.id, e.label.toLowerCase()]));
  const about = [...entry.tags.map((t) => `“${t}”`), ...entry.emotionIds.map((id) => emo.get(id)).filter(Boolean)].slice(0, 3).join(', ');
  return (
    <Section kicker="Para este momento">
      <div className="stack" style={{ gap: 10 }}>
        <p className="small muted" style={{ margin: 0 }}>
          Do que você mesmo(a) já registrou{about ? `, ligado a ${about}` : ''}. Pode valer tentar de novo — ou não, se hoje for diferente.
        </p>
        <div className="list">
          {list.map((s) => (
            <button key={s.key} className="list-row" style={{ alignItems: 'flex-start' }} onClick={() => navigate(s.href)}>
              <span className="ico-tile" aria-hidden>
                <SupportIcon kind={s.kind} />
              </span>
              <div className="grow">
                <div className="title">{s.title}</div>
                <div className="meta">{s.text}</div>
                <div className="xs faint" style={{ marginTop: 2 }}>
                  {s.why}
                </div>
              </div>
            </button>
          ))}
        </div>
        <div className="row between">
          <button className="btn ghost sm" style={{ paddingLeft: 0 }} onClick={() => onOpenEntry(entry.id)}>
            Ver o registro das {entry.at.slice(11, 16)}
          </button>
          <button className="btn ghost sm" onClick={() => store.setDevice({ dismissedSupport: [...device.dismissedSupport, entry.id].slice(-50) })}>
            Dispensar
          </button>
        </div>
      </div>
    </Section>
  );
}

function SupportIcon({ kind }: { kind: SupportKind }) {
  const I = { item: Leaf, pattern: Leaf, emotion: Heart, situation: Compass, discovery: Sparkles, letter: Mail }[kind];
  return <I size={18} strokeWidth={1.8} />;
}

/**
 * Combinados da última consulta de cada tipo (psicóloga, psiquiatra…), para lembrar no dia a
 * dia o que foi combinado — retomá-los na sessão seguinte faz parte do tratamento.
 */
function AgreementsRows({ today }: { today: string }) {
  const data = useData();
  const list = standingAgreements(data.appointments, today);
  if (!list.length) return null;
  return (
    <>
      {list.map((a) => (
        <button key={a.id} className="list-row row-card" style={{ alignItems: 'flex-start' }} onClick={() => navigate(`/guia/consulta/${a.id}`)}>
          <span className="ico-tile" aria-hidden>
            <Handshake size={18} strokeWidth={1.8} />
          </span>
          <div className="grow">
            <div className="title">Combinado com {a.forWhom === 'outro' ? a.professional || 'o profissional' : whoArticle(a)}</div>
            <div className="meta" style={{ whiteSpace: 'pre-wrap', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {a.agreements.trim()}
            </div>
            <div className="xs faint" style={{ marginTop: 2 }}>
              Na consulta de {fmtDate(a.date, { short: true })}
            </div>
          </div>
        </button>
      ))}
    </>
  );
}

const whoArticle = (a: { forWhom: string; professionalGender: 'f' | 'm' | null }) =>
  a.forWhom === 'psiquiatria' ? 'o(a) psiquiatra' : a.professionalGender === 'f' ? 'a psicóloga' : a.professionalGender === 'm' ? 'o psicólogo' : 'a psicóloga/o psicólogo';

/**
 * Depois de um registro desagradável (de hoje, recente), uma linha discreta para quem
 * tiver pensamentos de morte ou de se machucar — sem alarme e dispensável.
 */
function HardThoughtsNudge() {
  const data = useData();
  const device = useStoreState().device;
  const hardMoment = useHardMoment();
  const entry = supportTarget(data);
  if (!entry || entry.valence > -1) return null;
  const key = `h:${entry.id}`;
  if (device.dismissedSupport.includes(key)) return null;
  return (
    <div className="row-card list-row" style={{ alignItems: 'center' }}>
      <button className="grow" style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', color: 'inherit', font: 'inherit' }} onClick={hardMoment}>
        <div className="small">Se vierem pensamentos de morte ou de se machucar</div>
        <div className="xs muted">Registrar, o seu plano e com quem falar — a um toque.</div>
      </button>
      <button className="icon-btn" aria-label="Dispensar" onClick={() => store.setDevice({ dismissedSupport: [...device.dismissedSupport, key].slice(-50) })}>
        <X size={16} />
      </button>
    </div>
  );
}

