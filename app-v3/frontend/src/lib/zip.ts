import { ApiError } from "@/api/client";

export interface ZipFile {
  /** the bare name of a render: "123_ab.jpg" */
  output: string;
  /** the name inside the ZIP */
  name: string;
}

/** Save a ZIP of these renders. The server packs them while sending. */
export async function downloadZip(files: ZipFile[], name: string): Promise<void> {
  const answer = await fetch("/api/outputs-zip", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files, name }),
  });
  if (!answer.ok) {
    const body = await answer.json().catch(() => null);
    throw new ApiError(body?.error ?? "Nie udało się spakować zdjęć.", body?.error_code ?? "", answer.status);
  }
  const url = URL.createObjectURL(await answer.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.zip`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
