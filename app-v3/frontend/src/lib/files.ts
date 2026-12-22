/* Reading dropped folders. */
import { plural } from "./format";

const IMAGE = /\.(jpe?g|png|webp)$/i;

function entryFiles(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    return new Promise((resolve) =>
      (entry as FileSystemFileEntry).file(
        (f) => resolve([f]),
        () => resolve([]),
      ),
    );
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const all: FileSystemEntry[] = [];
  return new Promise((resolve) => {
    // readEntries gives at most 100 at a time, so it is called until it is empty
    const more = () =>
      reader.readEntries(
        (part) => {
          if (part.length === 0)
            return resolve(Promise.all(all.map(entryFiles)).then((lists) => lists.flat()));
          all.push(...part);
          more();
        },
        () => resolve([]),
      );
    more();
  });
}

/** Only photos, no hidden files, in the order a person expects (2 before 10). */
export function photosOnly(files: File[]): File[] {
  return files
    .filter((f) => IMAGE.test(f.name) && !f.name.startsWith("."))
    .sort((a, b) => a.name.localeCompare(b.name, "pl", { numeric: true }));
}

/** What to tell about the files that `photosOnly` leaves out; "" = nothing. HEIC from a phone is one of them. */
export function skippedNote(files: File[]): string {
  const visible = files.filter((f) => !f.name.startsWith("."));
  const photos = photosOnly(files).length;
  if (!photos) return "Nie ma tu zdjęć JPG, PNG ani WEBP.";
  const skipped = visible.length - photos;
  return skipped
    ? `Pominięto ${plural(skipped, "plik", "pliki", "plików")} — działają tylko JPG, PNG i WEBP.`
    : "";
}

/** Everything that was dropped, also from inside folders. */
export async function droppedFiles(data: DataTransfer): Promise<File[]> {
  const entries = [...data.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  return entries.length ? (await Promise.all(entries.map(entryFiles))).flat() : [...data.files];
}
