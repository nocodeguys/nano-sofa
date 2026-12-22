import type { Colour, Material, Upload } from "@/api/types";
import { money } from "@/lib/format";
import type { Change } from "@/lib/useBatchForm";
import { Choice, Section } from "@/ui/bits";
import { Check } from "./Check";
import { ColourFields } from "./ColourFields";
import { FabricFields } from "./FabricFields";
import { type Mask, MODES, maskSize, type RetuszConfig, type RetuszForm, tooSmallFor } from "./form";
import { MaskFields } from "./MaskFields";

/** Section 02: what to do with the photo. */
export function EditSection(props: {
  form: RetuszForm;
  change: Change<RetuszForm>;
  photo: Upload | null;
  mask: Mask | null;
  colours: Colour[];
  materials: Material[];
  config: RetuszConfig | undefined;
  price: (size: string) => number | undefined;
  busy: boolean;
  onMakeMask: () => void;
  onOwnMask: (mask: Upload) => void;
}) {
  const { form, change, photo, config, price } = props;
  return (
    <Section num="02" title="Rodzaj edycji" summary={MODES.find((m) => m.value === form.mode)?.label}>
      <Choice value={form.mode} options={MODES} onChange={(mode) => change({ mode })} />

      {form.mode === "recolor" && (
        <>
          <MaskFields
            form={form}
            change={change}
            mask={props.mask}
            price={price(maskSize(photo))}
            busy={props.busy}
            onMake={props.onMakeMask}
            onOwn={props.onOwnMask}
          />
          <ColourFields form={form} change={change} colours={props.colours} />
          <FabricFields form={form} change={change} materials={props.materials} config={config} />
          <label className="field-lbl" htmlFor="retusz-note">
            dodatkowe polecenie (opcjonalnie, po angielsku)
          </label>
          <textarea
            id="retusz-note"
            className="input"
            value={form.note}
            maxLength={400}
            placeholder="np. keep the piping in a darker shade"
            onChange={(e) => change({ note: e.target.value })}
          />
          <Check checked={form.strict} onChange={(strict) => change({ strict })}>
            ściśle: poza maską zostają oryginalne piksele
          </Check>
          <Check checked={form.crop} onChange={(crop) => change({ crop })}>
            edytuj na wycinku wokół maski (więcej pikseli na tkaninę, wynik w pełnej rozdzielczości)
          </Check>
        </>
      )}

      {form.mode === "cutout" && (
        <>
          <p className="sec-help retusz-help">
            Produkt wycięty na przezroczyste tło (PNG z kanałem alfa) — do sklepu i marketplace’ów.
          </p>
          <Check checked={form.shadow} onChange={(shadow) => change({ shadow })}>
            zostaw miękki cień pod produktem
          </Check>
        </>
      )}

      {form.mode === "upscale" && (
        <>
          <p className="sec-help retusz-help">
            Powiększenie gotowego zdjęcia bez zmiany treści. Do 8K potrzebne jest wejście co najmniej ~2K.
          </p>
          <Choice
            label="rozmiar"
            value={form.size}
            options={(config?.upscale_sizes ?? ["2K", "4K", "8K"]).map((size) => ({
              value: size,
              label: `${size}${price(size) ? ` · ${money(price(size) as number)}` : ""}`,
              disabled: tooSmallFor(size, photo),
              title: tooSmallFor(size, photo) ? "to zdjęcie jest za małe na 8K" : undefined,
            }))}
            onChange={(size) => change({ size })}
          />
        </>
      )}
    </Section>
  );
}
