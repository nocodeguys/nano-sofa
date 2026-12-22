import type { Material, Upload } from "@/api/types";
import { thumb } from "@/lib/batch";
import type { Change } from "@/lib/useBatchForm";
import { UploadButton } from "@/ui/UploadButton";
import type { RetuszConfig, RetuszForm } from "./form";

const SLOTS = ["1 · płaski close-up", "2 · na zagięciu"] as const;

/** Step 3 of a recolour: another fabric, from the catalogue or from the producer's photos. */
export function FabricFields(props: {
  form: RetuszForm;
  change: Change<RetuszForm>;
  materials: Material[];
  config: RetuszConfig | undefined;
}) {
  const { form, change, materials, config } = props;
  const noPhoto = (id: string) => config?.materials.find((m) => m.id === id)?.photo === false;
  const own = form.fabric.some(Boolean);
  const put = (slot: number, photo: Upload | null) =>
    change((now) => ({ fabric: now.fabric.map((f, i) => (i === slot ? photo : f)) as RetuszForm["fabric"] }));

  return (
    <>
      <label className="field-lbl" htmlFor="retusz-fabric">
        3 · tkanina
      </label>
      <select
        id="retusz-fabric"
        className="select"
        value={form.materialId}
        onChange={(e) => change({ materialId: e.target.value })}
      >
        <option value="">zachowaj obecną tkaninę (zmień tylko kolor)</option>
        {materials.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name_pl}
            {noPhoto(m.id) ? " · tylko opis" : ""}
          </option>
        ))}
      </select>
      {form.materialId && (
        <>
          <div className="hint">
            {own
              ? "idą Twoje zdjęcia tkaniny; opis i budowa z katalogu"
              : noPhoto(form.materialId)
                ? "ta tkanina nie ma zdjęcia w katalogu — struktura idzie z samego opisu"
                : "zdjęcia tkaniny z katalogu idą jako referencja struktury"}
          </div>
          <div className="field-lbl">własne zdjęcia tkaniny (opcjonalnie, np. od producenta)</div>
          <div className="retusz-row">
            {SLOTS.map((label, i) => {
              const photo = form.fabric[i];
              return photo ? (
                <figure key={label} className="retusz-fabric">
                  <img src={thumb(photo.url, 240)} alt={label} />
                  <button type="button" aria-label={`Usuń zdjęcie ${label}`} onClick={() => put(i, null)}>
                    ×
                  </button>
                  <figcaption className="hint">{label}</figcaption>
                </figure>
              ) : (
                <UploadButton
                  key={label}
                  label={`+ ${label}`}
                  disabled={i === 1 && !form.fabric[0]}
                  onUpload={(upload) => put(i, upload)}
                />
              );
            })}
          </div>
          <div className="hint">
            1 — tkanina płasko, na wprost: z niej idzie budowa pętelek / splotu. 2 — ta sama tkanina na
            fałdzie: jak łapie światło na krawędziach.
          </div>
        </>
      )}
    </>
  );
}
