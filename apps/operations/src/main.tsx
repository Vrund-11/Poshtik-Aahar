import { createRoot } from "react-dom/client";
import { useState, type FormEvent } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { api } from "@foodmart/shared/api";
import type { SetupCheck } from "@foodmart/shared";
import "./styles.css";

type Session = {
  id: string;
  name: string;
  role: string;
  restaurantId?: string;
  mustChangePassword?: boolean;
};
type Reply<T> = { success: boolean; data?: T; message?: string };
type Readiness = {
  checks: SetupCheck[];
  configured: boolean;
  remainingRequired: number;
};
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
const sessionKey = ["staff-session"] as const;
// Local migration preview: unported screens remain in the existing app.
const legacyHref = (path: string) =>
  new URL(path, "http://127.0.0.1:3000").href;
const sessionOptions = {
  queryKey: sessionKey,
  queryFn: async () => {
    try {
      const res = await api.get<Reply<Session>>("/auth/staff/me", {
        skipAuthRedirect: true,
      });
      if (!res.success || !res.data)
        throw new Error("Could not verify session");
      return res.data;
    } catch (err) {
      if ((err as { status?: number }).status === 401) return null;
      throw err;
    }
  },
};
function Frame() {
  const client = useQueryClient();
  const session = useQuery(sessionOptions);
  const [logoutError, setLogoutError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  async function logout() {
    setSigningOut(true);
    setLogoutError("");
    try {
      await api.post("/auth/staff/logout", undefined, {
        skipAuthRedirect: true,
      });
      await client.cancelQueries();
      client.removeQueries({ queryKey: ["readiness"] });
      client.setQueryData(sessionKey, null);
      await router.navigate({ to: "/" });
    } catch {
      setLogoutError("Could not sign out. Check connectivity and retry.");
    } finally {
      setSigningOut(false);
    }
  }
  return (
    <>
      <header className="topbar">
        <div className="brand">
          <span className="mark">F</span>
          <span>
            Foodmart <small>Operations / V2 preview</small>
          </span>
        </div>
        <nav aria-label="Workspace">
          <Link to="/">Overview</Link>
          <Link to="/setup">Setup</Link>
          {session.data && (
            <button className="outline" disabled={signingOut} onClick={logout}>
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          )}
        </nav>
      </header>
      <main className="main">
        {logoutError && (
          <p role="alert" className="error">
            {logoutError}
          </p>
        )}
        <Outlet />
      </main>
      <footer>
        Development preview · Configuration checks do not certify production
        readiness.
      </footer>
    </>
  );
}
function SignIn() {
  const client = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.post(
        "/auth/staff/login",
        { email, password },
        { skipAuthRedirect: true },
      );
      setPassword("");
      await client.invalidateQueries({ queryKey: sessionKey });
      await router.navigate({ to: "/setup" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="login card">
      <p className="eyebrow">SECURE WORKSPACE</p>
      <h1>Welcome back</h1>
      <p className="muted">
        Use your existing restaurant staff account. Your session stays in the
        server-issued HttpOnly cookie.
      </p>
      <form onSubmit={submit}>
        <label>
          Email
          <input
            type="email"
            value={email}
            autoComplete="username"
            required
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            autoComplete="current-password"
            required
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </section>
  );
}
function OwnerGate({ children }: { children: React.ReactNode }) {
  const session = useQuery(sessionOptions);
  if (session.isPending) return <p role="status">Verifying your session…</p>;
  if (session.isError)
    return (
      <div className="card">
        <p role="alert">Unable to verify the session.</p>
        <button onClick={() => session.refetch()}>Retry</button>
      </div>
    );
  if (!session.data) return <SignIn />;
  if (
    session.data.mustChangePassword ||
    session.data.role !== "OWNER" ||
    !session.data.restaurantId
  )
    return (
      <div className="card">
        <h1>Continue in existing workspace</h1>
        <p>
          This preview is available to configured owner accounts. Other roles
          and first-password setup still use the existing application.
        </p>
        <a className="primary" href={legacyHref("/login")}>
          Open existing sign-in
        </a>
      </div>
    );
  return <>{children}</>;
}
function Overview() {
  return (
    <OwnerGate>
      <section className="hero">
        <p className="eyebrow">FOODMART / OPERATIONS</p>
        <h1>Your restaurant, in one workspace.</h1>
        <p>
          Review your saved setup, then continue to the existing operational
          screens.
        </p>
        <Link className="primary" to="/setup">
          Open setup checklist
        </Link>
      </section>
      <div className="grid">
        <a className="card destination" href={legacyHref("/owner")}>
          Owner dashboard <span>↗</span>
        </a>
        <a className="card destination" href={legacyHref("/pos")}>
          Counter POS <span>↗</span>
        </a>
        <a className="card destination" href={legacyHref("/kitchen")}>
          Kitchen display <span>↗</span>
        </a>
      </div>
    </OwnerGate>
  );
}
function Setup() {
  const session = useQuery(sessionOptions);
  const readiness = useQuery({
    queryKey: ["readiness", session.data?.id, session.data?.restaurantId],
    enabled:
      session.data?.role === "OWNER" &&
      !!session.data.restaurantId &&
      !session.data.mustChangePassword,
    queryFn: async () => {
      const res = await api.get<Reply<Readiness>>(
        "/owner/onboarding/readiness",
        { skipAuthRedirect: true },
      );
      if (!res.success || !res.data)
        throw new Error(res.message || "Could not load setup");
      return res.data;
    },
  });
  return (
    <OwnerGate>
      <div className="heading">
        <div>
          <p className="eyebrow">GETTING STARTED</p>
          <h1>Your restaurant setup</h1>
          <p className="muted">
            Progress is derived from saved outlet records.
          </p>
        </div>
        <button
          className="outline"
          disabled={readiness.isFetching}
          onClick={() => readiness.refetch()}
        >
          Refresh progress
        </button>
      </div>
      {readiness.isPending && <p role="status">Checking saved settings…</p>}
      {readiness.isError && (
        <div className="card">
          <p className="error" role="alert">
            Could not check restaurant setup. Your previous configuration has
            not been changed.
          </p>
          <button onClick={() => readiness.refetch()}>Retry</button>
        </div>
      )}
      {readiness.data && !readiness.isError && (
        <>
          <section className="hero">
            <p className="eyebrow">CONFIGURATION CHECKLIST</p>
            <h2>
              {readiness.data.remainingRequired
                ? readiness.data.remainingRequired + " checks need attention"
                : "Configuration complete"}
            </h2>
            <progress
              aria-label="Configuration progress"
              max={readiness.data.checks.length}
              value={
                readiness.data.checks.length - readiness.data.remainingRequired
              }
            />
            <p>
              Optional checks are not release blockers. Verify real service,
              printing and settlement before launch.
            </p>
          </section>
          <div className="grid checks">
            {readiness.data.checks.map((check) => (
              <article key={check.id} className="card">
                <span className={"status " + check.state}>
                  {check.state === "complete"
                    ? "Configured"
                    : check.state === "required"
                      ? "Needs attention"
                      : "Optional"}
                </span>
                <h2>{check.label}</h2>
                <p className="muted">{check.description}</p>
                <a className="outline" href={legacyHref(check.href)}>
                  {check.state === "complete" ? "Review" : "Configure"}
                </a>
              </article>
            ))}
          </div>
        </>
      )}
    </OwnerGate>
  );
}
const root = createRootRoute({ component: Frame });
const index = createRoute({
  getParentRoute: () => root,
  path: "/",
  component: Overview,
});
const setup = createRoute({
  getParentRoute: () => root,
  path: "/setup",
  component: Setup,
});
const router = createRouter({
  routeTree: root.addChildren([index, setup]),
  defaultNotFoundComponent: () => (
    <div className="card">
      <h1>Page not found</h1>
      <Link to="/">Back to workspace</Link>
    </div>
  ),
});
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
