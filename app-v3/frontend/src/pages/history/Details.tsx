import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { type RenderDetails, type RenderPicture, useRender } from "@/api/history";
import { useAppConfig } from "@/api/hooks";
import { downloadUrl, thumb } from "@/lib/batch";
import { describeFields } from "@/lib/fields";
import { dateTime, fileSlug, money, plural, stem } from "@/lib/format";
import { batchAddress, kindLabel } from "@/lib/kinds";
import { ErrorBox, Spinner } from "@/ui/bits";
import { Dialog } from "@/ui/Dialog";
import { FileGone, Film, OutputImage } from "@/ui/OutputImage";
import { PromptRecord } from "@/ui/PromptRecord";

export function Details({ id, onClose }: { id: string; onClose: () => void }) {
  const render = useRender(id);
  const [index, setIndex] = useState(0);
  return (
    <Dialog title={render.data?.name || "Szczegóły"} onClose={onClose} wide>
      {render.isPending && <Spinner />}
      <ErrorBox error={render.error} />
      {render.data && (
        <div className="history-details">
          <div>
            <Pictures render={render.data} index={index} onIndex={setIndex} />
            <Actions render={render.data} index={index} />
          </div>
          <Facts render={render.data} index={index} />
        </div>
      )}
    </Dialog>
  );
}

function Pictures(props: { render: RenderDetails; index: number; onIndex: (i: number) => void }) {
  const { pictures, status } = props.render;
  const shown = pictures[props.index];
  return (
    <>
      <div className="history-picture">
        {status === "failed" ? <ErrorBox error={props.render} /> : <Picture picture={shown} />}
      </div>
      {pictures.length > 1 && (
        <div className="history-pictures">
          {pictures.map((p, i) => (
            <button
              key={p.url}
              type="button"
              className={i === props.index ? "on" : ""}
              aria-pressed={i === props.index}
              aria-label={`Zdjęcie ${i + 1}${p.color ? `: ${p.color}` : ""}`}
              onClick={() => props.onIndex(i)}
            >
              <OutputImage src={thumb(p.url, 240)} alt="" missing={p.missing} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function Picture({ picture }: { picture: RenderPicture | undefined }) {
  if (!picture || picture.missing) return <FileGone />;
  if (picture.type === "video") return <Film src={picture.url} />;
  return (
    <a href={picture.url} target="_blank" rel="noreferrer" title="Otwórz w pełnym rozmiarze">
      <OutputImage src={picture.url} alt="wynik" />
    </a>
  );
}

function Actions({ render, index }: { render: RenderDetails; index: number }) {
  const picture = render.pictures[index];
  const batch = batchAddress(render.kind, render.batch_id);
  const extension = picture?.url.split(".").pop();
  const name = `${fileSlug(kindLabel(render.kind), stem(render.name), picture?.color)}.${extension}`;
  return (
    <div className="history-actions">
      {picture && !picture.missing && (
        <a className="primary-btn" href={downloadUrl(picture.url, name)}>
          Pobierz
        </a>
      )}
      {batch && (
        <Link className="ghost-btn" to={batch}>
          Otwórz partię
        </Link>
      )}
      {picture && picture.type !== "mask" && (
        <Link className="ghost-btn" to={`/experiments?a=${render.id}`}>
          Porównaj z innym
        </Link>
      )}
    </div>
  );
}

const VERDICTS = { accepted: "zaakceptowane", rejected: "odrzucone", "": "bez oceny" };

function Facts({ render, index }: { render: RenderDetails; index: number }) {
  const catalog = useAppConfig().data?.catalog;
  const rows: [string, ReactNode][] = [
    ["Strona", kindLabel(render.kind)],
    ["Rodzaj pracy", render.label],
    ["Partia", render.batch_title !== render.name && render.batch_title],
    ["Kto", render.user_name || (render.imported ? "ze starej wersji" : "bez konta")],
    ["Gotowe", dateTime(render.finished_at)],
    ["Czas pracy", render.elapsed_s !== null && `${render.elapsed_s} s`],
    ["Model", render.model_label],
    ["Koszt", money(render.cost)],
    ["Rozdzielczość", String(render.result.resolution ?? "")],
    ["Próby", render.attempts > 1 && plural(render.attempts, "próba", "próby", "prób")],
    ["Ocena", render.status === "done" && VERDICTS[render.verdict]],
    ["Uwaga", render.superseded && "później zrobiono nowszą wersję"],
    ["Ostrzeżenie", String(render.result.warning ?? "")],
    ["Katalog", render.catalogue && catalogueText(render.catalogue)],
  ];
  return (
    <div className="history-facts">
      <dl className="facts">
        {rows
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <Row key={label} label={label} value={value} />
          ))}
      </dl>
      <h3>Ustawienia</h3>
      <dl className="facts">
        {describeFields(render.fields, catalog, ["model", "res", "resolution"]).map((s) => (
          <Row key={s.key} label={s.label} value={s.value} />
        ))}
      </dl>
      <UsedPhotos render={render} />
      {render.status === "done" && <PromptRecord picture={render.pictures[index]} />}
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

function UsedPhotos({ render }: { render: RenderDetails }) {
  if (render.files.length === 0) return null;
  return (
    <>
      <h3>Wysłane zdjęcia</h3>
      <div className="history-pictures">
        {render.files.map((file, i) => (
          <a
            key={i}
            href={file.missing ? undefined : file.url}
            target="_blank"
            rel="noreferrer"
            title={file.name}
          >
            <OutputImage src={thumb(file.url, 240)} alt={file.name} missing={file.missing} />
          </a>
        ))}
      </div>
    </>
  );
}

function catalogueText(version: NonNullable<RenderDetails["catalogue"]>): string {
  if (version.status === "draft") return "szkic (jeszcze nieopublikowany)";
  if (version.status === "test") return "wersja próbna";
  const date = version.published_at ? ` z ${dateTime(version.published_at)}` : "";
  return `wersja ${version.id}${date}${version.note ? ` — ${version.note}` : ""}`;
}
