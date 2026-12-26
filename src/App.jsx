import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { Routes, Route, Outlet, useLocation, Navigate } from "react-router-dom";
import { domAnimation, LazyMotion, useReducedMotion } from "framer-motion";
import { AlertCircle } from "lucide-react";
import "./App.css";
import { api, LAYOUT_DIRECTION_KEY, THEME_KEY, SIDEBAR_COLLAPSED_KEY, clearSessionToken, setReadOnlySession } from "./api";
import { ReadOnlyContext } from "./lib/readOnly";
import { getDeepLinkClinicId } from "./lib/sessionBootstrap";
import { PageActionsSlot } from "./lib/pageActions";
import { PulseContext } from "./lib/pulse";
import { usePulsePoll } from "./hooks/util/usePulsePoll";
import { navItemsFor, crumbsFor, pageTitleFor, badgeText } from "./shell/shellNav";

import { ALL_FACILITIES_MODE_KEY, FACILITY_NAME_KEY, PROVIDER_ID_KEY, readFacility, writeFacility } from "./lib/facilityStore";
import Sidebar from "./components/shell/Sidebar";
import TopBar from "./components/shell/TopBar";
import CommandBar from "./components/shell/CommandBar";
import { LoadingBlock } from "./components/ui/Common";
import ErrorBoundary from "./components/ui/ErrorBoundary";
import Toasts from "./components/ui/Toasts";
import { useMediaQuery } from "./hooks/util/useMediaQuery";
import { TipsProvider } from "./help/TipsContext.jsx";
import { loadPayerGuide } from "./api/payrErrors.js";
import "./styles/date-picker.css";
import "./components/case/frame/case-v2.css";
import "./components/insights/insights.css";
import "./components/guide/how-it-works.css";
import "./components/case/frame/case-record.css";
import "./components/case/policy/policy.css";
import "./styles/emerald.css";
import "./styles/motion.css";
import "./styles/tables.css";

const SCREENS = {
  WorkQueue: () => import("./components/workqueue/WorkQueue"),
  Dashboard: () => import("./components/dashboard/Dashboard"),
  PatientProfile: () => import("./components/registry/PatientProfile"),
  Communications: () => import("./components/communications/Communications"),
  Payments: () => import("./components/payments/Payments"),
  Analytics: () => import("./components/insights/ClaimsInsights"),
  HowItWorks: () => import("./components/guide/HowItWorks"),
  SettingsPage: () => import("./components/settings/Settings"),
  CaseWrapper: () => import("./components/wizard/CaseWrapper"),
};
const WorkQueue = lazy(SCREENS.WorkQueue);
const Dashboard = lazy(SCREENS.Dashboard);
const PatientProfile = lazy(SCREENS.PatientProfile);
const Communications = lazy(SCREENS.Communications);
const Payments = lazy(SCREENS.Payments);
const Analytics = lazy(SCREENS.Analytics);
const HowItWorks = lazy(SCREENS.HowItWorks);
const SettingsPage = lazy(SCREENS.SettingsPage);
const CaseWrapper = lazy(SCREENS.CaseWrapper);

const loadOtherScreens = () => Object.values(SCREENS).forEach((load) => load().catch(() => {}));

function LegacyBasePath() {
  const location = useLocation();
  const rest = location.pathname.replace(/^\/nhcx\/service/, "") || "/";
  return <Navigate to={`${rest}${location.search}${location.hash}`} replace />;
}

function RequireProvider({ hasProvider, sessionReady }) {
  const location = useLocation();
  if (!sessionReady) return <LoadingBlock text="Loading…" />;
  return hasProvider ? <Outlet /> : <Navigate to="/settings" replace state={{ from: `${location.pathname}${location.search}` }} />;
}

const readProvider = () => ({
  hasProvider: !!readFacility(PROVIDER_ID_KEY) || readFacility(ALL_FACILITIES_MODE_KEY) === "true",
  facilityName: readFacility(FACILITY_NAME_KEY) || "",
  providerId: readFacility(PROVIDER_ID_KEY) || "",
  allFacilitiesMode: readFacility(ALL_FACILITIES_MODE_KEY) === "true",
});

const chooseFacility = (facility) => {
  if (facility) {
    writeFacility(PROVIDER_ID_KEY, facility.hcx_participant_code);
    writeFacility(FACILITY_NAME_KEY, facility.name || "");
  } else {
    writeFacility(PROVIDER_ID_KEY, null);
    writeFacility(FACILITY_NAME_KEY, null);
  }
  window.dispatchEvent(new Event("provider-changed"));
};

