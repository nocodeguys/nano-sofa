/* Historia: every finished render of everybody, and what it all cost. */
import { lazy, Suspense } from "react";
import { NavLink, useParams } from "react-router";
import { PageIntro, Spinner } from "@/ui/bits";
import { RenderBrowser, useParam } from "@/ui/RenderBrowser";
import { WidePage } from "@/ui/WidePage";
import { Details } from "./Details";
import "./history.css";

const Costs = lazy(() => import("./Costs"));

export default function HistoryPage() {
  const costs = useParams()["*"] === "koszty";
  const [params, change] = useParam();
  const open = params.get("render");
  return (
    <WidePage>
      <PageIntro
        eyebrow="Historia"
        aside={
          <nav className="seg history-tabs" aria-label="Widok">
            <NavLink to="/history" end>
              Zdjęcia
            </NavLink>
            <NavLink to="/history/koszty">Koszty</NavLink>
          </nav>
        }
      >
        {costs
          ? "Ile kosztowały zdjęcia i filmy: dzień po dniu, według osób, stron i modeli. Liczy się każda płatna próba, także te poprawione później."
          : "Wszystko, co zespół tu zrobił — od najnowszych. Kliknij zdjęcie, żeby zobaczyć jego ustawienia, pobrać je albo wrócić do partii."}
      </PageIntro>
      {costs ? (
        <Suspense fallback={<Spinner />}>
          <Costs />
        </Suspense>
      ) : (
        <RenderBrowser
          selected={open ? [open] : []}
          onPick={(render) => change({ render: render.id }, { back: true })}
        />
      )}
      {open && !costs && <Details key={open} id={open} onClose={() => change({ render: "" })} />}
    </WidePage>
  );
}
