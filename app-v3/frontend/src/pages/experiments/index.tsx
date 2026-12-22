/* Porównywarka: two finished renders side by side and what really differs between them. */
import { type RenderPicture, useRender, useTrace } from "@/api/history";
import { ErrorBox, PageIntro, Spinner } from "@/ui/bits";
import { RenderBrowser, useParam } from "@/ui/RenderBrowser";
import { useToast } from "@/ui/Toast";
import { Comparison } from "./Comparison";
import "./experiments.css";

/** "a=<render>.<n>" in the address: the n-th picture of a render (a colour set has many). */
function useSide(value: string | null) {
  const [id = "", index = "0"] = (value ?? "").split(".");
  const render = useRender(id || null);
  const picture: RenderPicture | undefined = render.data?.pictures[Number(index)];
  const trace = useTrace(picture?.has_trace ? picture.generation_id : "");
  return { id, index: Number(index), render, picture, trace: trace.data };
}
export type Side = ReturnType<typeof useSide>;

export default function ComparePage() {
  const [params, change] = useParam();
  const toast = useToast();
  const a = useSide(params.get("a"));
  const b = useSide(params.get("b"));
  const chosen = [a.id, b.id].filter(Boolean);

  function pick(id: string, usable: boolean) {
    if (a.id === id) return change({ a: params.get("b") ?? "", b: "" });
    if (b.id === id) return change({ b: "" });
    if (!usable) return toast("Tego nie da się porównać — nie ma zdjęcia.", "error");
    if (!a.id) return change({ a: id });
    if (!b.id) return change({ b: id });
    change({ a: params.get("b") ?? "", b: id }); // the third choice replaces the oldest
  }

  return (
    <div className="wide-page experiments-app">
      <main>
        <PageIntro
          eyebrow="Lab · porównywarka A/B"
          aside={
            <div className="experiment-rule">
              <b>Najlepszy test</b>
              <span>jedna zmienna naraz</span>
              <span>minimum 3 powtórzenia</span>
              <span>ten sam produkt i referencje</span>
            </div>
          }
        >
          Wybierz dwa wyniki, a pokażemy, co naprawdę zmieniło się między generacjami: prompt, referencje,
          model i koszt, zamiast zgadywania na podstawie samego obrazu.
        </PageIntro>
        <ErrorBox error={a.render.error ?? b.render.error} />
        {a.id && b.id ? (
          a.render.data && b.render.data ? (
            <Comparison
              a={a}
              b={b}
              onPicture={(side, index) => change({ [side]: `${side === "a" ? a.id : b.id}.${index}` })}
              onSwap={() => change({ a: params.get("b") ?? "", b: params.get("a") ?? "" })}
              onClear={() => change({ a: "", b: "" })}
            />
          ) : (
            (a.render.isPending || b.render.isPending) && <Spinner />
          )
        ) : (
          <section className="comparison-placeholder" aria-label="Wybór">
            <span>{chosen.length} / 2</span>
            <div>
              <b>
                {chosen.length
                  ? `A: ${a.render.data?.name || "wybrane"} — wybierz drugie zdjęcie`
                  : "Wybierz dwa rendery do porównania"}
              </b>
              <small>Kliknij kafelki poniżej. Trzeci wybór zastąpi najstarszy.</small>
            </div>
          </section>
        )}
        <h2>Wyniki generacji</h2>
        <RenderBrowser
          selected={chosen}
          onPick={(render) =>
            pick(
              render.id,
              render.pictures.some((p) => !p.missing),
            )
          }
        />
      </main>
    </div>
  );
}