export default function App() {
  const location = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true");
  const [visit, setVisit] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_KEY) || "light");
  const [layoutDirection, setLayoutDirection] = useState(() => localStorage.getItem(LAYOUT_DIRECTION_KEY) || "B");
  const [provider, setProvider] = useState(readProvider);
  const [session, setSession] = useState({ ready: false, readOnly: false, manageableFacilityCodes: [], managesAnyFacility: false, nhcxEnvironment: "sandbox", facilities: null, userId: null, userName: null });
  const [blocked, setBlocked] = useState(null);
  const [pageActionsEl, setPageActionsEl] = useState(null);
  const facilityRecoveryAttempted = useRef(false);
  const prefersReducedMotion = useReducedMotion();
  const narrow = useMediaQuery("(max-width: 768px)");

  const { hasProvider, facilityName, providerId, allFacilitiesMode } = provider;

  useEffect(() => {
    const sync = () => {
      setProvider(readProvider());
      facilityRecoveryAttempted.current = false;
    };
    window.addEventListener("provider-changed", sync);
    return () => {
      window.removeEventListener("provider-changed", sync);
    };
  }, []);

  const applySessionResult = (res) => {
    const isReadOnly = !!res?.read_only;
    setReadOnlySession(isReadOnly);
    const facilities = res?.facilities || [];
    const manageable = (res?.manageable_facility_codes || []).map(String);
    setSession({
      ready: true,
      readOnly: isReadOnly,
      manageableFacilityCodes: manageable,
      managesAnyFacility: !!res?.manages_any_facility,
      nhcxEnvironment: res?.nhcx_environment === "production" ? "production" : "sandbox",
      facilities,
      userId: res?.user?.id ?? null,
      userName: res?.user?.name ?? null,
    });
    const inAllMode = readFacility(ALL_FACILITIES_MODE_KEY) === "true";
    if (isReadOnly) {
      if (!inAllMode) {
        writeFacility(ALL_FACILITIES_MODE_KEY, "true");
        chooseFacility(null);
      }
      return;
    }
    if (inAllMode) {
      writeFacility(ALL_FACILITIES_MODE_KEY, null);
      window.dispatchEvent(new Event("provider-changed"));
    }
    if (readFacility(PROVIDER_ID_KEY)) return;
    const clinicId = getDeepLinkClinicId();
    if (clinicId) {
      const match = facilities.find((f) => String(f.facility_code) === String(clinicId));
      if (match) chooseFacility(match);
      else if (facilities.length > 0 && !res?.manages_any_facility && !manageable.includes(String(clinicId))) setBlocked({ kind: "clinic", clinicId });
      return;
    }
    if (facilities.length === 1) chooseFacility(facilities[0]);
  };

  const refreshSession = () => api.getSession().then(applySessionResult);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadPayerGuide();
      loadOtherScreens();
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .getSession()
      .then((res) => {
        if (!cancelled) applySessionResult(res);
      })
      .catch(() => {
        if (!cancelled) setSession((prev) => ({ ...prev, ready: true }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleApiError = (e) => {
      const { kind } = e.detail || {};
      if (kind === "AUTH_EXPIRED") {
        clearSessionToken();
        setBlocked({ kind: "expired" });
        return;
      }
      if (kind === "FACILITY_REQUIRED" && !facilityRecoveryAttempted.current) {
        facilityRecoveryAttempted.current = true;
        api
          .getSession()
          .then((res) => {
            const facilities = res?.facilities || [];
            const clinicId = getDeepLinkClinicId();
            const match = clinicId ? facilities.find((f) => String(f.facility_code) === String(clinicId)) : facilities.length === 1 ? facilities[0] : null;
            chooseFacility(match || null);
          })
          .catch(() => chooseFacility(null));
      }
    };
    window.addEventListener("api-error", handleApiError);
    return () => window.removeEventListener("api-error", handleApiError);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const pageTitle = pageTitleFor(location.pathname);
  useEffect(() => {
    document.title = pageTitle ? `${pageTitle} · NHCX` : "NHCX";
  }, [pageTitle]);

  const reopenScreen = (e) => {
    const link = e.target.closest("nav a.active, .sidebar-footer a.active");
    if (link?.pathname === location.pathname) setVisit((n) => n + 1);
  };
  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    localStorage.setItem(THEME_KEY, next);
    setTheme(next);
  };
  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
    setSidebarCollapsed(next);
  };
  const toggleLayoutDirection = () => {
    const next = layoutDirection === "B" ? "A" : "B";
    localStorage.setItem(LAYOUT_DIRECTION_KEY, next);
    setLayoutDirection(next);
  };

  const inCase = location.pathname.startsWith("/case/");
  const pulseCaseId = inCase ? new URLSearchParams(location.search).get("case") : null;
  const counts = usePulsePoll({ enabled: hasProvider, caseId: pulseCaseId });

  const shownPending = hasProvider ? counts.pending : 0;
  const shownQuestions = hasProvider ? counts.questions ?? 0 : 0;
  const navItems = navItemsFor({ pendingTasks: shownPending, openQuestions: shownQuestions }).map((item) => ({
    ...item,
    badgeLabel: item.to === "/work-queue" ? badgeText(shownPending) : item.to === "/communications" ? badgeText(shownQuestions) : null,
  }));
  const urgent = hasProvider && counts.urgent > 0;
  const facility = { hasProvider, allMode: allFacilitiesMode, label: allFacilitiesMode ? "All facilities" : facilityName || providerId };
  const crumbs = crumbsFor(location.pathname);
  const commandShell = layoutDirection === "B" && !narrow;

  if (blocked) {
    return (
      <div className="session-block-screen">
        <div className="session-block-card" role="alert">
          <AlertCircle size={28} color="var(--error)" aria-hidden="true" />
          {blocked.kind === "expired" ? (
            <>
              <h2>Session expired</h2>
              <p>Your session has ended and this app has no way to refresh it on its own. Return to the hospital system and open the patient again.</p>
            </>
          ) : (
            <>
              <h2>No access to this clinic</h2>
              <p>
                Your account is not linked to clinic <strong>{blocked.clinicId}</strong>. Contact your administrator, or return to the hospital system and try again.
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <LazyMotion features={domAnimation} strict>
    <TipsProvider>
      <div className={`app-container${sidebarCollapsed ? " sidebar-collapsed" : ""}${mobileMenuOpen ? " mobile-menu-open" : ""} dir-${layoutDirection.toLowerCase()}`} onClick={reopenScreen}>
        {mobileMenuOpen && <div className="mobile-overlay" onClick={() => setMobileMenuOpen(false)} />}

        {commandShell && <CommandBar items={navItems} urgent={urgent} reduceMotion={prefersReducedMotion} facility={facility} theme={theme} onToggleTheme={toggleTheme} crumbs={crumbs} pathname={location.pathname} showCrumbs={!inCase} pageActionsRef={setPageActionsEl} />}

        <div className="app-body">
          {!commandShell && <Sidebar items={navItems} collapsed={sidebarCollapsed} onToggleCollapse={toggleSidebar} mobileOpen={mobileMenuOpen} onCloseMobile={() => setMobileMenuOpen(false)} facility={facility} urgent={urgent} reduceMotion={prefersReducedMotion} />}

          <main className="content">
            {!commandShell && <TopBar crumbs={crumbs} pathname={location.pathname} onOpenMenu={() => setMobileMenuOpen(true)} facility={facility} theme={theme} onToggleTheme={toggleTheme} pageActionsRef={setPageActionsEl} />}

            <div className="main-view">
              <ReadOnlyContext.Provider value={session.readOnly}>
                <PageActionsSlot.Provider value={pageActionsEl}>
                 <PulseContext.Provider value={counts}>
                  <Suspense fallback={<LoadingBlock />}>
                  <ErrorBoundary key={location.pathname.split("/").slice(0, inCase ? 3 : 2).join("/") + visit}>
                    <Routes>
                      <Route path="/" element={<Navigate to="/work-queue" replace />} />
                      <Route path="/nhcx/service/*" element={<LegacyBasePath />} />
                      <Route
                        path="/settings"
                        element={
                          <SettingsPage
                            readOnly={session.readOnly}
                            manageableFacilityCodes={session.manageableFacilityCodes}
                            managesAnyFacility={session.managesAnyFacility}
                            nhcxEnvironment={session.nhcxEnvironment}
                            sessionFacilities={session.facilities}
                            sessionUserId={session.userId}
                            sessionUserName={session.userName}
                            onSessionRefresh={refreshSession}
                            allFacilitiesMode={allFacilitiesMode}
                            theme={theme}
                            onToggleTheme={toggleTheme}
                            layoutDirection={layoutDirection}
                            onToggleLayoutDirection={toggleLayoutDirection}
                          />
                        }
                      />
                      <Route path="/how-it-works" element={<HowItWorks />} />
                      <Route element={<RequireProvider hasProvider={hasProvider} sessionReady={session.ready} />}>
                        <Route path="/work-queue" element={<WorkQueue allFacilitiesMode={allFacilitiesMode} />} />
                        <Route path="/dashboard" element={<Dashboard allFacilitiesMode={allFacilitiesMode} />} />
                        <Route path="/registry" element={<PatientProfile />} />
                        <Route path="/communications" element={<Communications allFacilitiesMode={allFacilitiesMode} />} />
                        <Route path="/payments" element={<Payments />} />
                        <Route path="/analytics" element={<Analytics />} />
                        <Route path="/case/:id/*" element={<CaseWrapper />} />
                      </Route>
                      <Route path="*" element={<Navigate to="/work-queue" replace />} />
                    </Routes>
                  </ErrorBoundary>
                  </Suspense>
                 </PulseContext.Provider>
                </PageActionsSlot.Provider>
              </ReadOnlyContext.Provider>
            </div>
          </main>
        </div>

        <Toasts />
      </div>
    </TipsProvider>
    </LazyMotion>
  );
}
