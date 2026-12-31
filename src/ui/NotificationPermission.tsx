import { useEffect, useSyncExternalStore } from 'react';
import { BellOff } from 'lucide-react';
import { onAppResume } from '../platform/lifecycle';
import { openNotificationSettings } from '../platform/native';
import { notificationPermission, type PermissionState } from '../platform/reminders';
import { toast } from '../app/toast';

/* Um só estado para o app inteiro: quem agenda e quem mostra a tela veem a mesma resposta. */
let current: PermissionState | null = null;
const listeners = new Set<() => void>();
const update = (p: PermissionState) => {
  if (p === current) return;
  current = p;
  listeners.forEach((l) => l());
};
const refresh = () => void notificationPermission().then(update);

/** Pergunta, se o Android ainda permitir perguntar. true = pode avisar (ou não é um celular). */
export async function requestNotifications(): Promise<boolean> {
  const p = await notificationPermission(true);
  update(p);
  return p !== 'denied';
}

/** A permissão atual, relida quando a pessoa volta ao app (por exemplo, das configurações). */
export function useNotificationPermission(): PermissionState | null {
  useEffect(() => {
    refresh();
    return onAppResume(refresh);
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/** Há um lembrete ligado que o Android não vai mostrar. */
export const isBlocked = (p: PermissionState | null) => p === 'denied' || p === 'prompt';

/**
 * O lembrete está ligado, mas o Android não permite avisos: negado, ou nunca perguntado neste celular
 * (dados restaurados de um backup). O Android só pergunta uma ou duas vezes; depois, só pelas configurações.
 */
export function PermissionNeeded() {
  return (
    <div className="notice small row" role="alert" style={{ alignItems: 'flex-start' }}>
      <BellOff size={17} aria-hidden style={{ flex: 'none', marginTop: 2 }} />
      <div className="grow">
        <div>O Android ainda não permite que o Palimpsesto mostre avisos, então este lembrete não vai aparecer.</div>
        <button
          className="btn secondary sm"
          style={{ marginTop: 8 }}
          onClick={async () => {
            if (await requestNotifications()) return;
            if (!(await openNotificationSettings())) toast('Abra Configurações → Apps → Palimpsesto → Notificações.', 6000);
          }}
        >
          Permitir avisos
        </button>
      </div>
    </div>
  );
}
