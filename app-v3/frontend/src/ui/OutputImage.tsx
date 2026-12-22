import { useState } from "react";
import "./render.css";

/** A render or an upload; when its file was cleaned up, it says so instead of showing a broken picture. */
export function OutputImage(props: { src: string; alt: string; missing?: boolean; lazy?: boolean }) {
  const [broken, setBroken] = useState("");
  if (props.missing || broken === props.src) return <FileGone />;
  return (
    <img
      src={props.src}
      alt={props.alt}
      loading={props.lazy ? "lazy" : undefined}
      onError={() => setBroken(props.src)}
    />
  );
}

export function Film(props: { src: string; autoPlay?: boolean }) {
  const [broken, setBroken] = useState("");
  if (broken === props.src) return <FileGone />;
  return (
    // biome-ignore lint/a11y/useMediaCaption: the model gives no text of what is heard in its film
    <video
      key={props.src}
      src={props.src}
      autoPlay={props.autoPlay}
      controls
      loop
      playsInline
      onError={() => setBroken(props.src)}
    />
  );
}

export function FileGone() {
  return <div className="file-gone">plik usunięty</div>;
}
