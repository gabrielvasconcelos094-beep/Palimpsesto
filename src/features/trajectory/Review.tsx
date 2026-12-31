import { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Feather, HeartHandshake, Lightbulb, Map as MapIcon, MessagesSquare } from 'lucide-react';
import { navigate, useRoute } from '../../app/router';
import { store, useData } from '../../app/store';
import { toast } from '../../app/toast';
import { buildReview, findReview, REVIEW_WORDS, shiftReview, type PeriodReview, type ReviewKind } from '../../domain/review';
import { valenceLabel } from '../../domain/scales';
import { fmtHours } from '../../domain/sleep';
import { dayKey, fromDayKey, plural } from '../../domain/util';
import { AutoText, Empty, fmtDate, fmtMonth, Layers, Page, Section, Segmented } from '../../ui/components';
import { ValenceMark } from '../../ui/pickers';
import { useAutosave, withLayer } from '../../ui/useAutosave';
import { EventIcon, eventRange } from '../journal/EventEditor';

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/**
 * Releitura (1.19): a semana ou o mês contado com o que a própria pessoa escreveu, e um lugar
 * para o que ela quer guardar disso. É leitura, não avaliação: sem nota, meta ou comparação.
 */
export function ReviewPage() {
  const data = useData();
  const route = useRoute();
  const today = dayKey(new Date());
  const kind: ReviewKind = route.query.get('k') === 'week' ? 'week' : 'month';
  const asked = route.query.get('d') ?? '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(fromDayKey(asked).getTime()) ? asked : today;
  const r = useMemo(() => buildReview(data, kind, day, today), [data, kind, day, today]);
  const go = (k: ReviewKind, d: string) => navigate(`/trajetoria/releitura?k=${k}&d=${d}`, { replace: true });
  const next = shiftReview(kind, r.from, 1);
  const title = kind === 'month' ? cap(fmtMonth(fromDayKey(r.from))) : `${fmtDate(r.from, { short: true })} a ${fmtDate(r.to, { short: true })}`;
  const what = kind === 'month' ? 'mês' : 'semana';

  return (
    <Page
      back="/trajetoria"
      noNav
      ghost="reler"
      kicker={kind === 'month' ? 'Reler o mês' : `Reler a semana · ${r.from.slice(0, 4)}`}
      title={title}
      actions={
        <>
          <button className="icon-btn" aria-label={kind === 'month' ? 'Mês anterior' : 'Semana anterior'} onClick={() => go(kind, shiftReview(kind, r.from, -1))}>
            <ChevronLeft size={22} />
          </button>
          <button className="icon-btn" aria-label={kind === 'month' ? 'Próximo mês' : 'Próxima semana'} disabled={next > today} onClick={() => go(kind, next)}>
            <ChevronRight size={22} />
          </button>
        </>
      }
    >
      <Segmented
        ariaLabel="Período"
        value={kind}
        onChange={(k) => {
          // Mantém o dia: a semana que começa no mês anterior não pode levar a volta para o mês errado.
          go(k, today >= r.from && today <= r.to ? today : day);
        }}
        options={[
          { value: 'week', label: 'Semana' },
          { value: 'month', label: 'Mês' },
        ]}
      />
      {r.empty ? (
        <div style={{ marginTop: 20 }}>
          <Empty title={kind === 'month' ? 'Nada registrado neste mês' : 'Nada registrado nesta semana'}>Uma página em branco também faz parte. Você pode registrar coisas de dias anteriores quando quiser.</Empty>
        </div>
      ) : (
        <ReviewBody r={r} />
      )}
      <Reflection key={`${kind}-${r.from}`} r={r} what={what} />
    </Page>
  );
}

