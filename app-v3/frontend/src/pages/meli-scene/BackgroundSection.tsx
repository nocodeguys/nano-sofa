/* 02 — one empty room for all beds, and where the beds stand in it. */
import { useMemo, useState } from "react";
import type { Upload } from "@/api/types";
import { ErrorBox, Section } from "@/ui/bits";
import { PhotoPicker } from "@/ui/PhotoPicker";
import { BedPreview, PlaceSliders } from "./BedPreview";
import { about, pictureOf, type ScenePlan } from "./model";
import type { FormProps } from "./PhotosSection";
import type { Placed } from "./place";
import { StageButtons } from "./StageButtons";

export function BackgroundSection(
  props: FormProps & {
    plan: ScenePlan | undefined;
    room: HTMLImageElement | null;
    placed: Placed | null;
    onBackground: (photo: Upload | null) => void;
    onPattern: () => Promise<void>;
  },
) {
  const { items, settings, change, plan, room, placed, model } = props;
  const [error, setError] = useState<unknown>(null);
  // The bed on the large preview: the first one that stands at the common place.
  const sample = useMemo(
    () => items.find((i) => plan?.beds[i.id] && !i.params.place) ?? items.find((i) => plan?.beds[i.id]),
    [items, plan],
  );
  const reading = plan?.pattern_status === "working";
  return (
    <Section
      num="02"
      title="Tło"
      summary={settings.background?.name ?? "wymagane"}
      help="Jedno zdjęcie pustego pokoju dla wszystkich łóżek. Każde łóżko staje w tym samym miejscu i w tej samej szerokości, a tło i łóżko zostają co do piksela takie jak na zdjęciach; model dodaje tylko cienie."
    >
      <PhotoPicker
        photo={settings.background ?? null}
        onPhoto={props.onBackground}
        title="Zdjęcie tła (bez łóżka)"
        testId="background"
      />
      {settings.background && !placed && (
        <div className="hint">podgląd i ustawienie łóżka pojawią się, gdy będą maski (krok 1)</div>
      )}
      {placed && (
        <>
          <div className="field-lbl ms-gap">ustawienie łóżka — wspólne dla całej partii</div>
          {room && sample && (
            <BedPreview
              room={room}
              photoUrl={sample.upload?.url}
              maskUrl={pictureOf(sample, "mask")?.mask_url}
              bed={plan?.beds[sample.id]}
              place={placed}
              label="Podgląd ustawienia łóżka"
              style={{ width: "100%", borderRadius: 8, display: "block" }}
            />
          )}
          <PlaceSliders place={placed} onMove={(place) => change({ place }, { slow: true })} />
          <div className="hint">
            ustaw linię podłogi tak, żeby także tylne nogi stały na podłodze, a nie na ścianie
          </div>
          <div className="ms-row ms-auto">
            {(settings.place || settings.place_from === "pattern") && (
              <button
                type="button"
                className="meli-own"
                onClick={() => change({ place: null, place_from: "auto" })}
              >
                ustaw automatycznie
              </button>
            )}
          </div>
          <PhotoPicker
            photo={settings.pattern ?? null}
            onPhoto={(pattern) => change({ pattern })}
            title="Wzór: zdjęcie stojącego łóżka"
            hint="opcjonalnie — łóżka staną tak jak na nim"
            testId="pattern"
          />
          {settings.pattern && (
            <button
              type="button"
              className="meli-own ms-gap"
              disabled={reading}
              onClick={() => {
                setError(null);
                props.onPattern().catch(setError);
              }}
            >
              {reading
                ? "czytam wzór…"
                : `ustaw jak na wzorze${plan?.pattern_status === "done" ? "" : ` · ${about(model?.prices["1K"] ?? 0)}`}`}
            </button>
          )}
          {settings.pattern && plan?.pattern_error && (
            <ErrorBox compact error={new Error(`Wzór ustawienia: ${plan.pattern_error}`)} />
          )}
        </>
      )}
      <ErrorBox error={error} />
      <StageButtons
        stage="background"
        plan={plan?.background}
        items={items}
        price={props.price}
        onRun={props.onRun}
      />
    </Section>
  );
}
