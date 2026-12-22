/* A small button that sends photos: a mask, a fabric close-up, a wood sample. */
import { useRef, useState } from "react";
import { uploadPhoto } from "@/api/hooks";
import type { Upload } from "@/api/types";
import { useHoldOrders } from "@/lib/uploading";
import { isPhoto, PHOTO_TYPES } from "./PhotoPicker";
import { useToast } from "./Toast";

export function UploadButton(props: {
  label: string;
  /** what the button shows when the label is too long for it */
  children?: string;
  onUpload: (photo: Upload) => void;
  /** more than one = several files may be picked at once */
  limit?: number;
  accept?: string;
  disabled?: boolean;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [share, setShare] = useState<number | null>(null);
  useHoldOrders(share !== null);
  const toast = useToast();
  const limit = props.limit ?? 1;

  async function take(files: File[]) {
    try {
      for (const file of files.slice(0, limit)) {
        if (!isPhoto(file)) throw new Error("Obsługiwane formaty zdjęć: JPG, PNG i WEBP.");
        setShare(0);
        props.onUpload(await uploadPhoto(file, setShare));
      }
    } catch (error) {
      toast((error as Error).message, "error");
    } finally {
      setShare(null);
    }
  }

  return (
    <>
      <button
        type="button"
        className={props.className ?? "chip"}
        aria-label={props.label}
        disabled={props.disabled || share !== null}
        onClick={() => input.current?.click()}
      >
        {share === null ? (props.children ?? props.label) : `Wysyłam… ${Math.round(share * 100)}%`}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        multiple={limit > 1}
        accept={props.accept ?? PHOTO_TYPES}
        onChange={(e) => {
          take([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </>
  );
}
