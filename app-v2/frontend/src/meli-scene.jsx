/*
  Nano Sofa — Meli Tła (Lab). A folder of bed packshots in three steps, each run
  over every photo with one click (Nano Banana 3, the user's own Google key):
   1. masks   — the bed marked on each photo; check it, redo it, or upload a PNG;
   2. background — one uploaded photo applied behind every bed; the bed keeps
      its original pixels. An optional placement photo (a bed standing in a
      room) decides where in the frame and in the room the bed goes; its bed is
      marked once per photo, then the server moves the packshot's bed to match;
   3. fill (optional) — mattress, bedding, plush toys, on top of step 2 (or on
      the packshot itself when step 2 was skipped).
  Redoing a step drops that photo's later steps: they were made from the old one.
*/
import React, { useState, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/geist-sans/300.css";
import "@fontsource/geist-sans/400.css";
import "@fontsource/geist-sans/500.css";
import "@fontsource/geist-sans/600.css";
import "@fontsource/geist-sans/700.css";
import "@fontsource/geist-mono/400.css";
import "@fontsource/geist-mono/500.css";
import "./styles-v2.css";
import "./editorial.css";
import { NanoTopbar, PageIntro } from "./header.jsx";
import { Ic, fileSlug } from "./meli-common.jsx";

const GOOGLE_KEY_STORAGE = "nano-sofa-v2-api-key";   // shared with the studio page
const MAX_PHOTOS = 40;   // /api/outputs/zip packs at most 50 files
const PARALLEL = 3;      // requests in flight at once
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
// These fail the same way for every photo — stop instead of repeating them.
const FATAL = new Set(["AUTH_INVALID_KEY", "BILLING_REQUIRED", "CREDITS_DEPLETED", "MISSING_API_KEY", "UNKNOWN_MODEL", "BAD_BACKGROUND", "BAD_PLACEMENT", "BAD_ITEM_IMAGE"]);
const VIEWS = [
  { id: "photo", label: "oryginał" },
  { id: "mask", label: "maska" },
  { id: "bg", label: "tło" },
  { id: "fill", label: "wypełnienie" },
];
const STEP_VERB = { mask: "zaznaczam łóżko…", bg: "zmieniam tło…", fill: "wypełniam łóżko…" };
const FILL_ITEMS = [
  { id: "mattress", label: "materac" },
  { id: "bedding", label: "pościel", layout: true },   // layout: takes an arrangement photo too
  { id: "plush", label: "pluszaki", layout: true },
];

let nextId = 1;

function stem(name) {
  return (name || "lozko").replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "-");
}

// Every file under a dropped folder (readEntries returns at most 100 at a time).
async function filesOfEntry(entry) {
  if (entry.isFile) return [await new Promise((ok, no) => entry.file(ok, no))];
  const reader = entry.createReader();
  const out = [];
  for (;;) {
    const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
    if (!batch.length) return out;
    for (const child of batch) out.push(...await filesOfEntry(child));
  }
}
async function droppedFiles(dataTransfer) {
  // Entries must be read synchronously, before the event ends.
  const files = [...dataTransfer.files];
  const entries = [...(dataTransfer.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!entries.some(e => e.isDirectory)) return files;
  return (await Promise.all(entries.map(filesOfEntry))).flat();
}

function PhotoSlot({ photo, onPick, label, disabled }) {
  const ref = useRef(null);
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <input ref={ref} type="file" accept={IMAGE_TYPES.join(",")} style={{ display: "none" }}
        onChange={e => { onPick(e.target.files[0]); e.target.value = ""; }} />
      {photo && <img src={photo.url} alt={label} style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 6 }} />}
      <button className="meli-own" disabled={disabled} onClick={() => ref.current.click()}>{photo ? "podmień ·" : "+"} {label}</button>
      {photo && <button className="meli-own" disabled={disabled} onClick={() => onPick(null)}>usuń</button>}
    </div>
  );
}

