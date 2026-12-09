/*
  Nano Sofa — Retusz (Lab). Nano Banana 3 edits on one photo, with the user's
  own Google key (localStorage "nano-sofa-v2-api-key", shared with the studio):
   - Kolor w masce: NB3 marks the upholstery (or the user uploads a mask), then
     a hard-mask edit recolours ONLY that area; "ściśle" lays the original
     pixels back outside the mask.
   - Packshot bez tła: the product cut out onto a transparent PNG.
   - Upscale: the photo re-rendered at 2K / 4K / 8K.
  Models come from /api/retusz/config (models.json surface "retusz"); colours
  and fabrics from /catalog.js (window.NS_CATALOG).
*/
import React, { useState, useRef, useEffect, useMemo } from "react";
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
const HEX_RE = /^#?[0-9a-fA-F]{6}$/;
const MODES = [
  { id: "recolor", label: "Kolor i tkanina", verb: "Zmień w masce" },
  { id: "cutout", label: "Packshot bez tła", verb: "Wytnij produkt" },
  { id: "upscale", label: "Upscale", verb: "Powiększ" },
];
const PRODUCTS = [
  { id: "sofa", label: "sofa" },
  { id: "bed", label: "łóżko" },
  { id: "chair", label: "fotel" },
];
const CHECKER = "repeating-conic-gradient(#e6e3dc 0% 25%, #f7f5f0 0% 50%) 50% / 20px 20px";

const CATALOG = (typeof window !== "undefined" && window.NS_CATALOG) || {};
const COLORS = Array.isArray(CATALOG.color_index) ? CATALOG.color_index.filter(c => c.fabric !== false) : [];
const MATERIALS = Array.isArray(CATALOG.materials) ? CATALOG.materials : [];

function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try { return localStorage.getItem(key) || initial; } catch { return initial; }
  });
  useEffect(() => { try { localStorage.setItem(key, value); } catch {} }, [key, value]);
  return [value, setValue];
}

async function postForm(url, fd) {
  try {
    const r = await fetch(url, { method: "POST", body: fd });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data || !data.success) {
      return { error: {
        message: (data && data.error) || "Nie udało się wykonać edycji.",
        code: data && data.error_code, detail: data && data.detail_en,
      } };
    }
    return { data };
  } catch {
    return { error: { message: "Błąd sieci lub przekroczono czas oczekiwania. Spróbuj ponownie.", code: "NETWORK_TIMEOUT" } };
  }
}

