import { Brand, Navigation, type NavItemConfig } from './industrial/Navigation';
import './industrial/industrial.css';
import { QuickFind } from './industrial/QuickFind';
import { ViewBoundary } from './industrial/ViewBoundary';
import { StartupScreen } from './industrial/StartupScreen';
import { ViewSkeleton } from './industrial/ViewSkeleton';
import { prefersReducedMotion, reveal } from './industrial/motion';
import { canReportHse } from './lib/hse';
import { identity as assistantIdentity } from './assistant/identity';
import { HsePanel } from './components/HsePanel';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import {
  matchPath,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router';
import {
  Warehouse,
  BookUser,
  Building2,
  ClipboardCheck,
  ChartGantt,
  TriangleAlert,
  MessageSquare,
  PhoneCall,
  Users,
  Search,
  LogOut,
  Workflow,
  X,
} from 'lucide-react';
import {
  api,
  clearTokens,
  getAccessToken,
  subscribeToEvents,
  TENANT_ROLE_TEXT, PROJECT_ROLE_TEXT,
  type AuthUser,
  type LiveHseEvent,
  type ProjectItem,
  type TenantUserItem,
} from './lib/api';

// Share the entire import (including Vite's stylesheet preload) between hover,
// focus and navigation. Only render a failure when the user opens that view.
function lazyPanel<T extends ComponentType<any>>(loader: () => Promise<{ default: T }>) {
  let request: ReturnType<typeof loader> | undefined;
  const load = () => (request ??= loader());
  return [lazy(load), load] as const;
}

const LoginPage = lazy(() => import('./components/LoginPage').then(m => ({ default: m.LoginPage })));
const FloatingAssistant = lazy(() => import('./assistant/Assistant'));
const DevTestPage = lazy(() => import('./components/DevTestPage').then(m => ({ default: m.DevTestPage })));
const [ErpPanel, loadErpPanel] = lazyPanel(() =>
  import('./components/ErpPanel').then(m => ({ default: m.ErpPanel })));
const [ProjectsPanel, loadProjectsPanel] = lazyPanel(() =>
  import('./components/ProjectsPanel').then(m => ({ default: m.ProjectsPanel })));
const [UsersPanel, loadUsersPanel] = lazyPanel(() =>
  import('./components/UsersPanel').then(m => ({ default: m.UsersPanel })));
const [AssistantPanel, loadAssistantPanel] = lazyPanel(() =>
  import('./components/AssistantPanel').then(m => ({ default: m.AssistantPanel })));
const [WhatsappWebPanel, loadWhatsappWebPanel] = lazyPanel(() =>
  import('./components/WhatsappWebPanel').then(m => ({ default: m.WhatsappWebPanel })));
const [CallsInboxPanel, loadCallsInboxPanel] = lazyPanel(() =>
  import('./components/CallsInboxPanel').then(m => ({ default: m.CallsInboxPanel })));
const [ContactsPanel, loadContactsPanel] = lazyPanel(() =>
  import('./components/ContactsPanel').then(m => ({ default: m.ContactsPanel })));
const [AutomationsPanel, loadAutomationsPanel] = lazyPanel(() =>
  import('./components/AutomationsPanel').then(m => ({ default: m.AutomationsPanel })));
const [RealPlanningView, loadRealPlanningView] = lazyPanel(() =>
  import('./planning/RealPlanningView').then(m => ({ default: m.RealPlanningView })));
const [LookaheadPlanningPanel, loadLookaheadPlanningPanel] = lazyPanel(() =>
  import('./planning/LookaheadPlanningPanel').then(m => ({ default: m.LookaheadPlanningPanel })));
const [LookaheadTemplatesPage, loadLookaheadTemplatesPage] = lazyPanel(() =>
  import('./planning/LookaheadTemplatesPanel').then(m => ({ default: m.LookaheadTemplatesPage })));

export type NavTab =
  | 'projects'
  | 'erp'
  | 'planning'
  | 'decisions'
  | 'automations'
  | 'contacts'
  | 'whatsapp'
  | 'calls'
  | 'templates'
  | 'users'
  | 'assistant';

const NAV_ITEMS: NavItemConfig[] = [
  { id: 'projects', to: '/', label: 'Obras y Edificios', icon: Building2, preload: loadProjectsPanel },
  { id: 'erp', to: '/erp', label: 'Abastecimiento ERP', icon: Warehouse, preload: loadErpPanel },
  { id: 'planning', to: '/portafolio', label: 'Planificación', icon: ChartGantt, preload: loadLookaheadPlanningPanel },
  { id: 'decisions', to: '/trabas', label: 'Trabas y Decisiones', icon: TriangleAlert, preload: loadRealPlanningView },
  { id: 'automations', to: '/automatizaciones', label: 'Automatizaciones', icon: Workflow, preload: loadAutomationsPanel },
  { id: 'templates', to: '/plantillas', label: 'Plantillas IA', icon: ClipboardCheck, preload: loadLookaheadTemplatesPage },
  { id: 'contacts', to: '/contactos', label: 'Contactos', icon: BookUser, preload: loadContactsPanel },
  { id: 'whatsapp', to: '/whatsapp', label: 'WhatsApp', icon: MessageSquare, preload: loadWhatsappWebPanel },
  { id: 'calls', to: '/llamadas', label: 'Llamadas', icon: PhoneCall, preload: loadCallsInboxPanel },
  { id: 'users', to: '/equipo', label: 'Equipo y permisos', icon: Users, preload: loadUsersPanel },
  { id: 'assistant', to: '/consultas', label: 'Consultas rápidas', icon: Search, preload: loadAssistantPanel },
];

// js-index-maps: O(1) lookup for header title and section -> path mapping
const NAV_LABEL_BY_ID = new Map<NavTab, string>(NAV_ITEMS.map((item) => [item.id, item.label]));
const NAV_PATH_BY_ID = new Map<NavTab, string>(NAV_ITEMS.map((item) => [item.id, item.to]));

const PROJECT_ROUTE = '/obras/:projectId';
const DECISION_ROUTE = '/obras/:projectId/decisiones/:constraintId';

const AUTH_LOADING_FALLBACK = <StartupScreen />;
const EMPTY_WORKSPACE = { projects: [], users: [] };

function resolveActiveTab(pathname: string): NavTab {
  if (matchPath(DECISION_ROUTE, pathname)) return 'decisions';
  if (matchPath(PROJECT_ROUTE, pathname)) return 'planning';
  return NAV_ITEMS.find(item => matchPath(item.to, pathname))?.id ?? 'projects';
}

export function App() {
  const location = useLocation();
  const routerNavigate = useNavigate();

  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [workspaceData, setWorkspaceData] = useState<{ projects: ProjectItem[]; users: TenantUserItem[] }>();
  const { projects, users } = workspaceData ?? EMPTY_WORKSPACE;
  const [workspace, setWorkspace] = useState<'loading' | 'ready' | 'error'>('loading');
  const [assistantRevision, refreshView] = useState(0);
  const [planningTab, setPlanningTab] = useState<'lookahead' | 'gantt'>('lookahead');
  const [liveToast, setLiveToast] = useState<{
    text: string;
    kind: 'constraint' | 'notification' | 'mission';
  } | null>(null);

  const [projectSlot, setProjectSlot] = useState<HTMLDivElement | null>(null);
  const [reportSlot, setReportSlot] = useState<HTMLDivElement | null>(null);
  const path = location.pathname;
  const activeTab = resolveActiveTab(path);
  const userId = user?.id ?? null;
  const previousTab = useRef(activeTab);
  const workspaceVersion = useRef(0);

  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (liveToast) return reveal(notice.current);
  }, [liveToast]);

  // A section can be reopened from a project anchor, a chat link or search
  // without changing the pathname. Let anchored destinations scroll themselves.
  const previousPath = useRef(path);
  useEffect(() => {
    const samePage = previousPath.current === path;
    previousPath.current = path;
    if (!location.hash) {
      window.scrollTo({ top: 0, behavior: samePage && !prefersReducedMotion() ? 'smooth' : 'instant' });
    }
  }, [path, location.hash, location.key]);

  // rerender-dependencies: depend on primitive userId rather than user object reference
  useEffect(() => {
    if (!userId) return;
    return subscribeToEvents((data) => {
      try {
        const evt = JSON.parse(data) as LiveHseEvent;
        window.dispatchEvent(new CustomEvent('destraba:sse-event', { detail: evt }));
        if (evt.type === 'constraint_created') {
          setLiveToast({
            text: `${evt.folio ? `[${evt.folio}] ` : ''}${evt.title}`,
            kind: 'constraint',
          });
        } else if (evt.type === 'notifications_dispatched') {
          setLiveToast({
            text: `${evt.folio ? `[${evt.folio}] ` : ''}${evt.title}`,
            kind: 'notification',
          });
        } else if (evt.type === 'mission_updated') {
          setLiveToast({
            text: `${evt.folio ? `[${evt.folio}] ` : ''}${evt.title}`,
            kind: 'mission',
          });
        }
      } catch {
        // ignore malformed SSE event
      }
    }, () => window.dispatchEvent(new Event('destraba:stream-open')));
  }, [userId]);

  const navigateTo = useCallback(
    (next: string, section?: NavTab) => {
      const target =
        next === '/' && section && section !== 'projects'
          ? NAV_PATH_BY_ID.get(section) || next
          : next;
      routerNavigate(target);
    },
    [routerNavigate],
  );

  // Navigation, order polling and post-save refreshes may complete out of order.
  const loadWorkspaceData = useCallback(async (refreshIdentity = true, background = false) => {
    const version = ++workspaceVersion.current;
    if (!background) setWorkspace('loading');
    try {
      const [p, u, me] = await Promise.all([
        api.listProjects(), api.listUsers(), refreshIdentity ? api.me() : undefined,
      ]);
      if (version !== workspaceVersion.current) return;
      if (me) setUser(me);
      setWorkspaceData({ projects: p, users: u });
      setWorkspace('ready');
    } catch (error) {
      if (version !== workspaceVersion.current) return;
      // A background refresh may have superseded a navigation read. Keep
      // usable data on screen, but never leave the superseded load pending.
      setWorkspace(current => background && current === 'ready' ? current : 'error');
      throw error;
    }
  }, []);

  useEffect(() => {
    const changed = previousTab.current !== activeTab;
    previousTab.current = activeTab;
    if (userId && changed && ['users', 'projects'].includes(activeTab)) {
      void loadWorkspaceData().catch(() => undefined);
    }
  }, [userId, activeTab, loadWorkspaceData]);

  const clearWorkspace = useCallback(() => {
    ++workspaceVersion.current;
    clearTokens();
    setUser(null);
    setLiveToast(null);
    setWorkspaceData(undefined);
    setWorkspace('loading');
  }, []);

  // Start identity and workspace reads in parallel when a token is present.
  useEffect(() => {
    if (!getAccessToken()) {
      setCheckingAuth(false);
      return;
    }

    let cancelled = false;
    Promise.all([api.me(), loadWorkspaceData(false).catch(() => undefined)])
      .then(([me]) => {
        if (cancelled) return;
        setUser(me);
      })
      .catch(() => {
        // Project data may have arrived before the session check failed.
        if (!cancelled) clearWorkspace();
      })
      .finally(() => {
        if (!cancelled) setCheckingAuth(false);
      });

    return () => {
      cancelled = true;
      ++workspaceVersion.current;
    };
  }, [clearWorkspace, loadWorkspaceData]);

  const handleLoginSuccess = useCallback(
    async (loggedUser: AuthUser) => {
      setUser(loggedUser);
      await loadWorkspaceData(false).catch(() => undefined);
    },
    [loadWorkspaceData],
  );

  const handleLogout = useCallback(async () => {
    await api.logout().catch(() => undefined);
    clearWorkspace();
    routerNavigate('/', { replace: true });
  }, [clearWorkspace, routerNavigate]);

  async function refreshAfterAction(action: string) {
    if (/project|building|working_hours|material|dispatch|user|assign_role|notifications/.test(action)) {
      await loadWorkspaceData(true, true);
    }
    // Detail panels own their query state. Only reload the affected panel.
    if ((['planning','decisions'].includes(activeTab) && /^(planning|weekly|lookahead)_/.test(action)) ||
        (activeTab === 'contacts' && action.includes('contact')) ||
        (activeTab === 'automations' && /automation|mission/.test(action)) ||
        (isFullBleed && /call|whatsapp|channel/.test(action))) {
      refreshView(value => value + 1);
    }
  }

  if (checkingAuth) {
    return AUTH_LOADING_FALLBACK;
  }

  if (!user) {
    return (
      <Suspense fallback={AUTH_LOADING_FALLBACK}>
        <LoginPage onSuccess={handleLoginSuccess} />
      </Suspense>
    );
  }

  if (matchPath('/dev-test/erp', path)) return <Navigate to="/erp" replace />;
  const erpProjects = projects.filter(p => p.erpName);
  if (matchPath('/dev-test/*', path)) {
    return (
      <Suspense fallback={AUTH_LOADING_FALLBACK}>
        <DevTestPage
          user={user}
          projects={projects}
          onBackToApp={() => routerNavigate('/')}
        />
      </Suspense>
    );
  }

  const visibleItems = NAV_ITEMS.filter(item => item.id !== 'erp' || erpProjects.length);
  const isFullBleed = activeTab === 'whatsapp' || activeTab === 'calls';
  // Inboxes and other independently fetched panels can still open during a
  // workspace outage. Only hold views that would mistake missing data for an empty list.
  const needsWorkspace = ['projects', 'users', 'erp', 'planning', 'decisions'].includes(activeTab);
  const view = matchPath(DECISION_ROUTE, path) ? 'decision'
    : matchPath(PROJECT_ROUTE, path) ? 'project-plan' : activeTab;
  const loading = (
    <>
      {view === 'projects' && projectSlot &&
        createPortal(<ViewSkeleton view="sites" label="Cargando lista de obras…" />, projectSlot)}
      <ViewSkeleton view={view} label={`Cargando ${NAV_LABEL_BY_ID.get(activeTab)}…`} />
    </>
  );
  const planningRouteElement = <RealPlanningView user={user} projects={projects} navigate={navigateTo} />;

  const initials = user.fullName.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  return (
    <div className={`industrial ${isFullBleed ? 'dx-inbox' : ''}`} data-section={activeTab}>
      <header className="dx-header">
        <Brand />
        <span className="dx-company">{user.tenant.name}</span>
        <QuickFind items={visibleItems} projects={projects} />
        <div ref={setReportSlot} className="dx-report" />
        <div className="dx-account">
          <div className="dx-identity">
            <strong>{user.fullName}</strong>
            <span>{user.tenantRole === 'MEMBER' && user.projectRoles.length === 1
                ? [PROJECT_ROLE_TEXT[user.projectRoles[0].role] || user.projectRoles[0].role, projects[0]?.code].filter(Boolean).join(' · ')
                : TENANT_ROLE_TEXT[user.tenantRole] || user.tenantRole}</span>
          </div>
          <span className="dx-initials" title={user.fullName}>{initials}</span>
          <button type="button" aria-label="Cerrar sesión" title="Cerrar sesión"
            className="dx-icon" onClick={() => void handleLogout()}>
            <LogOut size={17} />
          </button>
        </div>
      </header>
      <Navigation active={activeTab} items={visibleItems}>
        <div ref={setProjectSlot} />
        {activeTab !== 'projects' && projects.length > 0 && (
          <div className="dx-picker">
            <h2>Obras <sup>{String(projects.length).padStart(2, '0')}</sup></h2>
            <div className="dx-sites">
              {projects.map(project => (
                <NavLink key={project.id} to={'/#obra-' + project.id} className="dx-site">
                  <code>{project.code}</code>
                  <strong>{project.name}</strong>
                  {project.location && <small>{project.location}</small>}
                </NavLink>
              ))}
            </div>
          </div>
        )}
      </Navigation>
      <div className="dx-content">
        {activeTab === 'projects' && user.projectRoles.some(r => r.role === 'SITE_CHIEF') &&
          <NavLink to="/trabas#bloqueos" className="lg:hidden flex items-center min-h-11 dx-blockers px-4">
            Ver bloqueos
          </NavLink>}
        <HsePanel actionSlot={reportSlot} key={user.id} user={user} projects={projects} users={users}
          decisions={!!matchPath('/trabas', path)}
          quickAction={activeTab === 'projects' || activeTab === 'decisions' ||
            (!isFullBleed && activeTab !== 'assistant' && user.projectRoles.some(r => r.role === 'HSE_OFFICER'))}
          onDecisions={() => routerNavigate('/trabas')} />

        {liveToast ? (
          <div role="status" ref={notice} className="dx-live px-4 lg:px-6 py-2 shrink-0 flex items-center justify-between gap-3 text-[12.5px]">
            <span className="min-w-0 truncate">{liveToast.text}</span>
            <div className="flex items-center gap-3 shrink-0">
              {liveToast.kind === 'notification' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveToast(null);
                      routerNavigate('/llamadas');
                    }}
                    className="underline"
                  >
                    Ver Llamadas
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveToast(null);
                      routerNavigate('/whatsapp');
                    }}
                    className="underline"
                  >
                    Ver WhatsApp
                  </button>
                </>
              ) : liveToast.kind === 'mission' ? (
                <button
                  type="button"
                  onClick={() => {
                    setLiveToast(null);
                    routerNavigate('/automatizaciones');
                  }}
                  className="underline"
                >
                  Ver en Automatizaciones
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setLiveToast(null);
                    routerNavigate('/trabas');
                  }}
                  className="underline"
                >
                  Ver en Trabas
                </button>
              )}
              <button type="button" aria-label="Cerrar aviso" onClick={() => setLiveToast(null)}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : null}

        <main>
          <h1 aria-live="polite" className={activeTab === 'projects' || activeTab === 'automations' || isFullBleed ? 'sr-only' : 'dx-title'}>
            {NAV_LABEL_BY_ID.get(activeTab)}
          </h1>
          {workspace === 'error' ? (
            <div role="alert" className="mb-4">
              No pudimos cargar las obras.{' '}
              <button className="underline" onClick={() => loadWorkspaceData().catch(() => {})}>
                Reintentar
              </button>
            </div>
          ) : null}

          {/* A new section needs its own Suspense boundary during router transitions.
              Keep it stable for inbox history, decisions and workspace refreshes. */}
          <ViewBoundary key={view === 'decision' ? 'decisions' : view} resetKey={location.key} loading={loading}>
            {needsWorkspace && !workspaceData ? (workspace === 'loading' && loading) : <Routes key={assistantRevision}>
              <Route
                path="/"
                element={
                  <ProjectsPanel projectSlot={projectSlot} user={user} projects={projects} onRefresh={loadWorkspaceData} />
                }
              />
              <Route path="/erp" element={<ErpPanel projects={erpProjects} />} />
              <Route path="/portafolio" element={(() => {
                const planningParams = new URLSearchParams(location.search);
                const planningProjectId = projects.find((p) => p.id === planningParams.get('projectId'))?.id || projects[0]?.id || '';
                const planningProject = projects.find((p) => p.id === planningProjectId) ?? projects[0];
                const planningBuildings = planningProject?.buildings ?? [];
                const planningBuildingId = planningBuildings.find((b) => b.id === planningParams.get('buildingId'))?.id || planningBuildings[0]?.id || '';
                const setPlanningSelection = (nextProjectId: string, nextBuildingId?: string) => {
                  const next = new URLSearchParams(location.search);
                  next.set('projectId', nextProjectId);
                  if (nextBuildingId) next.set('buildingId', nextBuildingId); else next.delete('buildingId');
                  next.delete('task');
                  routerNavigate(`/portafolio?${next.toString()}`);
                };
                return (
                <div className="space-y-4">
                  <div className="bg-white border border-[#E2E0D8] rounded-[10px] px-4 py-3">
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="flex flex-col gap-1 min-w-0 max-w-full">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6B7280]">Obra</span>
                        <div className="flex items-center gap-2 min-w-0 max-w-full">
                          <Building2 className="w-4 h-4 text-[#6B7280] shrink-0" />
                          <select
                            aria-label="Seleccionar obra"
                            value={planningProjectId}
                            onChange={(e) => {
                              const nextProject = projects.find((p) => p.id === e.target.value);
                              setPlanningSelection(e.target.value, nextProject?.buildings?.[0]?.id);
                            }}
                            className="min-h-10 px-3 rounded-[6px] border border-[#D4D2C9] bg-white text-[13px] font-medium text-[#17191C] min-w-0 max-w-full"
                          >
                            {projects.map((p) => (
                              <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
                            ))}
                          </select>
                        </div>
                      </label>
                      <label className="flex flex-col gap-1 min-w-0 max-w-full">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6B7280]">Edificio</span>
                        <select
                          aria-label="Seleccionar edificio"
                          value={planningBuildingId}
                          disabled={planningBuildings.length === 0}
                          onChange={(e) => setPlanningSelection(planningProjectId, e.target.value)}
                          className="min-h-10 px-3 rounded-[6px] border border-[#D4D2C9] bg-white text-[13px] font-medium text-[#17191C] min-w-[220px] max-w-full"
                        >
                          {planningBuildings.length === 0 ? (
                            <option value="">Sin edificios registrados</option>
                          ) : (
                            planningBuildings.map((b) => (
                              <option key={b.id} value={b.id}>{b.code} · {b.name}</option>
                            ))
                          )}
                        </select>
                      </label>
                    </div>
                  </div>

                  <div className="flex gap-1 border-b border-[#E2E0D8]">
                    <button
                      type="button"
                      onClick={() => setPlanningTab('lookahead')}
                      className={`px-4 py-2.5 text-[13px] font-medium border-b-2 -mb-px transition-colors ${planningTab === 'lookahead' ? 'border-[#132347] text-[#132347]' : 'border-transparent text-[#6B7280] hover:text-[#132347]'}`}
                    >
                      Partidas
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlanningTab('gantt')}
                      className={`px-4 py-2.5 text-[13px] font-medium border-b-2 -mb-px transition-colors ${planningTab === 'gantt' ? 'border-[#132347] text-[#132347]' : 'border-transparent text-[#6B7280] hover:text-[#132347]'}`}
                    >
                      Gantt y presupuesto
                    </button>
                  </div>
                  {planningTab === 'lookahead' ? (
                    <LookaheadPlanningPanel user={user} projects={projects} key={user.id + location.search} />
                  ) : planningRouteElement}
                </div>
                );
              })()} />
              <Route path="/trabas" element={planningRouteElement} />
              <Route path={PROJECT_ROUTE} element={planningRouteElement} />
              <Route path={DECISION_ROUTE} element={planningRouteElement} />
              <Route
                path="/automatizaciones"
                element={
                  <AutomationsPanel
                    currentUser={user}
                    projects={projects}
                    onOpenContacts={() => routerNavigate('/contactos')}
                  />
                }
              />
              <Route path="/plantillas" element={<LookaheadTemplatesPage user={user} />} />
              <Route
                path="/contactos"
                element={
                  <ContactsPanel
                    currentUser={user}
                    projects={projects}
                    onOpenAutomations={() => routerNavigate('/automatizaciones')}
                  />
                }
              />
              <Route path="/whatsapp" element={<WhatsappWebPanel projects={projects} users={users} />} />
              <Route path="/llamadas" element={<CallsInboxPanel projects={projects} users={users} />} />
              <Route
                path="/equipo"
                element={
                  <UsersPanel
                    currentUser={user}
                    users={users}
                    projects={projects}
                    onRefresh={loadWorkspaceData}
                  />
                }
              />
              <Route
                path="/consultas"
                element={
                  <AssistantPanel
                    key={JSON.stringify([user.tenant.id, user.id, projects.map(p => p.id)])}
                    allowHse={canReportHse(user)}
                    defaultProjectName={projects[0]?.name}
                    onNavigate={navigateTo}
                  />
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>}
          </ViewBoundary>
        </main>
        <ViewBoundary assistant loading={null}>
          <FloatingAssistant
            key={assistantIdentity(user)}
            user={user} projects={projects} section={activeTab} logout={handleLogout} refresh={refreshAfterAction}
          />
        </ViewBoundary>
      </div>
    </div>
  );
}

export default App;
