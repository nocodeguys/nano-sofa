import { useLayoutEffect, useRef, useState } from "react";
import type { TileActions } from "./Tile";

/** The same functions object for ever, always calling the newest version: 200 tiles are not redrawn for nothing. */
export function useStable(actions: TileActions): TileActions {
  const newest = useRef(actions);
  useLayoutEffect(() => {
    newest.current = actions;
  });
  const [stable] = useState<TileActions>(() => ({
    open: (item) => newest.current.open(item),
    judge: (item, verdict) => newest.current.judge(item, verdict),
    redo: (item) => newest.current.redo(item),
    remove: (item) => newest.current.remove(item),
  }));
  return stable;
}
