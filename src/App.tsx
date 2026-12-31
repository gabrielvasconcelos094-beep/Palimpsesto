import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { BarChart3, BookOpen, Compass, Map as MapIcon, Sun } from 'lucide-react';
import { closeTopOverlay } from './app/overlays';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { canGoBack, goBack, navigate, useRoute } from './app/router';
import { store, useStoreState } from './app/store';
import { useApplyTheme } from './app/theme';
import { dismissToast, useToast } from './app/toast';
import { AssessmentPage, SafetyPlanPage } from './features/care/Care';
import { AppointmentPage } from './features/care/Appointments';
import { MedicationPage } from './features/care/Medications';
import { ThoughtsPage } from './features/care/Thoughts';
import { HardMomentProvider } from './features/care/HardMoment';
import { exitApp, onAppPause, onAppResume, onBackButton } from './platform/lifecycle';
import { clearExportCache, setPrivacyScreen } from './platform/native';
import { syncToday, syncWidgets, todayPlant, widgetAppearanceKey, Widgets } from './platform/widgets';
import { useNotificationPermission } from './ui/NotificationPermission';
import { dailyPlan, letterPlan } from './domain/nudges';
import { dayKey } from './domain/util';
import { onReminderTap, remindersKey, syncAllReminders, syncNotices } from './platform/reminders';
import { routeForWidgetAction } from './app/widgetActions';
import { Today } from './features/today/Today';
import { Journal } from './features/journal/Journal';
import { ExperienceEditor } from './features/journal/ExperienceEditor';
import { EventPage } from './features/journal/EventEditor';
import { MapHome, QuestionPage, SectionPage } from './features/map/MapPages';
import { PersonPage } from './features/map/Relations';
import { DiscoveryPage } from './features/map/Discoveries';
import { GuideHome } from './features/guide/GuideHome';
import { ItemPage } from './features/guide/Repertoire';
import { SituationPage } from './features/guide/Situations';
import { LetterPage } from './features/guide/Letters';
import { AboutPage, EmotionsPage, IndicatorsPage, ScalePage, SettingsHome } from './features/settings/Settings';
import { LockScreen, PrivacyPage } from './features/settings/Privacy';
import { Onboarding } from './features/onboarding/Onboarding';
import { Dialog } from './ui/components';

/**
 * Telas pesadas e menos usadas são carregadas sob demanda (gráficos e estatísticas da
 * Trajetória, temas, dados/importação, busca, perfis de emoção): o pacote inicial fica
 * menor e o app abre mais rápido em aparelhos modestos.
 */
function lazyNamed<M extends Record<string, unknown>, K extends keyof M>(load: () => Promise<M>, name: K) {
  return lazy(async () => ({ default: (await load())[name] as ComponentType }));
}
const loadTrajectory = () => import('./features/trajectory/Trajectory');
const Trajectory = lazyNamed(loadTrajectory, 'Trajectory');
const TrajectoryCategory = lazyNamed(() => import('./features/trajectory/categories'), 'TrajectoryCategory');
const loadEmotionGuide = () => import('./features/guide/EmotionGuide');
const EmotionProfilePage = lazyNamed(loadEmotionGuide, 'EmotionProfilePage');
const EmotionsListPage = lazyNamed(loadEmotionGuide, 'EmotionsListPage');
const SearchPage = lazyNamed(() => import('./features/search/SearchPage'), 'SearchPage');
const loadThemes = () => import('./features/settings/Themes');
const ThemesPage = lazyNamed(loadThemes, 'ThemesPage');
const ThemeEditorPage = lazyNamed(loadThemes, 'ThemeEditorPage');
const ReviewPage = lazyNamed(() => import('./features/trajectory/Review'), 'ReviewPage');
const DataPage = lazyNamed(() => import('./features/settings/DataPage'), 'DataPage');

const TABS = [
  { path: '/', label: 'Hoje', icon: Sun },
  { path: '/diario', label: 'Diário', icon: BookOpen },
  { path: '/mapa', label: 'Mapa', icon: MapIcon },
  { path: '/guia', label: 'Guia', icon: Compass },
  { path: '/trajetoria', label: 'Trajetória', icon: BarChart3 },
];

