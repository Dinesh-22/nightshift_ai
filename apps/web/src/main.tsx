import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  FolderGit2,
  LayoutDashboard,
  ListChecks,
  LockKeyhole,
  Menu,
  Moon,
  PanelsTopLeft,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  X,
} from "lucide-react";
import {
  lazy,
  StrictMode,
  Suspense,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
} from "react-router";
import { ApiError, errorMessage, healthSchema, readApi } from "./api";
import {
  Heading,
  Overview,
  PoliciesPage,
  ProjectsPage,
  ReportsPage,
  TasksPage,
} from "./pages";
import { SessionProvider } from "./session";
import { Button, Callout, Card, CardHeader, Field, Loading } from "./ui";
import "./styles.css";

const RunPage = lazy(async () => ({
  default: (await import("./run")).RunPage,
}));

type Theme = "system" | "light" | "dark";
const themeKey = "nightshift-theme";
const navigation = [
  { label: "Overview", path: "/", icon: LayoutDashboard },
  { label: "Projects", path: "/projects", icon: FolderGit2 },
  { label: "Task queue", path: "/tasks", icon: ListChecks },
  { label: "Policies", path: "/policies", icon: SlidersHorizontal },
  { label: "Reports", path: "/reports", icon: PanelsTopLeft },
  { label: "Settings", path: "/settings", icon: Settings2 },
];

function Mark() {
  return (
    <span className="brand-mark">
      <Moon aria-hidden="true" />
    </span>
  );
}
function Product() {
  return (
    <span className="brand">
      <Mark />
      <span>
        NightShift <span className="brand-ai">AI</span>
      </span>
    </span>
  );
}

function Unlock({ onUnlock }: { onUnlock: (token: string) => void }) {
  const [token, setToken] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError("");
    setPending(true);
    try {
      await readApi(token.trim(), "/health", healthSchema);
      onUnlock(token.trim());
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="unlock">
      <section className="unlock-intro">
        <Product />
        <div className="unlock-title">
          <div className="hero-label">
            <span className="status-dot" /> Local workspace
          </div>
          <h1>Unlock NightShift</h1>
          <p>
            Review your task queue and verified run evidence on this machine.
          </p>
          <div className="unlock-note">
            <Terminal aria-hidden="true" />
            <span>
              Open the private session file printed by the NightShift server.
            </span>
          </div>
        </div>
        <div className="unlock-foot">
          <ShieldCheck aria-hidden="true" /> Localhost only
        </div>
      </section>
      <section className="unlock-form">
        <div className="unlock-card">
          <span className="tile-icon">
            <LockKeyhole aria-hidden="true" />
          </span>
          <h2>Session access</h2>
          <p>Paste the current token to open your workspace.</p>
          <form
            className="dialog-form"
            onSubmit={(event) => void submit(event)}
          >
            <Field label="Session token" id="session-token">
              <input
                id="session-token"
                type="password"
                required
                value={token}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setToken(event.target.value)}
              />
            </Field>
            {error && <Callout kind="danger">{error}</Callout>}
            <Button
              type="submit"
              className="wide"
              disabled={!token.trim() || pending}
            >
              {pending ? "Unlocking…" : "Unlock workspace"}{" "}
              <ArrowRight aria-hidden="true" />
            </Button>
          </form>
        </div>
      </section>
    </main>
  );
}

function Settings({
  theme,
  setTheme,
  lock,
}: {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  lock: () => void;
}) {
  return (
    <>
      <Heading
        section="Settings"
        title="Settings"
        description="Appearance and local session controls."
      />
      <div className="two-col">
        <Card>
          <CardHeader
            title="Appearance"
            description="Theme preference applies to this browser."
          />
          <div className="panel-body">
            <Field label="Theme" id="theme">
              <select
                id="theme"
                value={theme}
                onChange={(event) => {
                  const next = event.target.value;
                  if (next === "system" || next === "light" || next === "dark")
                    setTheme(next);
                }}
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </Field>
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Local session"
            description="Locking clears locally displayed run data and access."
          />
          <div className="panel-body">
            <Button variant="outline" onClick={lock}>
              <LockKeyhole aria-hidden="true" /> Lock workspace
            </Button>
          </div>
        </Card>
      </div>
    </>
  );
}

function Shell({
  theme,
  setTheme,
  lock,
}: {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  lock: () => void;
}) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => {
    document.getElementById("main")?.focus();
  }, [location.pathname]);
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="mobile-header">
        <Link
          to="/"
          aria-label="NightShift AI overview"
          onClick={() => setOpen(false)}
        >
          <Product />
        </Link>
        <Button
          variant="ghost"
          className="icon-button"
          aria-label={open ? "Close navigation" : "Open navigation"}
          aria-expanded={open}
          aria-controls="workspace-navigation"
          onClick={() => setOpen(!open)}
        >
          {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </Button>
      </header>
      <aside className="sidebar" data-open={open}>
        <Link
          className="desktop-brand"
          to="/"
          aria-label="NightShift AI overview"
        >
          <Product />
        </Link>
        <div className="sidebar-project">
          <span className="workspace-icon">
            <Terminal aria-hidden="true" />
          </span>
          <span>
            <strong>Local workspace</strong>
            <small>Synthetic fixture</small>
          </span>
        </div>
        <nav id="workspace-navigation" aria-label="Workspace">
          {navigation.map(({ label, path, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path === "/"}
              onClick={() => setOpen(false)}
            >
              <Icon aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="inline-status">
            <span className="status-dot" /> Local session
          </span>
          <Button variant="ghost" className="lock-button" onClick={lock}>
            <LockKeyhole aria-hidden="true" /> Lock workspace
          </Button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="appbar">
          <span>
            <Activity aria-hidden="true" /> NightShift Console
          </span>
          <span className="badge scope-badge">
            <ShieldCheck aria-hidden="true" /> Offline · Synthetic
          </span>
        </header>
        <main id="main" tabIndex={-1} className="content">
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<Overview />} />
              <Route path="/projects" element={<ProjectsPage />} />
              <Route path="/tasks" element={<TasksPage />} />
              <Route path="/runs/:id" element={<RunPage />} />
              <Route path="/policies" element={<PoliciesPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/reports/:id" element={<RunPage reportMode />} />
              <Route
                path="/settings"
                element={
                  <Settings theme={theme} setTheme={setTheme} lock={lock} />
                }
              />
              <Route
                path="*"
                element={
                  <Heading
                    title="Page not found"
                    description="Use the workspace navigation to continue."
                  />
                }
              />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function App() {
  const [token, setToken] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = localStorage.getItem(themeKey);
    return stored === "light" || stored === "dark" ? stored : "system";
  });
  const [query] = useState(() => {
    const expire = (cause: unknown) => {
      if (cause instanceof ApiError && cause.status === 401) setToken(null);
    };
    return new QueryClient({
      queryCache: new QueryCache({ onError: expire }),
      mutationCache: new MutationCache({ onError: expire }),
      defaultOptions: { queries: { retry: false, staleTime: 5000 } },
    });
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(themeKey, theme);
  }, [theme]);
  useEffect(() => {
    if (token === null) {
      void query.cancelQueries();
      query.clear();
    }
  }, [token, query]);
  if (token === null) return <Unlock onUnlock={setToken} />;
  return (
    <QueryClientProvider client={query}>
      <SessionProvider token={token}>
        <BrowserRouter>
          <Shell
            theme={theme}
            setTheme={setTheme}
            lock={() => setToken(null)}
          />
        </BrowserRouter>
      </SessionProvider>
    </QueryClientProvider>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
