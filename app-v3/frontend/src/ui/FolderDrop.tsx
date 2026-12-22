/* Choosing many photos: drop a folder, pick a folder, or pick files. */
import { type ChangeEvent, type ReactNode, useRef, useState } from "react";
import { droppedPhotos, photosOnly } from "@/lib/files";
import { Ic } from "./bits";
import { PHOTO_TYPES } from "./PhotoPicker";

export function FolderDrop(props: {
  title: string;
  hint?: ReactNode;
  onFiles: (files: File[]) => void;
  disabled?: boolean;
}) {
  const folder = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [note, setNote] = useState("");

  function take(found: File[]) {
    setNote(found.length ? "" : "Nie ma tu zdjęć JPG, PNG ani WEBP.");
    if (found.length) props.onFiles(found);
  }
  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    take(photosOnly([...(e.target.files ?? [])]));
    e.target.value = "";
  };

  return (
    <div className="photo-picker">
      <button
        type="button"
        className={`drop${over ? " over" : ""}`}
        disabled={props.disabled}
        onClick={() => folder.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setOver(false);
          if (!props.disabled) take(await droppedPhotos(e.dataTransfer));
        }}
      >
        <span className="thumb">{Ic.upload}</span>
        <span className="copy">
          <span className="t">{props.title}</span>
          <span className="s">{props.hint ?? "lub kliknij i wybierz folder · JPG / PNG / WEBP"}</span>
        </span>
      </button>
      <button
        type="button"
        className="meli-own"
        style={{ marginTop: 10 }}
        disabled={props.disabled}
        onClick={() => files.current?.click()}
      >
        wybierz pojedyncze pliki
      </button>
      {note && (
        <p className="photo-picker-error" role="alert">
          {note}
        </p>
      )}
      <input
        ref={(el) => {
          folder.current = el;
          el?.setAttribute("webkitdirectory", "");
        }}
        type="file"
        multiple
        hidden
        onChange={picked}
        aria-label="Folder ze zdjęciami"
      />
      <input
        ref={files}
        type="file"
        multiple
        hidden
        accept={PHOTO_TYPES}
        onChange={picked}
        aria-label="Zdjęcia"
      />
    </div>
  );
}
