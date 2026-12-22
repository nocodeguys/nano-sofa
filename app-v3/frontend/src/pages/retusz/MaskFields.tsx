import type { Upload } from "@/api/types";
import { money } from "@/lib/format";
import { useUploading } from "@/lib/uploading";
import type { Change } from "@/lib/useBatchForm";
import { Choice } from "@/ui/bits";
import { UploadButton } from "@/ui/UploadButton";
import type { Mask, RetuszForm } from "./form";

/** Step 1 of a recolour: the white area is what will change. */
export function MaskFields(props: {
  form: RetuszForm;
  change: Change<RetuszForm>;
  mask: Mask | null;
  price: number | undefined;
  busy: boolean;
  onMake: () => void;
  onOwn: (mask: Upload) => void;
}) {
  const { form, change, mask, price } = props;
  const uploading = useUploading();
  return (
    <>
      <Choice
        label="1 · maska (białe = zmieniane)"
        value={form.maskTarget}
        options={[
          { value: "upholstery", label: "sama tapicerka" },
          { value: "product", label: "cały produkt" },
        ]}
        onChange={(maskTarget) => change({ maskTarget })}
      />
      <div className="retusz-row">
        <button type="button" className="chip" onClick={props.onMake} disabled={props.busy || uploading}>
          {mask?.ref ? "Zaznacz ponownie" : "Zaznacz automatycznie"}
          {price ? ` · ~${money(price)}` : ""}
        </button>
        <UploadButton label="Wgraj własną maskę PNG" accept="image/png" onUpload={props.onOwn} />
        {mask?.own && (
          <button type="button" className="chip" onClick={() => change({ ownMask: null })}>
            Usuń własną maskę
          </button>
        )}
      </div>
      {mask?.own && <div className="hint">własna maska: {mask.own.name}</div>}
      {mask?.warning && <div className="hint retusz-warning">{mask.warning}</div>}
      {mask && (
        <div className="hint">
          sprawdź maskę w podglądzie („maska”) przed zmianą koloru · ta sama maska służy do kolejnych kolorów
        </div>
      )}
    </>
  );
}
