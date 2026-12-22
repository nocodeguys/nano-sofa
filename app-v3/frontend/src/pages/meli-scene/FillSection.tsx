/* 03 — a mattress, bedding and plush toys in the beds: from one photo, or from a photo of each. */
import type { Upload } from "@/api/types";
import { Choice, Section } from "@/ui/bits";
import { PhotoPicker } from "@/ui/PhotoPicker";
import type { FillItem, StagePlan } from "./model";
import type { FormProps } from "./PhotosSection";
import { StageButtons } from "./StageButtons";

const ITEMS: { id: FillItem; label: string; layout: boolean }[] = [
  { id: "mattress", label: "materac", layout: false },
  { id: "bedding", label: "pościel", layout: true },
  { id: "plush", label: "pluszaki", layout: true },
];

export function FillSection(props: FormProps & { plan: StagePlan | undefined }) {
  const { settings, change } = props;
  const on = new Set(settings.fill_items);
  const toggle = (id: FillItem, wanted: boolean) =>
    change({ fill_items: ITEMS.map((i) => i.id).filter((i) => (i === id ? wanted : on.has(i))) });
  /** Choosing a photo of a thing also means: put it in the bed. */
  const withItem = (id: FillItem, photo: Upload | null) =>
    photo ? { fill_items: ITEMS.map((i) => i.id).filter((i) => i === id || on.has(i)) } : {};
  const check = (id: FillItem, label: string) => (
    <label key={id} className="ms-check">
      <input type="checkbox" checked={on.has(id)} onChange={(e) => toggle(id, e.target.checked)} />
      {label}
    </label>
  );
  const set = settings.fill_mode === "set";

  return (
    <Section
      num="03"
      title="Wypełnienie łóżek"
      summary={
        ITEMS.filter((i) => on.has(i.id))
          .map((i) => i.label)
          .join(", ") || "opcjonalne"
      }
      help={
        <>
          Opcjonalnie. Idzie na zdjęcia z nowym tłem, a gdy partia nie ma teł — na oryginały.{" "}
          {set
            ? "Jedno zdjęcie pokazuje wszystko naraz, najlepiej gotowe, zaścielone łóżko: model bierze z niego wygląd i ułożenie."
            : "Zdjęcie produktu mówi, jak rzecz wygląda; „jak leży w łóżku” — gdzie i jak ją ułożyć, np. ze zdjęcia oryginalnej aranżacji. Oba są opcjonalne; samo zdjęcie ułożenia daje też wygląd."}
        </>
      }
    >
      <Choice
        value={settings.fill_mode}
        options={[
          { value: "set", label: "jedno zdjęcie" },
          { value: "each", label: "osobne zdjęcia" },
        ]}
        onChange={(fill_mode) => change({ fill_mode })}
      />
      <div className="ms-gap" />
      {set ? (
        <>
          <PhotoPicker
            photo={settings.fill_set ?? null}
            onPhoto={(photo) =>
              change({
                fill_set: photo,
                ...(photo ? { fill_items: ["mattress", "bedding", "plush"] } : {}),
              })
            }
            title="Zdjęcie całego wypełnienia"
            testId="fill-set"
          />
          <div className="field-lbl ms-gap">
            {settings.fill_set ? "co wziąć ze zdjęcia" : "co dodać do łóżka"}
          </div>
          <div className="ms-row">{ITEMS.map((i) => check(i.id, i.label))}</div>
        </>
      ) : (
        ITEMS.map((i) => (
          <div key={i.id} className={`ms-item${on.has(i.id) ? "" : " off"}`}>
            {check(i.id, i.label)}
            <div className="ms-pair">
              <PhotoPicker
                photo={settings.fill_products[i.id] ?? null}
                onPhoto={(photo) =>
                  change({
                    fill_products: { ...settings.fill_products, [i.id]: photo },
                    ...withItem(i.id, photo),
                  })
                }
                title={`${i.label}: zdjęcie produktu`}
                testId={`product-${i.id}`}
              />
              {i.layout && (
                <PhotoPicker
                  photo={settings.fill_layouts[i.id] ?? null}
                  onPhoto={(photo) =>
                    change({
                      fill_layouts: { ...settings.fill_layouts, [i.id]: photo },
                      ...withItem(i.id, photo),
                    })
                  }
                  title={`${i.label}: jak leży w łóżku`}
                  testId={`layout-${i.id}`}
                />
              )}
            </div>
            {i.id === "plush" && settings.fill_products.plush && (
              <div className="hint">
                do łóżka idą dokładnie pluszaki ze zdjęcia produktu — kilka naraz pokaż na jednym zdjęciu
              </div>
            )}
          </div>
        ))
      )}
      <label className="ms-gap ms-note">
        <span className="field-lbl">dodatkowe polecenie (opcjonalnie, po angielsku)</span>
        <textarea
          className="input"
          value={settings.fill_note}
          maxLength={400}
          placeholder="np. white linen bedding, one teddy bear"
          onChange={(e) => change({ fill_note: e.target.value }, { slow: true })}
        />
      </label>
      <StageButtons
        stage="fill"
        plan={props.plan}
        items={props.items}
        price={props.price}
        onRun={props.onRun}
      />
      <div className="hint">
        w tym kroku model rysuje też fragmenty ramy przy materacu — porównaj drewno z widokiem „tło”
      </div>
    </Section>
  );
}
