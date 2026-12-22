/* The right-hand side: introduction, the numbered sections, presets and the order button. */
import { Link } from "react-router";
import { plural } from "@/lib/format";
import { ErrorBox, Ic, PageIntro } from "@/ui/bits";
import { useToast } from "@/ui/Toast";
import { useStudio } from "../context";
import { CopyIcon } from "../icons";
import { priceTag } from "../pricing";
import { pictureBudget, preview } from "../request";
import { useEta } from "../useEta";
import { BackgroundSection } from "./BackgroundSection";
import { BeddingSection } from "./BeddingSection";
import { LegsSection, SizeSection } from "./BuildSections";
import { CameraSection } from "./CameraSection";
import { ColourSection } from "./ColourSection";
import { MaterialSection } from "./MaterialSection";
import { PresetsBar } from "./PresetsBar";
import { ProductSection } from "./ProductSection";
import { ReferencesSection } from "./ReferencesSection";
import { TechnicalSection } from "./TechnicalSection";

export function StudioForm() {
  const { page, orders } = useStudio();
  return (
    <>
      {page === "lab" ? (
        <PageIntro eyebrow={<Eyebrow text="Lab · OpenRouter · eksperyment" />}>
          Ten sam przebieg co w Zdjęciach: tło, produkt, wykończenie, ale każdy model idzie przez OpenRouter —
          GPT Image, Nano Banana, MAI, FLUX, Seedream, Krea, Recraft (wybór w ustawieniach technicznych).
          Zdjęcie bazowe, komplet referencji tkaniny i plamka koloru idą jako obrazy edycji. Wyniki lądują w
          Porównywarce obok Gemini.
        </PageIntro>
      ) : (
        <PageIntro eyebrow={<Eyebrow text="Zdjęcia · brand image studio" />}>
          Najpierw tło, potem produkt i wykończenie. Tło katalogowe blokuje światło i obiektyw, więc nic nie
          konkuruje z profilem; wnętrze i własne zdjęcie zostawiają kamerę Tobie.
        </PageIntro>
      )}
      <WorkflowStrip />
      <TechnicalSection />
      <BackgroundSection />
      <ProductSection />
      <ColourSection />
      <MaterialSection />
      <SizeSection />
      <LegsSection />
      <CameraSection />
      <ReferencesSection />
      <BeddingSection />
      <ErrorBox error={orders.errorOn("preview")} onRetry={orders.photo} />
      <PresetsBar />
      <Foot />
    </>
  );
}

const Eyebrow = ({ text }: { text: string }) => (
  <>
    {text} ·{" "}
    <Link to="/help" target="_blank">
      instrukcja ↗
    </Link>
  </>
);

function WorkflowStrip() {
  const { form, background, colour, fabric } = useStudio().choices;
  const finish = `${colour?.name_pl ?? "własny kolor"} · ${fabric?.name ?? "Tkanina"}`;
  const steps = [
    { num: "01", title: "Tło", meta: background.name, done: true },
    { num: "02", title: "Produkt", meta: form.base ? "Zdjęcie gotowe" : "Dodaj zdjęcie", done: !!form.base },
    { num: "03", title: "Wykończenie", meta: finish, done: true },
  ];
  return (
    <nav className="workflow-strip" aria-label="Etapy konfiguracji">
      {steps.map((s) => (
        <button
          type="button"
          key={s.num}
          className={s.done ? "done" : ""}
          onClick={() =>
            document
              .getElementById(`section-${s.num}`)
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          <span className="workflow-num">{s.done ? "✓" : s.num}</span>
          <span>
            <strong>{s.title}</strong>
            <small>{s.meta}</small>
          </span>
        </button>
      ))}
    </nav>
  );
}

function Foot() {
  const studio = useStudio();
  const { choices, lastRender, prices, orders, pictures } = studio;
  const { form, background, colour, fabric, size } = choices;
  const toast = useToast();
  const budget = pictureBudget(choices, lastRender);
  const cost = priceTag(prices.photo);
  const eta = useEta(form.model, form.res, form.refs.filter(Boolean).length);
  const parts = [colour?.name_pl ?? "własny kolor", fabric?.name, size.name, background.name];
  return (
    <div className="form-foot">
      <div className="foot-summary">
        <div className="foot-lead serif">
          {form.base ? "Gotowy do wygenerowania wariantu." : "Dodaj zdjęcie bazowe, żeby zacząć."}
        </div>
        <div className="foot-meta">
          {parts.join(" · ")} <span className="dot">·</span>
          <span className="mono">
            {form.aspect} · {form.res} · ok. {Math.round(eta.p50_s)} s
          </span>
        </div>
        <div
          className="foot-meta sf-tight"
          title={budget.sent.map((r) => `${r.role}: ${r.source}`).join("\n")}
        >
          <span className="mono">{plural(budget.sent.length, "obraz", "obrazy", "obrazów")} do modelu</span>
          {` · ${budget.sent.map((r) => r.label).join(", ")}`}
          {budget.dropped.length > 0 && (
            <span className="sf-warn"> · {budget.dropped.length} ponad limit modelu</span>
          )}
        </div>
      </div>
      <div className="foot-actions">
        {pictures.length > 0 && !background.locked && (
          <label
            className={`sf-keep${studio.keepRoom ? " on" : ""}`}
            title="Generuj i Warianty użyją ostatniego renderu jako sceny — kąt i kolor mogą się zmieniać, pomieszczenie zostaje. Model wie, że to render produktu, nie pusta plansza."
          >
            <input
              type="checkbox"
              checked={studio.keepRoom}
              onChange={(e) => studio.setKeepRoom(e.target.checked)}
            />
            tło z ostatniego renderu
          </label>
        )}
        <button
          type="button"
          className="copy"
          onClick={async () => {
            await navigator.clipboard.writeText(JSON.stringify(preview(choices, lastRender), null, 2));
            toast("Skopiowano JSON.");
          }}
        >
          <CopyIcon /> kopiuj JSON
        </button>
        <button type="button" className="foot-gen" disabled={orders.sending} onClick={orders.photo}>
          <span className="ico">{Ic.sparkle}</span>
          <span>{orders.sending ? "Wysyłam…" : "Generuj wariant"}</span>
          {cost && <span className="cost">{cost}</span>}
          <span className="kbd">⌘↵</span>
        </button>
      </div>
    </div>
  );
}
