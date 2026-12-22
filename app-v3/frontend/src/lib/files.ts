/* Reading dropped folders. */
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

export async function droppedPhotos(data: DataTransfer): Promise<File[]> {
  const entries = [...data.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  const files = entries.length ? (await Promise.all(entries.map(entryFiles))).flat() : [...data.files];
  return photosOnly(files);
}
