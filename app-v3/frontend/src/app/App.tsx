import { useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect } from "react";
import { Link, Route, Routes, useLocation } from "react-router";
import { ApiError, LOGIN_NEEDED } from "@/api/client";
import { useMe } from "@/api/hooks";
import type { User } from "@/api/types";
import { Spinner } from "@/ui/bits";
import { ErrorBoundary } from "./ErrorBoundary";
import { Login } from "./Login";
import { PAGES, type PageInfo } from "./pages";
import { Topbar } from "./Topbar";

export function App() {
  const me = useMe();
  const client = useQueryClient();
  // The session can end while a page is open: show the login, keep the address.
  useEffect(() => {
    const ask = () => client.setQueryData(["me"], null);
    window.addEventListener(LOGIN_NEEDED, ask);
    return () => window.removeEventListener(LOGIN_NEEDED, ask);
  }, [client]);

  if (me.isPending) return <Spinner page />;
  if (me.data) return <Shell user={me.data} />;
  if (me.error && !(me.error instanceof ApiError && me.error.status === 401)) {
    return (
      <div className="center-note">
        <p>{me.error.message}</p>
        <button type="button" className="ghost-btn" onClick={() => me.refetch()}>
          Spróbuj ponownie
        </button>
      </div>
    );
  }
  return <Login />;
}

function Shell({ user }: { user: User }) {
  return (
    <Routes>
      {PAGES.map((page) => (
        // "/*": a page may have addresses of its own, such as /meli-scene/<batch>
        <Route
          key={page.id}
          path={page.path === "/" ? "/" : `${page.path}/*`}
          element={<Frame page={page} user={user} />}
        />
      ))}
      <Route path="*" element={<NotFound user={user} />} />
    </Routes>
  );
}

function Frame({ page, user }: { page: PageInfo; user: User }) {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = `Nano Sofa — ${page.label}`;
  }, [page]);
  const Page = page.component;
  return (
    <div className="app-frame">
      <Topbar active={page} user={user} />
      <ErrorBoundary address={pathname}>
        <Suspense fallback={<Spinner page />}>
          {page.adminOnly && user.role !== "admin" ? (
            <div className="center-note">Ta strona jest tylko dla administratorów.</div>
          ) : (
            <Page />
          )}
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

function NotFound({ user }: { user: User }) {
  return (
    <div className="app-frame">
      <Topbar user={user} />
      <div className="center-note">
        <p>Nie ma takiej strony.</p>
        <Link to="/">Wróć do studia</Link>
      </div>
    </div>
  );
}