function Screen() {
  const { parts } = useRoute();
  const [a, b] = parts;
  switch (a) {
    case undefined:
      return <Today />;
    case 'diario':
      if (b === 'experiencia') return <ExperienceEditor />;
      if (b === 'acontecimento') return <EventPage />;
      return <Journal />;
    case 'mapa':
      if (b === 'ficha') return <SectionPage />;
      if (b === 'pergunta') return <QuestionPage />;
      if (b === 'descoberta') return <DiscoveryPage />;
      if (b === 'pessoa') return <PersonPage />;
      return <MapHome />;
    case 'guia':
      if (b === 'item') return <ItemPage />;
      if (b === 'situacao') return <SituationPage />;
      if (b === 'carta') return <LetterPage />;
      if (b === 'questionario') return <AssessmentPage />;
      if (b === 'plano') return <SafetyPlanPage />;
      if (b === 'pensamentos') return <ThoughtsPage />;
      if (b === 'consulta') return <AppointmentPage />;
      if (b === 'remedio') return <MedicationPage />;
      if (b === 'emocoes') return <EmotionsListPage />;
      if (b === 'emocao') return <EmotionProfilePage />;
      return <GuideHome />;
    case 'busca':
      return <SearchPage />;
    case 'trajetoria':
      if (b === 'releitura') return <ReviewPage />;
      return b ? <TrajectoryCategory /> : <Trajectory />;
    case 'ajustes':
      if (b === 'temas') return <ThemesPage />;
      if (b === 'tema') return <ThemeEditorPage />;
      if (b === 'escala') return <ScalePage />;
      if (b === 'emocoes') return <EmotionsPage />;
      if (b === 'indicadores') return <IndicatorsPage />;
      if (b === 'dados') return <DataPage />;
      if (b === 'privacidade') return <PrivacyPage />;
      if (b === 'sobre') return <AboutPage />;
      return <SettingsHome />;
    default:
      return <Today />;
  }
}

/**
 * Os dados existem, mas o aparelho não conseguiu lê-los agora. Abrir "vazio" seria assustador
 * e perigoso (a próxima gravação apagaria o que está lá): o app espera e não grava nada.
 */
function LoadFailed({ detail }: { detail: string }) {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    await store.load();
    setBusy(false);
  };
  return (
    <div className="page no-nav" role="alert" style={{ paddingTop: 72, maxWidth: 520, margin: '0 auto' }}>
      <h1 className="page-title">Não consegui abrir seus dados agora</h1>
      <p className="muted" style={{ marginTop: 14 }}>
        O aparelho não deixou ler o arquivo. Ele não foi apagado nem alterado, e nada será gravado por cima dele. Costuma ser passageiro: tente de novo, ou feche o app e
        reinicie o aparelho.
      </p>
      <p className="muted">Não desinstale o app nem limpe os dados dele: isso, sim, apagaria seus registros.</p>
      <button className="btn primary" style={{ marginTop: 12 }} disabled={busy} onClick={retry}>
        {busy ? 'Tentando…' : 'Tentar de novo'}
      </button>
      <p className="xs faint" style={{ marginTop: 22 }}>
        Detalhe técnico: {detail}
      </p>
    </div>
  );
}

/** Gravação falhou: precisa ser visível em qualquer tela, ou a pessoa segue escrevendo à toa. */
function SaveFailed({ detail, raised }: { detail: string | null; raised: boolean }) {
  return (
    <div className={`save-failed${raised ? ' raised' : ''}`} role="alert">
      <div className="grow">
        <strong>Suas últimas alterações não foram salvas.</strong> Não feche o app. Verifique se há espaço livre no aparelho.
        {detail && <div className="xs">{detail}</div>}
      </div>
      <button className="toast-action" onClick={() => void store.flush()}>
        Tentar de novo
      </button>
    </div>
  );
}

function BottomNav() {
  const { parts } = useRoute();
  const current = '/' + (parts[0] ?? '');
  // A navegação só aparece nas telas principais; telas internas têm "voltar".
  if (parts.length > 1 || parts[0] === 'ajustes' || parts[0] === 'busca') return null;
  return (
    <nav className="nav" aria-label="Navegação principal">
      <div className="nav-inner">
        {TABS.map((t) => (
          <button key={t.path} aria-current={current === t.path ? 'page' : undefined} onClick={() => navigate(t.path, { replace: true })}>
            <t.icon size={21} strokeWidth={current === t.path ? 2 : 1.6} />
            {t.label}
          </button>
        ))}
      </div>
    </nav>
  );
}