function App() {
  const [apiKey, setApiKey] = useState(() => { try { return localStorage.getItem(GOOGLE_KEY_STORAGE) || ""; } catch { return ""; } });
  useEffect(() => { try { localStorage.setItem(GOOGLE_KEY_STORAGE, apiKey); } catch {} }, [apiKey]);
  const [showKeyEdit, setShowKeyEdit] = useState(false);
  const [config, setConfig] = useState(null);
  const [modelId, setModelId] = useState("");
  useEffect(() => {
    fetch("/api/retusz/config").then(r => r.ok ? r.json() : Promise.reject())
      .then(c => { setConfig(c); setModelId(c.default_model || ""); })
      .catch(() => setConfig({ models: [], error: true }));
  }, []);
  const models = (config && config.models) || [];
  const model = models.find(m => m.id === modelId);

  // ---- photos: {id, file, url, w, h, mask, bg, fill, state: ""|"queued"|step, error} ----
  const [items, setItems] = useState([]);
  const patch = (id, change) => setItems(list => list.map(it => it.id === id ? { ...it, ...change } : it));
  const folderRef = useRef(null);
  const filesRef = useRef(null);
  const maskFileRef = useRef(null);
  const maskForRef = useRef(null);
  const [view, setView] = useState("photo");
  const [error, setError] = useState(null);
  const errRef = useRef(null);
  useEffect(() => { if (error && errRef.current) errRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [error]);

  const addPhotos = (files) => {
    const visible = files.filter(f => !f.name.startsWith("."));
    const picked = visible.filter(f => IMAGE_TYPES.includes(f.type))
      .sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, "pl", { numeric: true }));
    const room = Math.max(0, MAX_PHOTOS - items.length);
    const notes = [];
    if (picked.length < visible.length) notes.push(`pominięto ${visible.length - picked.length} plików innych niż JPG / PNG / WEBP`);
    if (picked.length > room) notes.push(`limit to ${MAX_PHOTOS} zdjęć w partii — pominięto ${picked.length - room}`);
    setError(notes.length ? { code: "POMINIĘTE PLIKI", message: notes.join("; ") + "." } : null);
    const added = picked.slice(0, room).map(f => (
      { id: nextId++, file: f, url: URL.createObjectURL(f), mask: null, bg: null, fill: null, state: "", error: null }));
    setItems(list => [...list, ...added]);
  };
  const onDrop = async (e) => {
    e.preventDefault();
    if (busy) return;
    try { addPhotos(await droppedFiles(e.dataTransfer)); }
    catch { setError({ code: "BAD_FOLDER", message: "Nie udało się odczytać folderu. Użyj przycisku „wybierz folder”." }); }
  };

  // ---- step inputs ----------------------------------------------------------
  const asPhoto = (f) => f ? { file: f, url: URL.createObjectURL(f) } : null;
  const [background, setBackground] = useState(null);
  const [bgNote, setBgNote] = useState("");
  const [placement, setPlacement] = useState(null);     // {file, url, mask?} — how the bed stands
  const [fillOn, setFillOn] = useState({ mattress: true, bedding: false, plush: false });
  const [fillPhotos, setFillPhotos] = useState({});     // what it looks like
  const [layoutPhotos, setLayoutPhotos] = useState({}); // how it lies in a bed
  const pickFill = (setter, id) => (f) => {
    setter(prev => ({ ...prev, [id]: asPhoto(f) }));
    if (f) setFillOn(prev => ({ ...prev, [id]: true }));
  };
  const [fillNote, setFillNote] = useState("");
  const chosen = FILL_ITEMS.filter(i => fillOn[i.id]);

  const onPickMask = (f) => {
    if (f && maskForRef.current != null) {
      patch(maskForRef.current, { mask: { mask_url: URL.createObjectURL(f), file: f }, bg: null, fill: null, error: null });
    }
    maskForRef.current = null;
  };

  // ---- run ------------------------------------------------------------------
  const [busy, setBusy] = useState("");             // "" | step
  const [spent, setSpent] = useState(0);
  const [zipBusy, setZipBusy] = useState(false);
  const abortRef = useRef(null);
  useEffect(() => () => abortRef.current && abortRef.current.abort(), []);

  const formFor = (step, it, placementMask) => {
    const fd = new FormData();
    fd.append("api_key", apiKey.trim());
    fd.append("model", modelId);
    if (step === "fill" && it.bg) fd.append("image_ref", it.bg.image_ref);
    else fd.append("image", it.file);
    if (step === "mask") return fd;
    // A placed bed has moved, so the background render carries its own mask.
    if (step === "fill" && it.bg && it.bg.mask_ref) fd.append("mask_ref", it.bg.mask_ref);
    else if (it.mask.file) fd.append("mask", it.mask.file); else fd.append("mask_ref", it.mask.mask_ref);
    if (step === "bg") {
      fd.append("background", background.file);
      fd.append("note", bgNote);
      if (placementMask) {
        fd.append("placement", placement.file);
        fd.append("placement_mask_ref", placementMask.mask_ref);
      }
    } else {
      fd.append("items", chosen.map(i => i.id).join(","));
      for (const i of chosen) {
        if (fillPhotos[i.id]) fd.append(`${i.id}_image`, fillPhotos[i.id].file);
        if (layoutPhotos[i.id]) fd.append(`${i.id}_layout`, layoutPhotos[i.id].file);
      }
      fd.append("note", fillNote);
    }
    return fd;
  };

  const runOne = async (step, it, controller, placementMask) => {
    patch(it.id, { state: step, error: null });
    const url = { mask: "/api/meli-scene/mask", bg: "/api/meli-scene/background", fill: "/api/meli-scene/fill" }[step];
    try {
      const r = await fetch(url, { method: "POST", body: formFor(step, it, placementMask), signal: controller.signal });
      const data = await r.json().catch(() => null);
      if (!r.ok || !data || !data.success) {
        const err = { message: (data && data.error) || "Nie udało się wykonać edycji.", code: data && data.error_code, detail: data && data.detail_en };
        patch(it.id, { state: "", error: { ...err, step } });
        if (err.code === "BAD_PLACEMENT") setPlacement(p => p && { ...p, mask: null });   // marked anew next time
        if (FATAL.has(err.code)) { setError(err); controller.abort(); }
        return;
      }
      setSpent(s => s + Number(data.cost || 0));
      const later = step === "mask" ? { bg: null, fill: null } : step === "bg" ? { fill: null } : {};
      patch(it.id, { state: "", [step]: data, ...later });
    } catch {
      patch(it.id, { state: "", error: controller.signal.aborted ? null
        : { step, code: "NETWORK_TIMEOUT", message: "Błąd sieci lub przekroczono czas oczekiwania." } });
    }
  };

  // The bed on the placement photo, marked once and then used for every packshot.
  const markPlacement = async (controller) => {
    const fd = new FormData();
    fd.append("api_key", apiKey.trim());
    fd.append("model", modelId);
    fd.append("image", placement.file);
    let err;
    try {
      const r = await fetch("/api/meli-scene/mask", { method: "POST", body: fd, signal: controller.signal });
      const data = await r.json().catch(() => null);
      if (r.ok && data && data.success) {
        setSpent(s => s + Number(data.cost || 0));
        if (data.coverage >= 0.01) {
          setPlacement(p => p && { ...p, mask: data });
          return data;
        }
        err = { code: "BAD_PLACEMENT", message: "Nie widać łóżka na zdjęciu wzoru ustawienia. Wybierz inne albo je usuń." };
      } else {
        err = { code: data && data.error_code, detail: data && data.detail_en,
          message: `Wzór ustawienia: ${(data && data.error) || "nie udało się zaznaczyć łóżka."}` };
      }
    } catch {
      err = controller.signal.aborted ? null
        : { code: "NETWORK_TIMEOUT", message: "Wzór ustawienia: błąd sieci lub przekroczono czas oczekiwania." };
    }
    setError(err);
    return null;
  };

  const run = async (step, targets) => {
    if (busy) return;
    setError(null);
    if (!apiKey.trim()) { setError({ code: "MISSING_API_KEY", message: "Wklej klucz Google (AIza…) na górze strony." }); setShowKeyEdit(true); return; }
    if (!items.length) { setError({ code: "MISSING_BASE_IMAGE", message: "Dodaj folder ze zdjęciami łóżek (krok 1)." }); return; }
    if (step !== "mask" && !targets.length) { setError({ code: "MISSING_MASK", message: "Najpierw zaznacz maski łóżek (krok 1)." }); return; }
    if (step === "bg" && !background) { setError({ code: "MISSING_BACKGROUND", message: "Wgraj zdjęcie tła (krok 2)." }); return; }
    if (step === "fill" && !chosen.length) { setError({ code: "MISSING_ITEMS", message: "Wybierz, co dodać do łóżek (krok 3)." }); return; }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(step);
    setView(step);
    const ids = new Set(targets.map(t => t.id));
    setItems(list => list.map(it => ids.has(it.id) ? { ...it, state: "queued", error: null } : it));
    let placementMask = null;
    if (step === "bg" && placement) {
      placementMask = placement.mask || await markPlacement(controller);
      if (!placementMask) controller.abort();
    }
    const queue = [...targets];
    const worker = async () => {
      while (queue.length && !controller.signal.aborted) await runOne(step, queue.shift(), controller, placementMask);
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
    setItems(list => list.map(it => it.state ? { ...it, state: "" } : it));
    setBusy("");
  };

  const unmasked = items.filter(it => !it.mask);
  const masked = items.filter(it => it.mask);
  const maskTargets = unmasked.length ? unmasked : items;
  const failed = items.filter(it => it.error);
  const count = { photo: items.length, mask: masked.length, bg: items.filter(it => it.bg).length, fill: items.filter(it => it.fill).length };
  // What the current view offers for download: results only, never masks.
  const results = view === "bg" || view === "fill" ? items.filter(it => it[view]) : [];
  const dlName = (it, kind) => `${stem(it.file.name)}-${kind === "bg" ? "tlo" : "wypelnienie"}.${it[kind].format || "jpg"}`;

  const cost = (list, extra = 0) => {
    if (!model || !list.length) return "";
    const sum = list.reduce((s, it) => s + (model.prices[it.w && Math.max(it.w, it.h) <= 1200 ? "1K" : "2K"] || 0), extra);
    return sum ? ` · ~$${sum.toFixed(2)}` : "";
  };

  const downloadAll = async () => {
    if (!results.length || zipBusy) return;
    setZipBusy(true);
    try {
      const zipName = `meli-${view === "bg" ? "tlo" : "wypelnienie"}${background ? "-" + fileSlug(stem(background.file.name)) : ""}.zip`;
      const r = await fetch("/api/outputs/zip", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: results.map(it => ({ url: it[view].image_url, filename: dlName(it, view) })), zip_name: zipName }) });
      if (!r.ok) throw new Error(`Nie udało się spakować zdjęć (${r.status}).`);
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url; a.download = zipName; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      setError({ message: e.message || "Nie udało się pobrać paczki.", code: "ZIP_FAILED" });
    } finally {
      setZipBusy(false);
    }
  };

  const stepButton = (step, targets, label, extra = 0) => (
    <button className="foot-gen" style={{ marginTop: 14, ...(busy ? { opacity: .6, cursor: "wait" } : {}) }}
      disabled={!!busy} onClick={() => run(step, targets)}>
      <span className="ico">{Ic.sparkle}</span>
      <span>{busy === step ? "Pracuję…" : `${label}${targets.length ? ` (${targets.length})` : ""}${cost(targets, extra)}`}</span>
    </button>
  );
  const inRun = items.filter(it => it.state).length;

  return (
    <div className="app-frame">
      <NanoTopbar active="meli-scene" apiKey={apiKey} setApiKey={setApiKey} showKeyEdit={showKeyEdit} setShowKeyEdit={setShowKeyEdit} />
      <div className="shell">
      {/* ================= LEFT — grid of photos ================= */}
      <section className="stage-pane">
        <div className="stage-canvas mb-stage" onDragOver={e => e.preventDefault()} onDrop={onDrop}>
          {items.length === 0 ? (
            <div className="ed-placeholder mb-empty">
              Tu pojawią się packshoty łóżek.<br />
              <span style={{ opacity: .6 }}>Upuść folder ze zdjęciami tutaj albo wybierz go po prawej.</span>
            </div>
          ) : (
            <>
              <div className="mb-bar">
                <div className="seg">
                  {VIEWS.map(v => (
                    <button key={v.id} className={view === v.id ? "on" : ""} onClick={() => setView(v.id)}>{v.label} {count[v.id]}</button>
                  ))}
                </div>
                <span className="mb-count">
                  {failed.length ? `${failed.length} z błędem · ` : ""}w tej sesji ≈ ${spent.toFixed(3)}
                </span>
                {failed.length > 0 && !busy && (
                  <button className="mb-btn" onClick={() => { const step = failed[0].error.step; run(step, failed.filter(it => it.error.step === step)); }}>ponów nieudane</button>
                )}
                {results.length > 0 && (
                  <button className="ed-dl mb-zip" onClick={downloadAll} disabled={zipBusy}>
                    {zipBusy ? "Pakuję…" : `↓ Pobierz wszystkie (${results.length}) · ZIP`}
                  </button>
                )}
              </div>
              <input ref={maskFileRef} type="file" accept="image/png" style={{ display: "none" }}
                onChange={e => { onPickMask(e.target.files[0]); e.target.value = ""; }} />
              <div className="mb-grid">
                {items.map(it => {
                  const shown = view === "bg" || view === "fill" ? it[view] : null;
                  const warning = view === "mask" ? it.mask && it.mask.warning : shown && shown.warning;
                  const missing = view !== "photo" && !it[view] && !it.state && !it.error;
                  return (
                    <figure key={it.id} className={"mb-tile " + (it.error ? "error" : view !== "photo" && it[view] ? "done" : "")}>
                      <div className="mb-img">
                        <img src={shown ? shown.image_url : it.url} alt={it.file.name}
                          style={missing ? { opacity: .35 } : undefined}
                          onLoad={e => { if (!shown && !it.w) patch(it.id, { w: e.target.naturalWidth, h: e.target.naturalHeight }); }} />
                        {/* photo × mask: only the marked bed stays visible */}
                        {view === "mask" && it.mask && (
                          <img src={it.mask.mask_url} alt="maska łóżka" style={{ position: "absolute", inset: 0, mixBlendMode: "multiply" }} />
                        )}
                        {it.state && (
                          <div className="mb-veil">
                            {it.state !== "queued" && <div className="ed-spinner"></div>}
                            {it.state === "queued" ? "w kolejce" : STEP_VERB[it.state]}
                          </div>
                        )}
                        {it.error && (
                          <div className="mb-veil err" title={it.error.detail || ""}>
                            <strong>{it.error.code || "Błąd"}</strong>
                            {it.error.message}
                          </div>
                        )}
                        {!busy && (
                          <button type="button" className="mb-x" title="usuń zdjęcie z partii"
                            onClick={() => setItems(list => list.filter(x => x.id !== it.id))}>×</button>
                        )}
                      </div>
                      <figcaption>
                        <span className="nm" title={it.file.webkitRelativePath || it.file.name}>{it.file.name}</span>
                        {shown && <a href={shown.image_url} target="_blank" rel="noreferrer" title="otwórz w pełnym rozmiarze">⤢</a>}
                        {shown && <a href={shown.image_url} download={dlName(it, view)} title="pobierz">↓</a>}
                        {!busy && view === "mask" && (
                          <button type="button" title="wgraj własną maskę PNG (łóżko białe, reszta czarna)"
                            onClick={() => { maskForRef.current = it.id; maskFileRef.current.click(); }}>↑</button>
                        )}
                        {!busy && view !== "photo" && (view === "mask" || it.mask) && (
                          <button type="button" title="zrób ten krok jeszcze raz dla tego zdjęcia" onClick={() => run(view, [it])}>↻</button>
                        )}
                      </figcaption>
                      {warning && <div className="hint" style={{ color: "#a4471b" }}>{warning}</div>}
                    </figure>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </section>

      {/* ================= RIGHT — steps ================= */}
      <section className="form-pane">
        <PageIntro eyebrow={<>Lab · Meli Tła · Nano Banana 3 · <a href="/meli-batch">zmiana koloru drewna →</a></>}>
          Cały folder packshotów łóżek w jednym nowym otoczeniu: zaznacz łóżka, dodaj zdjęcie tła
          i zastosuj je do wszystkich, a na koniec, jeśli chcesz, wypełnij łóżka.
        </PageIntro>

        {config && (config.error || !models.length) && <div className="ed-err"><strong>CONFIG</strong> — nie udało się pobrać listy modeli z serwera.</div>}
        {error && (
          <div className="ed-err" ref={errRef}>
            <strong>{error.code || "Błąd"}</strong> — {error.message}
            {error.detail && <div style={{ marginTop: 6, fontFamily: "'Geist Mono', monospace", fontSize: 11, opacity: .8, wordBreak: "break-word" }}>Szczegóły od Google: {error.detail}</div>}
          </div>
        )}

        {/* 01 — photos + masks */}
        <div className="section">
          <div className="sec-head">
            <div className="num">01</div>
            <div className="title serif">Zdjęcia i maski</div>
            <div className="summary">{items.length ? `maski ${masked.length} / ${items.length}` : "wymagane"}</div>
          </div>
          <p className="sec-help">Do {MAX_PHOTOS} zdjęć. Gemini zaznacza łóżko na każdym z nich; w widoku „maska” zostaje widoczne tylko to, co zaznaczył.</p>
          <div className="sec-body">
            <input ref={folderRef} type="file" webkitdirectory="" multiple style={{ display: "none" }} data-testid="folder"
              onChange={e => { addPhotos([...e.target.files]); e.target.value = ""; }} />
            <input ref={filesRef} type="file" accept={IMAGE_TYPES.join(",")} multiple style={{ display: "none" }} data-testid="files"
              onChange={e => { addPhotos([...e.target.files]); e.target.value = ""; }} />
            <div className={"up-row " + (items.length ? "has" : "")} onClick={() => !busy && folderRef.current.click()}
              onDragOver={e => e.preventDefault()} onDrop={onDrop}>
              <div className="up-thumb">{Ic.upload}</div>
              <div className="up-body">
                <div className="lead">{items.length ? `Dodano ${items.length} — upuść kolejne` : "Upuść folder z packshotami"}</div>
                <div className="help">lub kliknij i wybierz folder · JPG / PNG / WEBP</div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button className="meli-own" disabled={!!busy} onClick={() => filesRef.current.click()}>wybierz pojedyncze pliki</button>
              {items.length > 0 && <button className="meli-own" disabled={!!busy} onClick={() => setItems([])}>wyczyść partię</button>}
            </div>
            {stepButton("mask", maskTargets, items.length && !unmasked.length ? "Zaznacz wszystkie od nowa" : "Zaznacz maski")}
            {masked.length > 0 && <div className="hint">sprawdź maski przed krokiem 2 · na kaflu: ↻ zaznacza ponownie, ↑ wgrywa własną maskę PNG</div>}
          </div>
        </div>

        {/* 02 — background */}
        <div className="section">
          <div className="sec-head">
            <div className="num">02</div>
            <div className="title serif">Tło</div>
            <div className="summary">{background ? background.file.name : "wymagane"}</div>
          </div>
          <p className="sec-help">Jedno zdjęcie wnętrza dla wszystkich łóżek. Model dopasowuje jego perspektywę do każdego ujęcia i dodaje cienie; samo łóżko zostaje z oryginalnego zdjęcia.</p>
          <div className="sec-body">
            <PhotoSlot photo={background} label="zdjęcie tła" disabled={!!busy} onPick={f => setBackground(asPhoto(f))} />
            <div className="field-lbl" style={{ marginTop: 14 }}>wzór ustawienia (opcjonalnie)</div>
            <PhotoSlot photo={placement} label="jak łóżko stoi na tle" disabled={!!busy} onPick={f => setPlacement(asPhoto(f))} />
            {placement && placement.mask && (
              <div style={{ position: "relative", width: 150, marginTop: 8, borderRadius: 6, overflow: "hidden" }} title="łóżko rozpoznane na wzorze">
                <img src={placement.url} alt="wzór ustawienia" style={{ display: "block", width: "100%" }} />
                <img src={placement.mask.mask_url} alt="łóżko rozpoznane na wzorze" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", mixBlendMode: "multiply" }} />
              </div>
            )}
            <div className="hint">
              {placement
                ? "ze wzoru idzie miejsce i wielkość łóżka w kadrze, proporcje zdjęcia i ustawienie w pokoju; kąt łóżka zostaje z packshotu, więc wybierz wzór z podobnego kąta"
                : "zdjęcie łóżka stojącego w pokoju, np. oryginalna aranżacja; bez wzoru łóżko zostaje w tym miejscu kadru co na packshocie"}
            </div>
            <div className="field-lbl" style={{ marginTop: 14 }}>dodatkowe polecenie (opcjonalnie, po angielsku)</div>
            <textarea className="input" value={bgNote} maxLength={400} placeholder="np. leave the rug out" onChange={e => setBgNote(e.target.value)} />
            {stepButton("bg", masked, "Zastosuj tło do wszystkich", placement && !placement.mask && model ? model.prices["2K"] || 0 : 0)}
            {items.length > 0 && masked.length > 0 && unmasked.length > 0 && <div className="hint">{unmasked.length} zdj. bez maski zostanie pominiętych</div>}
          </div>
        </div>

        {/* 03 — fill */}
        <div className="section">
          <div className="sec-head">
            <div className="num">03</div>
            <div className="title serif">Wypełnienie łóżek</div>
            <div className="summary">{chosen.length ? chosen.map(i => i.label).join(", ") : "opcjonalne"}</div>
          </div>
          <p className="sec-help">Opcjonalnie. Idzie na zdjęcia z nowym tłem, a tam, gdzie tła nie ma, na oryginał. Zdjęcie produktu mówi, jak rzecz wygląda; „jak leży w łóżku” — gdzie i jak ją ułożyć, np. ze zdjęcia oryginalnej aranżacji. Oba są opcjonalne; samo zdjęcie ułożenia daje też wygląd.</p>
          <div className="sec-body">
            {FILL_ITEMS.map(i => (
              <div key={i.id} style={{ marginBottom: 14 }}>
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, marginBottom: 6 }}>
                  <input type="checkbox" checked={fillOn[i.id]} disabled={!!busy} onChange={e => setFillOn({ ...fillOn, [i.id]: e.target.checked })} />
                  {i.label}
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", opacity: fillOn[i.id] ? 1 : .55 }}>
                  <PhotoSlot photo={fillPhotos[i.id]} label={`${i.label}: zdjęcie produktu`} disabled={!!busy}
                    onPick={pickFill(setFillPhotos, i.id)} />
                  {i.layout && <PhotoSlot photo={layoutPhotos[i.id]} label={`${i.label}: jak leży w łóżku`} disabled={!!busy}
                    onPick={pickFill(setLayoutPhotos, i.id)} />}
                </div>
                {i.id === "plush" && fillPhotos.plush && <div className="hint">do łóżka idą dokładnie pluszaki ze zdjęcia produktu — kilka naraz pokaż na jednym zdjęciu</div>}
              </div>
            ))}
            <div className="field-lbl" style={{ marginTop: 14 }}>dodatkowe polecenie (opcjonalnie, po angielsku)</div>
            <textarea className="input" value={fillNote} maxLength={400} placeholder="np. white linen bedding, one teddy bear" onChange={e => setFillNote(e.target.value)} />
            {stepButton("fill", masked, "Wypełnij łóżka")}
            <div className="hint">w tym kroku model rysuje też fragmenty ramy przy materacu — porównaj drewno z widokiem „tło”</div>
          </div>
        </div>

        {models.length > 1 && (
          <div className="section">
            <div className="sec-head"><div className="num">04</div><div className="title serif">Model</div></div>
            <div className="sec-body"><div className="seg">
              {models.map(m => <button key={m.id} className={modelId === m.id ? "on" : ""} onClick={() => setModelId(m.id)}>{m.label}</button>)}
            </div></div>
          </div>
        )}

        <div className="form-foot">
          <div className="foot-summary">
            <div className="foot-lead">{busy ? `${STEP_VERB[busy]} zostało ${inRun}` : "Gotowe"}</div>
            <div className="foot-meta">
              <span className="mono">{model ? model.label : "—"}</span><span className="dot">·</span>
              <span className="mono">{items.length} zdj.</span>
            </div>
          </div>
          {busy && <div className="foot-actions"><button className="copy" onClick={() => abortRef.current.abort()}>zatrzymaj</button></div>}
        </div>
      </section>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
