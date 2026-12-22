/* Which page a batch came from (Batch.kind): its Polish name and the address that opens it. */

interface Kind {
  label: string;
  address?: (batchId: string) => string;
}

const studio = (label: string): Kind => ({ label, address: (id) => `/?batch=${id}` });
const lab = (label: string): Kind => ({ label: `Lab · ${label}`, address: (id) => `/lab?batch=${id}` });
const page = (path: string, label: string): Kind => ({ label, address: (id) => `${path}/${id}` });

const KINDS: Record<string, Kind> = {
  studio: studio("Zdjęcia"),
  "studio-frames": studio("Zestaw kadrów"),
  "studio-colours": studio("Warianty"),
  "studio-series": studio("Seria"),
  lab: lab("Zdjęcia"),
  "lab-frames": lab("Zestaw kadrów"),
  "lab-colours": lab("Warianty"),
  "lab-series": lab("Seria"),
  video: page("/video", "Wideo"),
  editorial: page("/editorial", "Editorial"),
  retusz: page("/retusz", "Retusz"),
  meli: page("/meli", "Meli"),
  "meli-batch": page("/meli-batch", "Meli Batch"),
  "meli-scene": page("/meli-scene", "Meli Tła"),
  "catalogue-test": { label: "Test katalogu" },
  import: { label: "Stare zdjęcia" },
};

export function kindLabel(kind: string): string {
  return KINDS[kind]?.label ?? kind;
}

/** Where this batch can be opened; null when no page shows it. */
export function batchAddress(kind: string, batchId: string): string | null {
  return KINDS[kind]?.address?.(batchId) ?? null;
}