/**
 * Chave da tela: muda a cada registro diferente, mas é mantida quando um
 * editor novo (/nova) passa a ter id (/<id>) — assim o editor não é remontado.
 */
function useScreenKey(route: ReturnType<typeof useRoute>) {
  const ref = useRef<{ path: string; key: string; n: number }>({ path: route.path, key: route.path, n: 0 });
  if (route.path !== ref.current.path) {
    const prevParts = ref.current.path.split('/').filter(Boolean);
    const wasNew = /^(nova|novo)$/.test(prevParts[prevParts.length - 1] ?? '');
    const sameKind = prevParts.slice(0, -1).join('/') === route.parts.slice(0, -1).join('/');
    const keep = route.replaced && wasNew && sameKind;
    // Cada abertura ganha uma chave própria: depois de "nova → <id>" (mesma chave), abrir
    // "nova" de novo precisa remontar o editor, e não reaproveitar o que acabou de ser salvo.
    const n = ref.current.n + 1;
    ref.current = { path: route.path, key: keep ? ref.current.key : `${route.path}#${n}`, n };
  }
  return ref.current.key;
}

export function App() {
  const st = useStoreState();
  useApplyTheme(st.data.preferences);
  const message = useToast();
  const route = useRoute();
  // null = ainda não decidido: segue a configuração (evita mostrar o conteúdo antes do PIN).
  const [lockedState, setLocked] = useState<boolean | null>(null);
  const locked = lockedState ?? st.device.lock.enabled;
  const screenKey = useScreenKey(route);
  const hiddenAt = useRef<number | null>(null);
  const lockRef = useRef(st.device.lock);
  lockRef.current = st.device.lock;

  // Bloqueio ao carregar (o estado do dispositivo chega depois do primeiro render).
  const lockedOnce = useRef(false);
  useEffect(() => {
    if (st.ready && !lockedOnce.current) {
      lockedOnce.current = true;
      setLocked((l) => l ?? st.device.lock.enabled);
      void setPrivacyScreen(st.device.privacyScreen);
    }
  }, [st.ready, st.device.lock.enabled, st.device.privacyScreen]);

  // Widgets: mantém a aparência (tema, estilo, símbolos, nomes) em dia no lado nativo.
  const prefs = st.data.preferences;
  const appearanceKey = widgetAppearanceKey(prefs);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  useEffect(() => {
    if (!st.ready) return;
    const t = setTimeout(() => void syncWidgets(prefsRef.current).catch(() => {}), 500);
    return () => clearTimeout(t);
  }, [st.ready, appearanceKey]);

  // Widget da planta do dia: o resultado de hoje (ou nada), escondido com PIN ativado.
  const [dayTick, setDayTick] = useState(() => dayKey(new Date()));
  const plant = st.ready ? todayPlant(st.data.moodEntries, dayTick, st.data.preferences.valenceLabels, st.device.lock.enabled) : null;
  const plantKey = plant ? JSON.stringify(plant) : '';
  useEffect(() => {
    if (!plant) return;
    const t = setTimeout(() => void syncToday(plant).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [plantKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lembretes de consulta: abre a consulta ao tocar e mantém as notificações agendadas
  // iguais às consultas — ao abrir e sempre que elas mudarem por qualquer caminho
  // (apagar tudo, importar, restaurar, desfazer uma exclusão).
  const remindersOnce = useRef(false);
  useEffect(() => {
    if (!st.ready || remindersOnce.current) return;
    remindersOnce.current = true;
    // Arquivos exportados (backups, PDFs) de uma sessão anterior não ficam no cache.
    void clearExportCache();
    void onReminderTap({
      appointment: (id) => navigate(`/guia/consulta/${id}`),
      letter: (id) => navigate(`/guia/carta/${id}`),
      daily: () => setWidgetAction('mood/new'), // mesmo caminho dos widgets: espera o desbloqueio
    });
  }, [st.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  // Permissão dada (ou retirada) nas configurações do Android com o app aberto: agenda de novo.
  const perm = useNotificationPermission();
  const apptKey = remindersKey(st.data.appointments);
  const apptRef = useRef(st.data.appointments);
  apptRef.current = st.data.appointments;
  useEffect(() => {
    if (!st.ready) return;
    const t = setTimeout(() => void syncAllReminders(apptRef.current), 400);
    return () => clearTimeout(t);
  }, [st.ready, apptKey, perm]);

  // Lembrete diário (opcional): os próximos dias, sem o de hoje se já houver registro.
  const daily = st.device.dailyReminder;
  const loggedToday = st.ready && st.data.moodEntries.some((m) => m.at.startsWith(dayTick));
  useEffect(() => {
    if (!st.ready) return;
    const t = setTimeout(() => void syncNotices('diario', dailyPlan(daily, loggedToday)), 600);
    return () => clearTimeout(t);
  }, [st.ready, daily.enabled, daily.time, loggedToday, dayTick, perm]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cartas com aviso no dia de abrir.
  const letters = letterPlan(st.data.letters);
  const letterKey = letters.map((l) => `${l.id}@${l.at.getTime()}`).join();
  useEffect(() => {
    if (!st.ready) return;
    const t = setTimeout(() => void syncNotices('cartas', letters), 700);
    return () => clearTimeout(t);
  }, [st.ready, letterKey, perm]); // eslint-disable-line react-hooks/exhaustive-deps

  // Toques nos widgets: guarda a ação e só a executa com o app desbloqueado.
  const [widgetAction, setWidgetAction] = useState<string | null>(null);
  useEffect(() => {
    let off: (() => void) | undefined;
    Widgets.consumeLaunchAction().then((r) => r.action && setWidgetAction(r.action)).catch(() => {});
    Widgets.addListener('widgetAction', (e) => setWidgetAction(e.action)).then((h) => (off = () => void h.remove())).catch(() => {});
    return () => off?.();
  }, []);
  useEffect(() => {
    if (!widgetAction || !st.ready || locked || !st.device.onboardingDone) return;
    const to = routeForWidgetAction(widgetAction);
    setWidgetAction(null);
    if (to) navigate(to);
  }, [widgetAction, st.ready, locked, st.device.onboardingDone]);

  // Grava pendências ao sair; bloqueia de novo após o tempo configurado.
  useEffect(() => {
    const offPause = onAppPause(() => {
      void store.flush();
      hiddenAt.current = Date.now();
    });
    const offResume = onAppResume(() => {
      setDayTick(dayKey(new Date())); // o dia pode ter virado com o app em segundo plano
      const l = lockRef.current;
      if (l.enabled && hiddenAt.current !== null && Date.now() - hiddenAt.current >= l.timeoutSec * 1000) setLocked(true);
      hiddenAt.current = null;
    });
    const offBack = onBackButton(() => {
      if (closeTopOverlay()) return;
      if (canGoBack()) return goBack();
      if (route.path !== '/') return navigate('/', { replace: true });
      exitApp();
    });
    return () => {
      offPause();
      offResume();
      offBack();
    };
  }, [route.path]);

  if (st.loadError !== null) return <LoadFailed detail={st.loadError} />;
  if (!st.ready) return <div className="lock" aria-busy="true" />;
  if (locked && st.device.lock.enabled) return <LockScreen onUnlock={() => setLocked(false)} />;
  if (!st.device.onboardingDone) return <Onboarding />;

  return (
    <div className="app">
      <HardMomentProvider>
        <ErrorBoundary resetKey={route.path}>
          <Suspense fallback={null}>
            <Screen key={screenKey} />
          </Suspense>
        </ErrorBoundary>
      </HardMomentProvider>
      <BottomNav />
      {st.saveStatus === 'error' && <SaveFailed detail={st.saveError} raised={!!message} />}
      {message && (
        <div className="toast" role="status">
          <span>{message.text}</span>
          {message.action && (
            <button
              className="toast-action"
              onClick={() => {
                message.action!.run();
                dismissToast();
              }}
            >
              {message.action.label}
            </button>
          )}
        </div>
      )}
      <Dialog
        open={!!st.recoveryNotice}
        onClose={() => store.clearRecoveryNotice()}
        title="Recuperação de dados"
        actions={
          <button className="btn primary" onClick={() => store.clearRecoveryNotice()}>
            Entendi
          </button>
        }
      >
        {st.recoveryNotice}
      </Dialog>
    </div>
  );
}