function ReviewBody({ r }: { r: PeriodReview }) {
  const data = useData();
  const labels = data.preferences.valenceLabels;
  const ws = data.preferences.weekStartsOn;
  const emo = new Map(data.emotions.map((e) => [e.id, e.label]));
  const top = Math.max(...r.byResult);
  const tops = r.byResult.flatMap((n, i) => (n === top && n > 0 ? [i - 2] : []));
  const lead = (fromDayKey(r.from).getDay() - ws + 7) % 7;
  const learned = r.experiences.filter((x) => x.learned.trim());

  return (
    <>
      <div className="review-days" role="list" aria-label="Resultado de cada dia">
        {Array.from({ length: r.kind === 'month' ? lead : 0 }, (_, i) => (
          <span key={`v${i}`} role="presentation" />
        ))}
        {r.days.map((d) => (
          <div key={d.day} role="listitem">
            <button
              disabled={d.result === null}
              className={d.future ? 'future' : undefined}
              onClick={() => navigate(`/diario?de=${d.day}&ate=${d.day}`)}
              aria-label={`${fmtDate(d.day)}: ${d.result === null ? 'sem registro de humor' : valenceLabel(d.result, labels)}`}
            >
              <span className="n">{Number(d.day.slice(8))}</span>
              {d.result === null ? <span className="week-empty" aria-hidden /> : <ValenceMark v={d.result} size={24} />}
            </button>
          </div>
        ))}
      </div>

      {r.records > 0 && (
        <p className="review-lead">
          {plural(r.records, 'registro', 'registros')} de humor em {plural(r.dates, 'dia', 'dias')}
          {r.dates >= 3 && tops.length === 1 ? `. O resultado mais comum foi “${valenceLabel(tops[0], labels).toLowerCase()}”, em ${plural(top, 'dia', 'dias')}` : ''}
          {r.sleep.nights >= 3 && r.sleep.median !== null ? `. Metade das noites teve ${fmtHours(r.sleep.median)} ou mais de sono` : ''}.
        </p>
      )}

      {r.emotions.length > 0 && (
        <div className="chips">
          {r.emotions.map((e) => (
            <button key={e.id} className="chip" onClick={() => navigate(`/guia/emocao/${e.id}`)}>
              {emo.get(e.id) ?? '?'} <span className="faint">{e.count}</span>
            </button>
          ))}
        </div>
      )}

      {(r.events.length > 0 || r.experiences.length > 0) && (
        <Section title="O que aconteceu">
          <div className="list">
            {r.events.map((e) => (
              <button key={e.id} className="list-row" onClick={() => navigate(`/diario/acontecimento/${e.id}`)}>
                <span className="ico-tile" aria-hidden>
                  <EventIcon c={e.category} />
                </span>
                <div className="grow">
                  <div className="title">{e.title}</div>
                  <div className="meta">{eventRange(e)}</div>
                </div>
              </button>
            ))}
            {r.experiences.map((x) => (
              <button key={x.id} className="list-row" onClick={() => navigate(`/diario/experiencia/${x.id}`)}>
                <span className="ico-tile" aria-hidden>
                  <Feather size={17} />
                </span>
                <div className="grow">
                  <div className="title">{x.title || 'Experiência'}</div>
                  <div className="meta">{fmtDate(x.at.slice(0, 10))}</div>
                </div>
              </button>
            ))}
          </div>
        </Section>
      )}

      {r.words.length > 0 && (
        <Section title="Nas suas palavras">
          <div className="stack" style={{ gap: 12 }}>
            {r.words.map((w) => (
              <button key={w.id} className="review-note" onClick={() => navigate(`/diario?registro=${w.id}`)}>
                <span className="row xs faint" style={{ gap: 8 }}>
                  <ValenceMark v={w.valence} size={18} /> {fmtDate(w.at.slice(0, 10), { weekday: true })}
                </span>
                <span className="quote">{w.note}</span>
              </button>
            ))}
            {r.notes > REVIEW_WORDS && (
              <p className="xs faint" style={{ margin: 0 }}>
                {r.words.length} de {r.notes} notas, espaçadas no tempo — não são as melhores nem as piores.
              </p>
            )}
          </div>
        </Section>
      )}

      {r.helped.length > 0 && (
        <Section title="O que ajudou">
          <div className="list">
            {r.helped.slice(0, 5).map((h) => (
              <button key={h.id} className="list-row" onClick={() => navigate(`/guia/item/${h.id}`)}>
                <div className="grow">
                  <div className="title">{h.name}</div>
                  <div className="meta">Funcionou ao menos em parte {plural(h.times, 'vez', 'vezes')}</div>
                </div>
                <ChevronRight className="chev" size={18} />
              </button>
            ))}
          </div>
        </Section>
      )}

      {(r.discoveries.length > 0 || learned.length > 0 || r.answers.length > 0) && (
        <Section title="O que você percebeu">
          <div className="list">
            {r.discoveries.map((d) => (
              <button key={d.id} className="list-row" onClick={() => navigate(`/mapa/descoberta/${d.id}`)}>
                <span className="ico-tile" aria-hidden>
                  <Lightbulb size={17} />
                </span>
                <div className="grow">
                  <div className="title">{d.title}</div>
                  <div className="meta">Descoberta</div>
                </div>
              </button>
            ))}
            {learned.map((x) => (
              <button key={x.id} className="list-row" onClick={() => navigate(`/diario/experiencia/${x.id}`)}>
                <span className="ico-tile" aria-hidden>
                  <Feather size={17} />
                </span>
                <div className="grow">
                  <div className="title">{x.learned}</div>
                  <div className="meta">Aprendizado · {x.title || 'Experiência'}</div>
                </div>
              </button>
            ))}
            {r.answers.slice(0, 5).map((a) => (
              <button key={a.questionId} className="list-row" onClick={() => navigate(`/mapa/pergunta/${a.questionId}`)}>
                <span className="ico-tile" aria-hidden>
                  <MapIcon size={17} />
                </span>
                <div className="grow">
                  <div className="title clamp-3">{a.text}</div>
                  <div className="meta">{a.question}</div>
                </div>
              </button>
            ))}
          </div>
        </Section>
      )}

      {r.thoughtDates > 0 && (
        <button className="list-row row-card" onClick={() => navigate('/guia/pensamentos')}>
          <HeartHandshake size={18} aria-hidden style={{ color: 'var(--danger)', flex: 'none' }} />
          <div className="grow small">
            Pensamentos de morte ou de se machucar em {plural(r.thoughtDates, 'data', 'datas')}. Se reler pesar, tudo bem parar por aqui.
          </div>
          <ChevronRight className="chev" size={18} />
        </button>
      )}
    </>
  );
}

