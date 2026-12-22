import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { api, call } from "@/api/client";
import { useSystem } from "@/api/hooks";
import type { SystemStatus, User } from "@/api/types";
import { plural } from "@/lib/format";
import logoUrl from "./logo.svg";
import { PAGES, type PageInfo } from "./pages";

const LAB = PAGES.filter((p) => p.menu === "lab");

export function Topbar({ active, user }: { active?: PageInfo; user: User }) {
  const system = useSystem();
  const inLab = active?.menu === "lab";
  const sub = useRef<HTMLElement>(null);
  useEffect(() => {
    // a phone shows only a part of the row
    if (active) sub.current?.querySelector(".on")?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [active]);
  const main = PAGES.filter((p) => p.menu === "main" && (!p.adminOnly || user.role === "admin"));
  const tab = (page: PageInfo) => (
    <Link key={page.id} to={page.path} className={active?.id === page.id ? "on" : ""}>
      {page.label}
    </Link>
  );
  return (
    <>
      <header className="topbar">
        <Link className="topbar-brand" to="/" title="Nano Sofa — studio">
          <img className="logo" src={logoUrl} alt="nano sofa" />
          <span className="wm light">{active?.suffix}</span>
        </Link>
        <nav className="topbar-tabs" aria-label="Strony">
          {main.slice(0, 2).map(tab)}
          <Link to="/lab" className={inLab ? "on" : ""}>
            Lab
          </Link>
          {main.slice(2).map(tab)}
        </nav>
        <div className="topbar-key">
          <ServerChip status={system.data} />
          <UserMenu user={user} />
        </div>
      </header>
      {inLab && (
        <nav className="topbar-sub" aria-label="Lab" ref={sub}>
          <span className="topbar-sub-lbl">Lab</span>
          {LAB.map((page) => (
            <Link
              key={page.id}
              to={page.path}
              title={page.hint}
              className={active?.id === page.id ? "on" : ""}
            >
              {page.label}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}

/** Only speaks up when there is something to know: work in progress or a problem. */
function ServerChip({ status }: { status: SystemStatus | undefined }) {
  if (!status) return null;
  const waiting = status.jobs_running + status.jobs_waiting;
  let text = "";
  let problem = true;
  if (!status.worker_alive) text = "serwer zdjęć nie działa";
  else if (!status.folder_shared) text = "serwer zdjęć ma inny folder";
  else if (status.disk_warning) text = `dysk zajęty w ${Math.round(status.disk_percent)}%`;
  else if (!status.keys.gemini && !status.fake_ai) text = "brak klucza Google na serwerze";
  else {
    problem = false;
    if (waiting) text = `w toku: ${plural(waiting, "zdjęcie", "zdjęcia", "zdjęć")}`;
    else if (status.fake_ai) text = "tryb próbny — udawane zdjęcia";
  }
  if (!text) return null;
  return (
    <output className={`keychip${problem ? " empty" : ""}`} data-testid="server-chip">
      <span className="dot" />
      <span>{text}</span>
    </output>
  );
}

function UserMenu({ user }: { user: User }) {
  const client = useQueryClient();
  async function logout() {
    await call(api.POST("/api/auth/logout")).catch(() => undefined);
    client.clear();
    location.assign("/");
  }
  return (
    <details className="user-menu">
      <summary className="btn-mini">{user.name || user.email}</summary>
      <div className="user-menu-list">
        {PAGES.filter((p) => p.menu === "user").map((p) => (
          <Link key={p.id} to={p.path}>
            {p.label}
          </Link>
        ))}
        <button type="button" onClick={logout}>
          Wyloguj
        </button>
      </div>
    </details>
  );
}