function App() {
  const [apiKey, setApiKey] = useStored(GOOGLE_KEY_STORAGE, "");
  const [showKeyEdit, setShowKeyEdit] = useState(false);
  const [config, setConfig] = useState(null);
  const [modelId, setModelId] = useState("");
  useEffect(() => {
    fetch("/api/retusz/config").then(r => r.json()).then(cfg => {
      setConfig(cfg);
      setModelId(cfg.default_model || "");
    }).catch(() => setConfig({ models: [], error: true }));
  }, []);
  const model = config && (config.models || []).find(m => m.id === modelId);
  // true / false when the server said whether the fabric has a close-up; undefined before config.
  const fabricPhoto = (id) => {
    const m = config && (config.materials || []).find(x => x.id === id);
    return m ? !!m.photo : undefined;
  };
  const price = (size) => model && model.prices && model.prices[size];

  const [mode, setMode] = useStored("nano-sofa-retusz-mode", "recolor");
  const [product, setProduct] = useStored("nano-sofa-retusz-product", "sofa");
  const [name, setName] = useState("");

  // ---- photo ------------------------------------------------------------------
  const [base, setBase] = useState(null);           // {file, url, w, h}
  const fileRef = useRef(null);
  const onPickBase = (f) => {
    if (!f) return;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      setBase({ file: f, url, w: img.naturalWidth, h: img.naturalHeight });
      setMask(null);
      setShown(null);
      setView("before");
    };
    img.src = url;
  };

  // ---- mask -------------------------------------------------------------------
  const [mask, setMask] = useState(null);           // {url, ref?, file?, coverage?, warning?}
  const [maskTarget, setMaskTarget] = useState("upholstery");
  const maskFileRef = useRef(null);
  const onPickMask = (f) => {
    if (!f) return;
    setMask({ url: URL.createObjectURL(f), file: f, uploaded: true });
    setView("mask");
  };

  // ---- recolour options -----------------------------------------------------------
  const [query, setQuery] = useState("");
  const [colorId, setColorId] = useState("");
  const [customHex, setCustomHex] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [keepColor, setKeepColor] = useState(false);   // change the weave only
  // Own fabric photos (e.g. the manufacturer's): [flat close-up, on a fold].
  const [fabricPhotos, setFabricPhotos] = useState([null, null]);
  const fabricInputs = [useRef(null), useRef(null)];
  const setFabricPhoto = (i, f) => setFabricPhotos(prev => {
    const next = [...prev];
    if (next[i]) URL.revokeObjectURL(next[i].url);
    next[i] = f ? { file: f, url: URL.createObjectURL(f) } : null;
    return next;
  });
  const [note, setNote] = useState("");
  const [strict, setStrict] = useState(true);
  const [crop, setCrop] = useState(true);              // edit a box around the mask at 2K
  const color = COLORS.find(c => c.id === colorId);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? COLORS.filter(c => `${c.name_pl} ${c.fabric_code} ${c.hex}`.toLowerCase().includes(q)) : COLORS;
    return list.slice(0, 60);
  }, [query]);

  // ---- cut-out / upscale options -------------------------------------------------------
  const [shadow, setShadow] = useState(true);
  const [upSize, setUpSize] = useState("4K");

  // ---- run --------------------------------------------------------------------
  const [busy, setBusy] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState(null);
  const [shown, setShown] = useState(null);
  const [view, setView] = useState("before");       // before | mask | after
  const [history, setHistory] = useState([]);
  const [spent, setSpent] = useState(0);
  const errRef = useRef(null);
  useEffect(() => { if (error && errRef.current) errRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [error]);

  const run = async (label, url, fill, onDone) => {
    setError(null);
    if (!apiKey.trim()) { setError({ message: "Wklej klucz Google (AIza…) na górze strony.", code: "MISSING_API_KEY" }); setShowKeyEdit(true); return; }
    if (!base) { setError({ message: "Wgraj zdjęcie (sekcja 01).", code: "MISSING_BASE_IMAGE" }); return; }
    if (busy) return;
    setBusy(label);
    setElapsed(0);
    const t0 = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 250);
    const fd = new FormData();
    fd.append("api_key", apiKey.trim());
    fd.append("model", modelId);
    fd.append("product", product);
    fd.append("image", base.file);
    fill(fd);
    const { data, error: err } = await postForm(url, fd);
    clearInterval(timer);
    setBusy("");
    if (err) { setError(err); return; }
    setSpent(s => s + Number(data.cost || 0));
    onDone(data);
  };

  const makeMask = () => run("Zaznaczam tapicerkę…", "/api/retusz/mask",
    fd => fd.append("target", maskTarget),
    data => { setMask({ url: data.mask_url, ref: data.mask_ref, coverage: data.coverage, warning: data.warning }); setView("mask"); });

  const addResult = (data, label) => {
    const entry = { ...data, label, before: base.url, at: Date.now() };
    setShown(entry);
    setView("after");
    setHistory(h => [entry, ...h].slice(0, 16));
  };

  const recolor = () => {
    if (!mask) { setError({ message: "Najpierw zaznacz tapicerkę (albo wgraj własną maskę).", code: "MISSING_MASK" }); return; }
    if ((fabricPhotos[0] || fabricPhotos[1]) && !materialId) { setError({ message: "Do własnego zdjęcia tkaniny wybierz też jej typ (krok 3) — opis i budowa idą z katalogu.", code: "MISSING_MATERIAL" }); return; }
    if (keepColor && !materialId) { setError({ message: "Przy „zachowaj obecny kolor” wybierz tkaninę (krok 3).", code: "MISSING_MATERIAL" }); return; }
    if (!keepColor && !color && !HEX_RE.test(customHex.trim())) { setError({ message: "Wybierz kolor z katalogu albo wpisz HEX.", code: "MISSING_COLOR" }); return; }
    const busyLabel = keepColor ? "Zmieniam tkaninę w masce…" : materialId ? "Zmieniam kolor i tkaninę…" : "Zmieniam kolor w masce…";
    run(busyLabel, "/api/retusz/recolor", fd => {
      if (keepColor) fd.append("keep_color", "1");
      else if (color) fd.append("color_id", color.id);
      else fd.append("custom_hex", customHex.trim());
      fd.append("material_id", materialId);
      fd.append("note", note);
      fd.append("strict", strict ? "1" : "0");
      fd.append("crop", crop ? "1" : "0");
      if (materialId && fabricPhotos[0]) fd.append("fabric_image", fabricPhotos[0].file);
      if (materialId && fabricPhotos[1]) fd.append("fabric_image_2", fabricPhotos[1].file);
      if (mask.file) fd.append("mask", mask.file); else fd.append("mask_ref", mask.ref || "");
    }, data => addResult(data, [
      data.keep_color ? "obecny kolor" : data.color,
      data.material,
      data.material && !data.fabric_photo ? "bez zdjęcia tkaniny" : "",
      data.fabric_source === "upload" ? `własne zdjęcia ×${data.fabric_photos}` : data.fabric_source === "catalog" ? `zdjęcia z katalogu ×${data.fabric_photos}` : "",
      data.crop ? "wycinek" : "",
    ].filter(Boolean).join(" · ")));
  };
  const cutout = () => run("Wycinam produkt…", "/api/retusz/cutout",
    fd => { fd.append("shadow", shadow ? "1" : "0"); fd.append("output_format", "png"); },
    data => addResult(data, "bez tła"));
  const upscale = () => run(`Powiększam do ${upSize}…`, "/api/retusz/upscale",
    fd => fd.append("size", upSize),
    data => addResult(data, `upscale ${data.size}`));

  const action = mode === "recolor" ? recolor : mode === "cutout" ? cutout : upscale;
  const verb = (MODES.find(m => m.id === mode) || MODES[0]).verb;
  const mm = String(Math.floor(elapsed / 60));
  const ss = String(elapsed % 60).padStart(2, "0");
  const frameRatio = shown && view === "after" && shown.width ? `${shown.width} / ${shown.height}` : base ? `${base.w} / ${base.h}` : "4 / 3";
  const vertical = base ? base.h > base.w : false;
  const stageImg = view === "after" && shown ? shown.image_url : view === "mask" && mask ? mask.url : base && base.url;
  const dlName = shown ? `retusz-${fileSlug(name, shown.label) || "zdjecie"}.${shown.format || "jpg"}` : "";
  const estimate = mode === "upscale" ? price(upSize) : price(base && Math.max(base.w, base.h) > 1200 ? "2K" : "1K");

  return (
    <div className="app-frame">
      <NanoTopbar active="retusz" apiKey={apiKey} setApiKey={setApiKey}
        showKeyEdit={showKeyEdit} setShowKeyEdit={setShowKeyEdit} />
      <div className="shell">
      {/* ================= LEFT — stage ================= */}
      <section className="stage-pane">
        <div className="stage-canvas" style={{ display: "grid", placeItems: "center", padding: "36px 24px 28px", background: "var(--bg-2)" }}>
          <div style={{ width: "100%", display: "grid", justifyItems: "center" }}>
            <div className="ed-frame" style={{ aspectRatio: frameRatio, width: vertical ? "min(72%, 420px)" : "min(92%, 720px)",
              background: view === "after" && shown && shown.transparent ? CHECKER : undefined }}>
              {busy ? (
                <div className="ed-placeholder">
                  <div className="ed-spinner"></div>
                  {busy} {mm}:{ss}<br />
                  <span style={{ opacity: .6 }}>{model ? model.label : modelId}</span>
                </div>
              ) : stageImg ? (
                <img src={stageImg} alt={view} style={{ objectFit: "contain" }} />
              ) : (
                <div className="ed-placeholder">
                  Tu pojawi się wynik edycji.<br />
                  <span style={{ opacity: .6 }}>Wgraj zdjęcie po prawej i wybierz rodzaj edycji.</span>
                </div>
              )}
            </div>

            {(base && !busy) && (
              <div className="ed-meta">
                <div className="seg">
                  <button className={view === "before" ? "on" : ""} onClick={() => setView("before")}>przed</button>
                  {mask && <button className={view === "mask" ? "on" : ""} onClick={() => setView("mask")}>maska</button>}
                  {shown && <button className={view === "after" ? "on" : ""} onClick={() => setView("after")}>po</button>}
                </div>
                {shown && view === "after" && <>
                  <a className="ed-dl" href={shown.image_url} download={dlName}>⭳ Pobierz {String(shown.format || "jpg").toUpperCase()}</a>
                  <span>{shown.label}</span><span>·</span>
                  <span>{shown.width}×{shown.height}</span><span>·</span>
                  <span>≈ ${Number(shown.cost || 0).toFixed(3)}</span><span>·</span>
                  <span>{Math.round((shown.elapsed_ms || 0) / 100) / 10}s</span>
                </>}
                {mask && view === "mask" && mask.coverage != null && <span>maska: {Math.round(mask.coverage * 100)}% kadru</span>}
              </div>
            )}

            {history.length > 1 && (
              <div className="ed-hist">
                {history.map(h => (
                  <img key={h.generation_id} src={h.image_url} alt={h.label} title={h.label}
                    className={shown && shown.generation_id === h.generation_id ? "on" : ""}
                    onClick={() => { setShown(h); setView("after"); }} />
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ================= RIGHT — form ================= */}
      <section className="form-pane">
        <PageIntro eyebrow={<>Lab · Retusz · Nano Banana 3 · <a href="/">← wróć do zdjęć</a></>}>
          Edycje gotowego zdjęcia na Nano Banana 3: zmiana koloru tylko w zaznaczonym obszarze
          (tło, nogi i cienie zostają bez zmian), packshot na przezroczystym tle i powiększenie do 8K.
        </PageIntro>

        {config && config.error && <div className="ed-err"><strong>CONFIG</strong> — nie udało się pobrać konfiguracji Retuszu.</div>}
        {config && !config.error && (config.models || []).length === 0 && (
          <div className="ed-err"><strong>CONFIG</strong> — żaden model nie ma włączonego Retuszu (models.json, surface „retusz”).</div>
        )}
        {error && (
          <div className="ed-err" ref={errRef}>
            <strong>{error.code || "Błąd"}</strong> — {error.message}
            {error.detail && <div style={{ marginTop: 6, fontFamily: "'Geist Mono', monospace", fontSize: 11, opacity: .8, wordBreak: "break-word" }}>Szczegóły od Google: {error.detail}</div>}
          </div>
        )}

        {/* 01 — photo */}
        <div className="section">
          <div className="sec-head">
            <div className="num">01</div>
            <div className="title serif">Zdjęcie</div>
            <div className="summary">{base ? `${base.w}×${base.h}` : "wymagane"}</div>
          </div>
          <div className="sec-body">
            <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }}
              onChange={e => { onPickBase(e.target.files && e.target.files[0]); e.target.value = ""; }} />
            <div className={"up-row " + (base ? "has" : "")}
              onClick={() => fileRef.current && fileRef.current.click()}
              onDragOver={e => e.preventDefault()}
              onDrop={e => { e.preventDefault(); onPickBase(e.dataTransfer.files && e.dataTransfer.files[0]); }}>
              <div className="up-thumb">
                {base ? <img src={base.url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : Ic.upload}
              </div>
              <div className="up-body">
                <div className="lead">{base ? base.file.name : "Upuść zdjęcie tutaj"}</div>
                <div className="help">{base ? "kliknij, żeby podmienić" : "lub kliknij · JPG / PNG / WEBP"}</div>
              </div>
            </div>
            <div className="field-lbl" style={{ marginTop: 14 }}>co jest na zdjęciu</div>
            <div className="seg">
              {PRODUCTS.map(p => <button key={p.id} className={product === p.id ? "on" : ""} onClick={() => setProduct(p.id)}>{p.label}</button>)}
            </div>
            <div className="field-lbl" style={{ marginTop: 14 }}>nazwa produktu</div>
            <input className="input" placeholder="np. Aria 3" value={name} maxLength={80} onChange={e => setName(e.target.value)} />
            <div className="hint">tylko do nazwy pobieranego pliku</div>
          </div>
        </div>

        {/* 02 — edit kind */}
        <div className="section">
          <div className="sec-head">
            <div className="num">02</div>
            <div className="title serif">Rodzaj edycji</div>
            <div className="summary">{(MODES.find(m => m.id === mode) || MODES[0]).label}</div>
          </div>
          <div className="sec-body">
            <div className="seg">
              {MODES.map(m => <button key={m.id} className={mode === m.id ? "on" : ""} onClick={() => setMode(m.id)}>{m.label}</button>)}
            </div>

            {mode === "recolor" && <>
              <div className="field-lbl" style={{ marginTop: 16 }}>1 · maska (białe = zmieniane)</div>
              <div className="seg">
                <button className={maskTarget === "upholstery" ? "on" : ""} onClick={() => setMaskTarget("upholstery")}>sama tapicerka</button>
                <button className={maskTarget === "product" ? "on" : ""} onClick={() => setMaskTarget("product")}>cały produkt</button>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                <button className="chip" onClick={makeMask} disabled={!!busy}>{mask && !mask.uploaded ? "Zaznacz ponownie" : "Zaznacz automatycznie"}{price("1K") ? ` · ~$${price(base && Math.max(base.w, base.h) > 1200 ? "2K" : "1K").toFixed(3)}` : ""}</button>
                <input ref={maskFileRef} type="file" accept="image/png" style={{ display: "none" }}
                  onChange={e => { onPickMask(e.target.files && e.target.files[0]); e.target.value = ""; }} />
                <button className="chip" onClick={() => maskFileRef.current && maskFileRef.current.click()}>Wgraj własną maskę PNG</button>
              </div>
              {mask && mask.warning && <div className="hint" style={{ color: "#a4471b" }}>{mask.warning}</div>}
              {mask && <div className="hint">sprawdź maskę w podglądzie („maska”) przed zmianą koloru</div>}

              <div className="field-lbl" style={{ marginTop: 16 }}>2 · kolor</div>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                <input type="checkbox" checked={keepColor} onChange={e => setKeepColor(e.target.checked)} />
                zachowaj obecny kolor (zmień tylko strukturę tkaniny)
              </label>
              {!keepColor && <>
              <input className="input" style={{ marginTop: 8 }} placeholder="szukaj: nazwa, kod tkaniny, HEX" value={query} onChange={e => setQuery(e.target.value)} />
              <div className="chip-row" style={{ marginTop: 8, maxHeight: 180, overflowY: "auto" }}>
                {filtered.map(c => (
                  <button key={c.id} className={"chip " + (colorId === c.id ? "on" : "")} title={`${c.name_pl} · ${c.hex}`}
                    onClick={() => { setColorId(colorId === c.id ? "" : c.id); setCustomHex(""); }}>
                    <span style={{ display: "inline-block", width: 12, height: 12, borderRadius: 3, background: c.hex, marginRight: 6, verticalAlign: "-2px", border: "1px solid rgba(0,0,0,.15)" }}></span>
                    {c.fabric_code || c.name_pl}
                  </button>
                ))}
              </div>
              <div className="field-lbl" style={{ marginTop: 10 }}>albo własny HEX</div>
              <input className="input mono" placeholder="#B8A48C" value={customHex} maxLength={7}
                onChange={e => { setCustomHex(e.target.value); if (e.target.value) setColorId(""); }} />
              </>}

              <div className="field-lbl" style={{ marginTop: 16 }}>3 · tkanina</div>
              <select className="select" value={materialId} onChange={e => setMaterialId(e.target.value)}>
                <option value="">zachowaj obecną tkaninę (zmień tylko kolor)</option>
                {MATERIALS.map(m => <option key={m.id} value={m.id}>{m.name_pl}{fabricPhoto(m.id) === false ? " · tylko opis" : ""}</option>)}
              </select>
              {materialId && <div className="hint">{fabricPhotos[0] || fabricPhotos[1]
                ? "idą Twoje zdjęcia tkaniny; opis i budowa z katalogu"
                : fabricPhoto(materialId) === false
                ? "ta tkanina nie ma zdjęcia w katalogu — struktura idzie z samego opisu"
                : "zdjęcia tkaniny z katalogu idą jako referencja struktury"}</div>}
              {materialId && <>
                <div className="field-lbl" style={{ marginTop: 12 }}>własne zdjęcia tkaniny (opcjonalnie, np. od producenta)</div>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  {["1 · płaski close-up", "2 · na zagięciu"].map((label, i) => (
                    <div key={i} style={{ display: "grid", gap: 4, justifyItems: "start" }}>
                      <input ref={fabricInputs[i]} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: "none" }}
                        data-fabric-slot={i + 1}
                        onChange={e => { setFabricPhoto(i, e.target.files && e.target.files[0]); e.target.value = ""; }} />
                      {fabricPhotos[i] ? (
                        <div style={{ position: "relative" }}>
                          <img src={fabricPhotos[i].url} alt={label} style={{ width: 84, height: 84, objectFit: "cover", borderRadius: 6, border: "1px solid var(--line)" }} />
                          <button className="chip" style={{ position: "absolute", top: 2, right: 2, padding: "0 6px" }} title="usuń" onClick={() => setFabricPhoto(i, null)}>×</button>
                        </div>
                      ) : (
                        <button className="chip" disabled={i === 1 && !fabricPhotos[0]} onClick={() => fabricInputs[i].current && fabricInputs[i].current.click()}>+ {label}</button>
                      )}
                      {fabricPhotos[i] && <span className="hint" style={{ margin: 0 }}>{label}</span>}
                    </div>
                  ))}
                </div>
                <div className="hint">1 — tkanina płasko, na wprost: z niej idzie budowa pętelek / splotu. 2 — ta sama tkanina na fałdzie: jak łapie światło na krawędziach.</div>
              </>}

              <div className="field-lbl" style={{ marginTop: 16 }}>dodatkowe polecenie (opcjonalnie, po angielsku)</div>
              <textarea className="input" value={note} maxLength={400} placeholder="np. keep the piping in a darker shade"
                onChange={e => setNote(e.target.value)} />
              <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, fontSize: 13 }}>
                <input type="checkbox" checked={strict} onChange={e => setStrict(e.target.checked)} />
                ściśle: poza maską zostają oryginalne piksele
              </label>
              <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, fontSize: 13 }}>
                <input type="checkbox" checked={crop} onChange={e => setCrop(e.target.checked)} />
                edytuj na wycinku wokół maski (więcej pikseli na tkaninę, wynik w pełnej rozdzielczości)
              </label>
            </>}

            {mode === "cutout" && <>
              <p className="sec-help" style={{ marginTop: 12 }}>Produkt wycięty na przezroczyste tło (PNG z kanałem alfa) — do sklepu i marketplace’ów.</p>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                <input type="checkbox" checked={shadow} onChange={e => setShadow(e.target.checked)} />
                zostaw miękki cień pod produktem
              </label>
            </>}

            {mode === "upscale" && <>
              <p className="sec-help" style={{ marginTop: 12 }}>Powiększenie gotowego zdjęcia bez zmiany treści. Do 8K potrzebne jest wejście co najmniej ~2K.</p>
              <div className="seg">
                {((config && config.upscale_sizes) || ["2K", "4K", "8K"]).map(sz => (
                  <button key={sz} className={upSize === sz ? "on" : ""} onClick={() => setUpSize(sz)}
                    disabled={sz === "8K" && base && Math.max(base.w, base.h) < 1800}>
                    {sz}{price(sz) ? ` · $${price(sz).toFixed(3)}` : ""}
                  </button>
                ))}
              </div>
            </>}
          </div>
        </div>

        {/* 03 — model */}
        <div className="section">
          <div className="sec-head">
            <div className="num">03</div>
            <div className="title serif">Model</div>
            <div className="summary">{model ? model.label : "—"}</div>
          </div>
          <div className="sec-body">
            <div className="seg">
              {((config && config.models) || []).map(m => (
                <button key={m.id} className={modelId === m.id ? "on" : ""} onClick={() => setModelId(m.id)}>{m.label}</button>
              ))}
            </div>
            <div className="hint">klucz Google z górnego paska — ten sam co w studiu; Nano Banana 3 działa tylko w płatnym tierze</div>
          </div>
        </div>

        {/* foot */}
        <div className="form-foot">
          <div className="foot-summary">
            <div className="foot-lead">{busy ? `${busy} ${mm}:${ss}` : "Gotowe"}</div>
            <div className="foot-meta">
              <span className="mono">{model ? model.label : modelId}</span><span className="dot">·</span>
              <span className="mono">{estimate ? `~$${estimate.toFixed(3)} za edycję` : "cena —"}</span><span className="dot">·</span>
              <span className="mono">w tej sesji ${spent.toFixed(3)}</span>
            </div>
          </div>
          <div className="foot-actions">
            <button className="foot-gen" onClick={action} disabled={!!busy}
              style={busy ? { opacity: .6, cursor: "wait" } : {}}>
              <span className="ico">{Ic.sparkle}</span>
              <span>{busy ? "Pracuję…" : verb}</span>
            </button>
          </div>
        </div>
      </section>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
