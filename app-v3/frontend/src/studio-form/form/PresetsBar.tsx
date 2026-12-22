import { useRef, useState } from "react";
import { useStored } from "@/lib/useStored";
import { Dialog } from "@/ui/Dialog";
import { useStudio } from "../context";
import { isPreset, mergePresets, PRESETS_KEY, type Preset, readPreset, toPreset } from "../presets";
import { TextInput } from "./fields";

export function PresetsBar() {
  const { catalogue, choices, set } = useStudio();
  const [stored, setPresets] = useStored<Preset[]>(PRESETS_KEY, []);
  const presets = Array.isArray(stored) ? stored.filter(isPreset) : [];
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [name, setName] = useState<string | null>(null); // the open "save" window
  const file = useRef<HTMLInputElement>(null);

  function apply(preset: Preset) {
    const { patch, gone } = readPreset(preset, catalogue);
    set(patch);
    setMessage(
      gone.length
        ? `Wczytano „${preset.name}”. Nie ma już w katalogu: ${gone.join(", ")} — zostaje obecny wybór.`
        : `Wczytano „${preset.name}” — zdjęcie bazowe i seed bez zmian.`,
    );
  }

  function save() {
    const wanted = name?.trim();
    if (!wanted) return;
    setPresets(mergePresets(presets, [toPreset(wanted, choices.form)]));
    setMessage(`Zapisano „${wanted}”.`);
    setSelected(wanted);
    setName(null);
  }

  function exportAll() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(presets, null, 2)], { type: "application/json" }),
    );
    link.download = "nano-sofa-presets.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async function importFile(chosen: File | undefined) {
    if (!chosen) return;
    try {
      const incoming: unknown = JSON.parse(await chosen.text());
      if (!Array.isArray(incoming)) throw new Error("not a list");
      const valid = incoming.filter(isPreset);
      setPresets(mergePresets(presets, valid));
      setMessage(`Zaimportowano ${valid.length} preset(ów).`);
    } catch {
      setMessage("Nie udało się wczytać pliku presetów (zły format).");
    }
  }

  return (
    <div className="presets">
      <span className="presets-label">Presety</span>
      <select
        className="select presets-select"
        aria-label="Wczytaj preset"
        value={selected}
        onChange={(e) => {
          setSelected(e.target.value);
          const preset = presets.find((p) => p.name === e.target.value);
          if (preset) apply(preset);
        }}
      >
        <option value="">— wczytaj preset —</option>
        {presets.map((p) => (
          <option key={p.name} value={p.name}>
            {p.name}
          </option>
        ))}
      </select>
      <button type="button" className="preset-btn primary" onClick={() => setName(selected)}>
        Zapisz bieżące
      </button>
      <button
        type="button"
        className="preset-btn"
        disabled={!selected}
        onClick={() => {
          setPresets(presets.filter((p) => p.name !== selected));
          setMessage(`Usunięto „${selected}”.`);
          setSelected("");
        }}
      >
        Usuń
      </button>
      <button type="button" className="preset-btn" disabled={!presets.length} onClick={exportAll}>
        Eksport
      </button>
      <button type="button" className="preset-btn" onClick={() => file.current?.click()}>
        Import
      </button>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        aria-label="Plik presetów"
        onChange={(e) => {
          importFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <span className="presets-msg" aria-live="polite">
        {message}
      </span>
      {name !== null && (
        <Dialog title="Zapisz preset" onClose={() => setName(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <TextInput label="Nazwa presetu" value={name} onChange={setName} maxLength={80} />
            <div className="dialog-actions">
              <button type="submit" className="primary-btn" disabled={!name.trim()}>
                {presets.some((p) => p.name === name.trim()) ? "Zastąp" : "Zapisz"}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