function Reflection({ r, what }: { r: PeriodReview; what: string }) {
  const data = useData();
  const [initial] = useState(() => findReview(data.reviews, r.kind, r.from, r.to));
  const [draft, setDraft] = useState({ kind: r.kind, start: initial?.start ?? r.from, text: initial?.text ?? '' });
  const created = useRef(!!initial);
  const auto = useAutosave('reviews', draft, {
    initialId: initial?.id ?? null,
    // Depois de criado, apagar o texto também é uma mudança (a versão anterior fica como camada).
    meaningful: (d) => !!d.text.trim() || created.current,
    onCreated: () => void (created.current = true),
    transform: (prev, d) => ({ ...d, layers: withLayer(prev, d.text) }),
  });
  const saved = data.reviews.find((x) => x.id === auto.id.current);
  const topic = draft.text.trim().slice(0, 2000);
  const inAgenda = data.agenda.some((x) => !x.doneAt && x.text === topic);
  const toAgenda = () => {
    auto.saveNow();
    store.upsert('agenda', { text: topic });
    toast('Está na pauta da próxima consulta.');
  };
  return (
    <Section title="Para lembrar">
      <AutoText
        writing
        minRows={3}
        value={draft.text}
        maxLength={20000}
        onChange={(text) => setDraft({ ...draft, text })}
        ariaLabel={`O que você quer lembrar ${what === 'mês' ? 'deste mês' : 'desta semana'}`}
        placeholder={what === 'mês' ? 'O que você quer lembrar deste mês?' : 'O que você quer lembrar desta semana?'}
      />
      <p className="xs faint" style={{ margin: '8px 0 0' }}>
        Opcional e salvo automaticamente. Se você reescrever depois, a versão anterior fica guardada como camada.
      </p>
      {draft.text.trim().length > 3 && (
        <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
          <button
            className="btn secondary sm"
            onClick={() => {
              auto.saveNow();
              navigate(`/mapa/descoberta/nova?texto=${encodeURIComponent(draft.text.trim())}`);
            }}
          >
            <Lightbulb size={15} /> Guardar como descoberta
          </button>
          <button className="btn secondary sm" disabled={inAgenda} onClick={toAgenda}>
            <MessagesSquare size={15} /> {inAgenda ? 'Está na pauta' : 'Levar para a consulta'}
          </button>
        </div>
      )}
      <Layers layers={saved?.layers ?? []} />
    </Section>
  );
}
