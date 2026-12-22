import type { Item } from "@/api/types";
import { Confirm } from "@/ui/Dialog";

export type Asked = { kind: "again" } | { kind: "cancel" } | { kind: "remove"; item: Item };

/** "Are you sure?" for what costs money or cannot be undone. */
export function Question(props: { asked: Asked; again: string; onYes: () => void; onNo: () => void }) {
  const texts = {
    again: {
      title: "Zmienić kolor jeszcze raz?",
      text: props.again,
      yes: "Zrób od nowa",
    },
    cancel: {
      title: "Anulować partię?",
      text: "Zdjęcia, które czekają, nie zostaną zrobione. Gotowe zostają. Tej partii nie da się już wznowić.",
      yes: "Anuluj partię",
    },
    remove: {
      title: "Usunąć zdjęcie z partii?",
      text: "Zniknie razem z gotowym wynikiem. Tego nie da się cofnąć.",
      yes: "Usuń zdjęcie",
    },
  };
  return <Confirm {...texts[props.asked.kind]} onYes={props.onYes} onNo={props.onNo} />;
}
