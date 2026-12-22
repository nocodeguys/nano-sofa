/*
  Nano Sofa — Meli Tła (Lab). A folder of bed packshots in three steps, each run
  over every photo with one click (Nano Banana 3, the user's own Google key):
   1. masks   — the bed marked on each photo; check it, redo it, or upload a PNG;
   2. background — every bed pasted into one uploaded photo of an empty room, at
      the same width, centre and floor line. Three sliders with a live preview
      set that place for the whole batch (or it is read once from a photo of a
      bed standing in a room). Room and bed keep their pixels; the model only
      adds the shadows;
   3. fill (optional) — mattress, bedding, plush toys, from one photo of them all
      or from a photo of each, on top of step 2 (or on the packshot itself when
      step 2 was skipped).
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
const SIZE_STORAGE = "nano-sofa-meli-scene-size";
const SMALL_EDGE = 1200;  // _SMALL_EDGE in studio/meli_scene.py
const MAX_PHOTOS = 40;   // /api/outputs/zip packs at most 50 files
const PARALLEL = 3;      // requests in flight at once
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
// These fail the same way for every photo — stop instead of repeating them.
const FATAL = new Set(["LOGIN_REQUIRED", "AUTH_INVALID_KEY", "BILLING_REQUIRED", "CREDITS_DEPLETED", "MISSING_API_KEY", "UNKNOWN_MODEL", "BAD_BACKGROUND", "BAD_PLACE", "BAD_ITEM_IMAGE"]);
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

// ---- where the bed stands: shares of the frame, one place for all photos ----
// The same rules as studio/bed_placement.py, for the preview and the defaults.
const MARGIN = 0.02;      // FRAME_MARGIN: kept free around the bed
const FEET = 0.95;        // default floor line: in front of the wall on interior photos
const CUT_EDGE = 640;     // preview size

function loadImage(url) {
  return new Promise((ok, no) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => no(new Error("image"));
    img.src = url;
  });
}

// The bed cut out of its packshot at preview size, and its box as shares of the photo.
async function cutBed(photoUrl, maskUrl) {
  const [photo, mask] = await Promise.all([loadImage(photoUrl), loadImage(maskUrl)]);
  const k = Math.min(1, CUT_EDGE / Math.max(photo.naturalWidth, photo.naturalHeight));
  const canvas = document.createElement("canvas");
  const w = canvas.width = Math.max(1, Math.round(photo.naturalWidth * k));
  const h = canvas.height = Math.max(1, Math.round(photo.naturalHeight * k));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(mask, 0, 0, w, h);
  const white = ctx.getImageData(0, 0, w, h).data;
  ctx.drawImage(photo, 0, 0, w, h);
  const out = ctx.getImageData(0, 0, w, h);
  const cols = new Array(w).fill(0), rows = new Array(h).fill(0);
  for (let i = 0; i < w * h; i++) {
    out.data[i * 4 + 3] = white[i * 4];
    if (white[i * 4] > 127) { cols[i % w]++; rows[(i / w) | 0]++; }
  }
  ctx.putImageData(out, 0, 0);
  const inCol = n => n >= Math.max(1, h * 0.005), inRow = n => n >= Math.max(1, w * 0.005);   // no stray specks
  if (!cols.some(inCol) || !rows.some(inRow)) return null;
  return { canvas, w, h, x0: cols.findIndex(inCol) / w, y0: rows.findIndex(inRow) / h,
    x1: (cols.findLastIndex(inCol) + 1) / w, y1: (rows.findLastIndex(inRow) + 1) / h };
}
const bedAspect = c => ((c.x1 - c.x0) * c.w) / ((c.y1 - c.y0) * c.h);
const median = list => [...list].sort((a, b) => a - b)[list.length >> 1];
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// One width at which every bed of the batch fits — the server would shrink a
// single bed that does not, and it would no longer match the others.
function widthLimit(cuts, ratio, feet) {
  return Math.min(1 - 2 * MARGIN / ratio, ...cuts.map(c => (feet - MARGIN) * bedAspect(c) / ratio));
}
function autoPlace(cuts) {
  return { width: median(cuts.map(c => c.x1 - c.x0)), centre: median(cuts.map(c => (c.x0 + c.x1) / 2)),
    feet: Math.min(1 - MARGIN, Math.max(FEET, median(cuts.map(c => c.y1)))) };
}

function BedPreview({ room, cut, place, style }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const W = canvas.width = CUT_EDGE, H = canvas.height = Math.round(CUT_EDGE / room.ratio);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(room.img, 0, 0, W, H);
    if (!cut || !place) return;
    const width = place.width * W;
    const centre = clamp(place.centre * W, MARGIN * H + width / 2, W - MARGIN * H - width / 2);
    const k = width / ((cut.x1 - cut.x0) * cut.w);
    ctx.drawImage(cut.canvas, centre - (cut.x0 + cut.x1) / 2 * cut.w * k, place.feet * H - cut.y1 * cut.h * k, cut.w * k, cut.h * k);
  }, [room, cut, place && place.width, place && place.centre, place && place.feet]);
  return <canvas ref={ref} style={{ display: "block", ...style }} />;
}

function PlaceSlider({ label, value, min, max, disabled, onChange }) {
  return (
    <label style={{ display: "grid", gridTemplateColumns: "104px 1fr 40px", gap: 10, alignItems: "center", fontSize: 12.5, marginTop: 8 }}>
      <span>{label}</span>
      <input type="range" min={min} max={max} step="0.005" value={value} disabled={disabled} style={{ width: "100%" }}
        onChange={e => onChange(Number(e.target.value))} />
      <span className="mono" style={{ textAlign: "right" }}>{Math.round(value * 100)}%</span>
    </label>
  );
}

function App() {
  const [apiKey, setApiKey] = useState(() => { try { return localStorage.getItem(GOOGLE_KEY_STORAGE) || ""; } catch { return ""; } });
  useEffect(() => { try { localStorage.setItem(GOOGLE_KEY_STORAGE, apiKey); } catch {} }, [apiKey]);
  const [size, setSize] = useState(() => { try { return localStorage.getItem(SIZE_STORAGE) === "1K" ? "1K" : "2K"; } catch { return "2K"; } });
  useEffect(() => { try { localStorage.setItem(SIZE_STORAGE, size); } catch {} }, [size]);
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
  const [room, setRoom] = useState(null);               // the background, loaded: {img, ratio}
  useEffect(() => {
    let on = true;
    setRoom(null);
    if (background) loadImage(background.url)
      .then(img => on && setRoom({ img, ratio: img.naturalWidth / img.naturalHeight })).catch(() => {});
    return () => { on = false; };
  }, [background]);
  // Beds cut out for the preview, by mask address (a new mask → a new cut-out).
  const [cuts, setCuts] = useState({});
  const cutJobs = useRef(new Map());
  const cutFor = (it) => {
    const key = it.mask.mask_url;
    if (!cutJobs.current.has(key)) cutJobs.current.set(key, cutBed(it.url, key).catch(() => null)
      .then(cut => { setCuts(prev => ({ ...prev, [key]: cut })); return cut; }));
    return cutJobs.current.get(key);
  };
  useEffect(() => { items.forEach(it => it.mask && cutFor(it)); }, [items]);
  const cutOf = it => it.mask && cuts[it.mask.mask_url];
  // null = automatic; the first run fixes it, so photos added later match the finished ones.
  const [place, setPlace] = useState(null);
  const placeFor = (list) => {
    const beds = list.filter(Boolean);
    if (!beds.length || !room) return null;
    const wanted = place || autoPlace(beds);
    const limit = widthLimit(beds, room.ratio, wanted.feet);
    return { ...wanted, width: Math.min(wanted.width, limit), limit };
  };
  const placeKey = p => p && background ? `${background.url} ${[p.width, p.centre, p.feet].map(v => v.toFixed(4)).join(",")} ${size}` : "";
  const bedCuts = items.map(cutOf).filter(Boolean);
  const placed = placeFor(bedCuts);
  const nowKey = placeKey(placed);
  const movePlace = change => setPlace({ width: placed.width, centre: placed.centre, feet: placed.feet, ...change });
  const [pattern, setPattern] = useState(null);         // {file, url} — a photo to read the place from
  const [fillOn, setFillOn] = useState({ mattress: true, bedding: false, plush: false });
  const [fillMode, setFillMode] = useState("set");      // "set": one photo of everything | "each"
  const [setPhoto, setSetPhoto] = useState(null);
  const pickSet = (f) => {
    setSetPhoto(asPhoto(f));
    if (f) setFillOn({ mattress: true, bedding: true, plush: true });
  };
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

  const formFor = (step, it, placeText) => {
    const fd = new FormData();
    fd.append("api_key", apiKey.trim());
    fd.append("model", modelId);
    fd.append("size", size);
    if (step === "fill" && it.bg) fd.append("image_ref", it.bg.image_ref);
    else fd.append("image", it.file);
    if (step === "mask") return fd;
    // A placed bed has moved, so the background render carries its own mask.
    if (step === "fill" && it.bg && it.bg.mask_ref) fd.append("mask_ref", it.bg.mask_ref);
    else if (it.mask.file) fd.append("mask", it.mask.file); else fd.append("mask_ref", it.mask.mask_ref);
    if (step === "bg") {
      fd.append("background", background.file);
      fd.append("place", placeText);
    } else {
      fd.append("items", chosen.map(i => i.id).join(","));
      if (fillMode === "set") { if (setPhoto) fd.append("set_image", setPhoto.file); }
      else for (const i of chosen) {
        if (fillPhotos[i.id]) fd.append(`${i.id}_image`, fillPhotos[i.id].file);
        if (layoutPhotos[i.id]) fd.append(`${i.id}_layout`, layoutPhotos[i.id].file);
      }
      fd.append("note", fillNote);
    }
    return fd;
  };

  const runOne = async (step, it, controller, key) => {
    patch(it.id, { state: step, error: null });
    const url = { mask: "/api/meli-scene/mask", bg: "/api/meli-scene/background", fill: "/api/meli-scene/fill" }[step];
    try {
      const r = await fetch(url, { method: "POST", body: formFor(step, it, key.split(" ")[1] || ""), signal: controller.signal });
      const data = await r.json().catch(() => null);
      if (!r.ok || !data || !data.success) {
        const err = { message: (data && data.error) || "Nie udało się wykonać edycji.", code: data && data.error_code, detail: data && data.detail_en };
        patch(it.id, { state: "", error: { ...err, step } });
        if (FATAL.has(err.code)) { setError(err); controller.abort(); }
        return;
      }
      setSpent(s => s + Number(data.cost || 0));
      const later = step === "mask" ? { bg: null, fill: null } : step === "bg" ? { fill: null } : {};
      patch(it.id, { state: "", [step]: { ...data, key, size }, ...later });
    } catch {
      patch(it.id, { state: "", error: controller.signal.aborted ? null
        : { step, code: "NETWORK_TIMEOUT", message: "Błąd sieci lub przekroczono czas oczekiwania." } });
    }
  };

  // The place of the bed on a photo of one standing in a room → the sliders.
  const readPattern = async () => {
    if (busy) return;
    setError(null);
    if (!apiKey.trim()) { setError({ code: "MISSING_API_KEY", message: "Wklej klucz Google (AIza…) na górze strony." }); setShowKeyEdit(true); return; }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy("pattern");
    const fd = new FormData();
    fd.append("api_key", apiKey.trim());
    fd.append("model", modelId);
    fd.append("size", "1K");      // only the bed's place is read from it
    fd.append("image", pattern.file);
    try {
      const r = await fetch("/api/meli-scene/mask", { method: "POST", body: fd, signal: controller.signal });
      const data = await r.json().catch(() => null);
      if (r.ok && data && data.success) {
        setSpent(v => v + Number(data.cost || 0));
        const bed = data.coverage >= 0.01 ? await cutBed(pattern.url, data.mask_url) : null;
        if (bed) setPlace({ width: clamp(bed.x1 - bed.x0, .1, 1), centre: (bed.x0 + bed.x1) / 2, feet: clamp(bed.y1, .5, 1 - MARGIN) });
        else setError({ code: "BAD_PLACE", message: "Nie widać łóżka na zdjęciu wzoru. Wybierz inne albo ustaw suwaki." });
      } else {
        setError({ code: data && data.error_code, detail: data && data.detail_en,
          message: `Wzór ustawienia: ${(data && data.error) || "nie udało się zaznaczyć łóżka."}` });
      }
    } catch {
      if (!controller.signal.aborted) setError({ code: "NETWORK_TIMEOUT", message: "Wzór ustawienia: błąd sieci lub przekroczono czas oczekiwania." });
    }
    setBusy("");
  };

  const run = async (step, targets) => {
    if (busy) return;
    setError(null);
    if (!apiKey.trim()) { setError({ code: "MISSING_API_KEY", message: "Wklej klucz Google (AIza…) na górze strony." }); setShowKeyEdit(true); return; }
    if (!items.length) { setError({ code: "MISSING_BASE_IMAGE", message: "Dodaj folder ze zdjęciami łóżek (krok 1)." }); return; }
    if (step !== "mask" && !targets.length) { setError({ code: "MISSING_MASK", message: "Najpierw zaznacz maski łóżek (krok 1)." }); return; }
    if (step === "bg" && !background) { setError({ code: "MISSING_BACKGROUND", message: "Wgraj zdjęcie tła (krok 2)." }); return; }
    if (step === "bg" && !room) { setError({ code: "BAD_BACKGROUND", message: "Zdjęcie tła jeszcze się wczytuje albo nie da się go odczytać." }); return; }
    if (step === "fill" && !chosen.length) { setError({ code: "MISSING_ITEMS", message: "Wybierz, co dodać do łóżek (krok 3)." }); return; }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(step);
    setView(step);
    const ids = new Set(targets.map(t => t.id));
    setItems(list => list.map(it => ids.has(it.id) ? { ...it, state: "queued", error: null } : it));
    let key = "";
    if (step === "bg") {
      const at = placeFor(await Promise.all(items.filter(it => it.mask).map(cutFor)));
      key = placeKey(at);
      if (at) setPlace({ width: at.width, centre: at.centre, feet: at.feet });
    }
    const queue = [...targets];
    const worker = async () => {
      while (queue.length && !controller.signal.aborted) await runOne(step, queue.shift(), controller, key);
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
    setItems(list => list.map(it => it.state ? { ...it, state: "" } : it));
    setBusy("");
  };

  const unmasked = items.filter(it => !it.mask);
  const masked = items.filter(it => it.mask);
  const maskTargets = unmasked.length ? unmasked : items;
  // A background made for another place or another room would not match the rest.
  const stale = it => !!it.bg && !!nowKey && it.bg.key !== nowKey;
  const bgMissing = masked.filter(it => !it.bg || stale(it));
  const bgTargets = bgMissing.length ? bgMissing : masked;
  const failed = items.filter(it => it.error);
  const count = { photo: items.length, mask: masked.length, bg: items.filter(it => it.bg).length, fill: items.filter(it => it.fill).length };
  // What the current view offers for download: results only, never masks.
  const results = view === "bg" || view === "fill" ? items.filter(it => it[view]) : [];
  const dlName = (it, kind) => `${stem(it.file.name)}-${kind === "bg" ? "tlo" : "wypelnienie"}.${it[kind].format || "jpg"}`;

  const cost = (list) => {
    if (!model || !list.length) return "";
    const sum = list.reduce((s, it) => s + (model.prices[size === "1K" || (it.w && Math.max(it.w, it.h) <= SMALL_EDGE) ? "1K" : "2K"] || 0), 0);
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

  const stepButton = (step, targets, label) => (
    <button className="foot-gen" style={{ marginTop: 14, ...(busy ? { opacity: .6, cursor: "wait" } : {}) }}
      disabled={!!busy} onClick={() => run(step, targets)}>
      <span className="ico">{Ic.sparkle}</span>
      <span>{busy === step ? "Pracuję…" : `${label}${targets.length ? ` (${targets.length})` : ""}${cost(targets)}`}</span>
    </button>
  );
  const inRun = items.filter(it => it.state).length;
  const fillCheck = i => (
    <label key={i.id} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
      <input type="checkbox" checked={fillOn[i.id]} disabled={!!busy} onChange={e => setFillOn({ ...fillOn, [i.id]: e.target.checked })} />
      {i.label}
    </label>
  );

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
                  const warning = view === "mask" ? it.mask && it.mask.warning
                    : [shown && shown.warning, shown && stale(it) && "zrobione przy innym ustawieniu łóżka, tle lub rozmiarze — ponów krok 2"].filter(Boolean).join(" · ");
                  const missing = view !== "photo" && !it[view] && !it.state && !it.error;
                  const preview = view === "bg" && !shown && room && placed && cutOf(it);
                  return (
                    <figure key={it.id} className={"mb-tile " + (it.error ? "error" : view !== "photo" && it[view] ? "done" : "")}>
                      <div className="mb-img">
                        {preview ? <BedPreview room={room} cut={preview} place={placed} style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : (
                        <img src={shown ? shown.image_url : it.url} alt={it.file.name}
                          style={missing ? { opacity: .35 } : undefined}
                          onLoad={e => { if (!shown && !it.w) patch(it.id, { w: e.target.naturalWidth, h: e.target.naturalHeight }); }} />
                        )}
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
                      {preview && !it.state && !it.error && <div className="hint">podgląd ustawienia, jeszcze bez cieni</div>}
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
            <div className="field-lbl" style={{ marginTop: 14 }}>rozmiar zdjęć — we wszystkich krokach</div>
            <div className="seg">
              {[["1K", `1K · do ${SMALL_EDGE} px`], ["2K", "2K · rozmiar packshotu"]].map(([id, label]) => (
                <button key={id} className={size === id ? "on" : ""} disabled={!!busy} onClick={() => setSize(id)}>
                  {label}{model ? ` · ~$${(model.prices[id] || 0).toFixed(2)}` : ""}
                </button>
              ))}
            </div>
            <div className="hint">cena za jedno zdjęcie w jednym kroku{size === "2K" && masked.some(it => it.mask.size === "1K") ? " · część masek zrobiono w 1K — do zdjęć 2K lepiej zaznaczyć je od nowa" : ""}</div>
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
          <p className="sec-help">Jedno zdjęcie pustego pokoju dla wszystkich łóżek. Każde łóżko staje w tym samym miejscu i w tej samej szerokości, a tło i łóżko zostają co do piksela takie jak na zdjęciach; model dodaje tylko cienie.</p>
          <div className="sec-body">
            <PhotoSlot photo={background} label="zdjęcie tła (bez łóżka)" disabled={!!busy}
              onPick={f => { setBackground(asPhoto(f)); if (f && masked.length) setView("bg"); }} />
            {placed && (
              <>
                <div className="field-lbl" style={{ marginTop: 14 }}>ustawienie łóżka — wspólne dla całej partii</div>
                <BedPreview room={room} cut={bedCuts[0]} place={placed} style={{ width: "100%", borderRadius: 8 }} />
                <PlaceSlider label="szerokość łóżka" value={placed.width} min={Math.min(.2, placed.limit)} max={placed.limit} disabled={!!busy} onChange={width => movePlace({ width })} />
                <PlaceSlider label="lewo / prawo" value={placed.centre} min={0} max={1} disabled={!!busy} onChange={centre => movePlace({ centre })} />
                <PlaceSlider label="linia podłogi" value={placed.feet} min={.5} max={1 - MARGIN} disabled={!!busy} onChange={feet => movePlace({ feet })} />
                <div className="hint">ustaw linię podłogi tak, żeby także tylne nogi stały na podłodze, a nie na ścianie</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10, alignItems: "center" }}>
                  {place && <button className="meli-own" disabled={!!busy} onClick={() => setPlace(null)}>ustaw automatycznie</button>}
                  <PhotoSlot photo={pattern} label="wzór: zdjęcie stojącego łóżka" disabled={!!busy} onPick={f => setPattern(asPhoto(f))} />
                  {pattern && (
                    <button className="meli-own" disabled={!!busy} onClick={readPattern}>
                      {busy === "pattern" ? "czytam wzór…" : `ustaw jak na wzorze${model ? ` · ~$${(model.prices["1K"] || 0).toFixed(2)}` : ""}`}
                    </button>
                  )}
                </div>
              </>
            )}
            {background && !placed && <div className="hint">podgląd i ustawienie łóżka pojawią się, gdy będą maski (krok 1)</div>}
            {stepButton("bg", bgTargets, masked.length && !bgMissing.length ? "Zastosuj tło od nowa" : "Zastosuj tło")}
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
          <p className="sec-help">Opcjonalnie. Idzie na zdjęcia z nowym tłem, a tam, gdzie tła nie ma, na oryginał. {fillMode === "set"
            ? "Jedno zdjęcie pokazuje wszystko naraz, najlepiej gotowe, zaścielone łóżko: model bierze z niego wygląd i ułożenie."
            : "Zdjęcie produktu mówi, jak rzecz wygląda; „jak leży w łóżku” — gdzie i jak ją ułożyć, np. ze zdjęcia oryginalnej aranżacji. Oba są opcjonalne; samo zdjęcie ułożenia daje też wygląd."}</p>
          <div className="sec-body">
            <div className="seg" style={{ marginBottom: 14 }}>
              <button className={fillMode === "set" ? "on" : ""} disabled={!!busy} onClick={() => setFillMode("set")}>jedno zdjęcie</button>
              <button className={fillMode === "each" ? "on" : ""} disabled={!!busy} onClick={() => setFillMode("each")}>osobne zdjęcia</button>
            </div>
            {fillMode === "set" && (
              <>
                <PhotoSlot photo={setPhoto} label="zdjęcie całego wypełnienia" disabled={!!busy} onPick={pickSet} />
                <div className="field-lbl" style={{ marginTop: 14 }}>{setPhoto ? "co wziąć ze zdjęcia" : "co dodać do łóżka"}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 18px", marginBottom: 14 }}>{FILL_ITEMS.map(fillCheck)}</div>
              </>
            )}
            {fillMode === "each" && FILL_ITEMS.map(i => (
              <div key={i.id} style={{ marginBottom: 14 }}>
                <div style={{ marginBottom: 6 }}>{fillCheck(i)}</div>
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
            <div className="foot-lead">{busy === "pattern" ? "czytam wzór ustawienia…" : busy ? `${STEP_VERB[busy]} zostało ${inRun}` : "Gotowe"}</div>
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
