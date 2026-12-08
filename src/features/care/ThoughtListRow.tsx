/**
 * Um registro de pensamentos de morte ou autolesão numa lista (início, Diário, calendário).
 * Visual próprio — borda e ícone —, para não se confundir com um registro de humor.
 */
import { HeartHandshake } from 'lucide-react';
import { navigate } from '../../app/router';
import type { HardThought } from '../../domain/schema';
import { THOUGHT_LABELS } from '../../domain/thoughts';
import { timeLabel } from '../journal/Journal';
import { fmtDate } from '../../ui/components';

export function ThoughtListRow({ x, withDate }: { x: HardThought; withDate?: boolean }) {
  return (
    <button className="list-row thought-row" onClick={() => navigate(`/guia/pensamentos/${x.id}`)}>
      <span className="vmark" style={{ width: 22, height: 22, background: 'var(--surface-2)', color: 'var(--danger)' }} aria-hidden>
        <HeartHandshake size={13} />
      </span>
      <div className="grow">
        <div className="title">Pensamentos de morte ou de me machucar</div>
        <div className="meta">{x.kinds.map((k) => THOUGHT_LABELS[k]).join(' · ')}</div>
        {x.helped.trim() && <div className="xs muted" style={{ marginTop: 2 }}>O que ajudou: {x.helped.trim()}</div>}
      </div>
      <span className="xs faint" style={{ whiteSpace: 'nowrap' }}>
        {withDate ? `${fmtDate(x.at.slice(0, 10), { short: true })} · ` : ''}
        {timeLabel(x.at, x.timePrecision)}
      </span>
    </button>
  );
}
