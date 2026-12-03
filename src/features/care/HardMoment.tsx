/**
 * "Dia difícil" (1.15): um painel de apoio aberto pelo atalho do início e pelo botão do
 * Guia. Reúne, a um toque, o plano de segurança, o que já ajudou em dias difíceis, o
 * registro de pensamentos de morte e autolesão e o CVV. Em vez de um botão de alerta
 * fixo — que estaria na tela todo dia e à vista de quem olhar o celular —, o acesso fica
 * onde se procura ajuda, e só aparece quando chamado.
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { ChevronRight, HeartHandshake, LifeBuoy, Phone, ShieldCheck } from 'lucide-react';
import { navigate } from '../../app/router';
import { useData } from '../../app/store';
import { Sheet } from '../../ui/components';
import { openHardDay } from '../today/Today';

const Ctx = createContext<() => void>(() => {});
/** Abre o painel "Dia difícil" de qualquer tela. */
export const useHardMoment = () => useContext(Ctx);

export function HardMomentProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Ctx.Provider value={() => setOpen(true)}>
      {children}
      <HardMomentSheet open={open} onClose={() => setOpen(false)} />
    </Ctx.Provider>
  );
}

function HardMomentSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const data = useData();
  const plan = data.safetyPlans[0];
  const go = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const row = (icon: ReactNode, title: string, meta: string, onClick: () => void) => (
    <button className="list-row" onClick={go(onClick)}>
      <span className="ico-tile" aria-hidden>
        {icon}
      </span>
      <div className="grow">
        <div className="title">{title}</div>
        <div className="meta">{meta}</div>
      </div>
      <ChevronRight className="chev" size={18} />
    </button>
  );
  return (
    <Sheet open={open} onClose={onClose} title="Dia difícil">
      <div className="stack lg">
        <p className="small muted" style={{ margin: 0 }}>
          Do que você precisa agora? Tudo aqui é seu e fica só neste aparelho.
        </p>
        <div className="list">
          {row(<ShieldCheck size={18} strokeWidth={1.8} />, 'Meu plano de segurança', plan ? 'Sinais, o que ajuda, quem chamar' : 'Montar com calma — de preferência com quem te acompanha', () => navigate('/guia/plano'))}
          {row(<LifeBuoy size={18} strokeWidth={1.8} />, 'O que já me ajuda em dias difíceis', 'Estratégias, descobertas e cartas que você reuniu', openHardDay)}
          {row(<HeartHandshake size={18} strokeWidth={1.8} />, 'Pensamentos de morte ou de me machucar', 'Registrar, ver o histórico e o apoio', () => navigate('/guia/pensamentos/novo'))}
        </div>
        <a className="btn primary block" href="tel:188">
          <Phone size={16} /> Conversar com o CVV (188, 24 h, gratuito)
        </a>
        <p className="xs faint" style={{ margin: 0 }}>
          Em perigo agora: <a href="tel:192">192</a> (SAMU) ou uma UPA ou pronto-socorro.
        </p>
      </div>
    </Sheet>
  );
}
