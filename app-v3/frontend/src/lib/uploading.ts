/* While a chosen photo is on its way to the server, no order may leave: it would be made,
   and paid for, with the photo that was there before. */
import { useEffect, useSyncExternalStore } from "react";

let onTheWay = 0;
const listeners = new Set<() => void>();

function change(by: number) {
  onTheWay += by;
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  return () => void listeners.delete(tell);
}

/** For whatever sends a photo of the form. It lets go only when the page has shown the new photo. */
export function useHoldOrders(sending: boolean) {
  useEffect(() => {
    if (!sending) return;
    change(1);
    return () => change(-1);
  }, [sending]);
}

/** For every button that orders. */
export const useUploading = () => useSyncExternalStore(subscribe, () => onTheWay > 0);
