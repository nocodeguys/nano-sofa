/* Choosing and sending one photo. The page keeps only the upload the server returned. */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { uploadPhoto } from "@/api/hooks";
import type { Upload } from "@/api/types";
import { thumb } from "@/lib/batch";
import { useHoldOrders } from "@/lib/uploading";
import { Ic } from "./bits";

export const PHOTO_TYPES = "image/jpeg,image/png,image/webp";

export function isPhoto(file: File): boolean {
  return PHOTO_TYPES.split(",").includes(file.type);
}

export function PhotoPicker(props: {
  photo: Upload | null;
  onPhoto: (photo: Upload | null) => void;
  title: string;
  hint?: ReactNode;
  disabled?: boolean;
  testId?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [share, setShare] = useState<number | null>(null);
  useHoldOrders(share !== null);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  useEffect(() => () => abort.current?.abort(), []);

  async function take(file: File | undefined) {
    if (!file || props.disabled) return;
    if (!isPhoto(file)) return setError("Obsługiwane formaty zdjęć: JPG, PNG i WEBP.");
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setError("");
    setShare(0);
    try {
      props.onPhoto(await uploadPhoto(file, setShare, controller.signal));
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (abort.current === controller) setShare(null);
    }
  }

  return (
    <div className="photo-picker" data-testid={props.testId}>
      <button
        type="button"
        className={`drop${over ? " over" : ""}`}
        disabled={props.disabled}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer.files[0]);
        }}
      >
        <span className="thumb">
          {props.photo ? <img src={thumb(props.photo.url, 240)} alt="" /> : Ic.upload}
        </span>
        <span className="copy">
          <span className="t">
            {share !== null ? `Wysyłam… ${Math.round(share * 100)}%` : (props.photo?.name ?? props.title)}
          </span>
          <span className="s">
            {props.photo
              ? `${props.photo.width} × ${props.photo.height} px · kliknij, żeby zmienić`
              : (props.hint ?? "upuść albo kliknij · JPG / PNG / WEBP")}
          </span>
        </span>
      </button>
      {props.photo && (
        <button
          type="button"
          className="photo-picker-x"
          aria-label="Usuń zdjęcie"
          onClick={() => props.onPhoto(null)}
        >
          {Ic.close}
        </button>
      )}
      {error && (
        <p className="photo-picker-error" role="alert">
          {error}
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept={PHOTO_TYPES}
        hidden
        onChange={(e) => {
          take(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
