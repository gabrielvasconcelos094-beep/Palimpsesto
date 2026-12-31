import { useState } from 'react';
import { Plus } from 'lucide-react';
import { navigate } from '../../app/router';
import { store, useData } from '../../app/store';
import { RING_ORDER, stateAt } from '../../domain/relations';

/* ------------------------------------------------------------------ */
/* Pessoas nos registros                                               */
/* ------------------------------------------------------------------ */

/** Escolher pessoas num registro; dá para acrescentar alguém pelo nome. */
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

/** As pessoas de um registro, na leitura: cada nome leva à página dela. */
export function PeopleField({ ids }: { ids: string[] }) {
  const all = useData().people;
  const list = ids.map((id) => all.find((p) => p.id === id)).filter((p) => !!p);
  if (!list.length) return null;
  return (
    <div>
      <dt>{list.length === 1 ? 'Pessoa' : 'Pessoas'}</dt>
      <dd className="chips">
        {list.map((p) => (
          <button key={p.id} className="chip" onClick={() => navigate(`/mapa/pessoa/${p.id}`)}>
            {p.name}
          </button>
        ))}
      </dd>
    </div>
  );
}
