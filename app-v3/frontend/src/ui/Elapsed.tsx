import { clock, useElapsed } from "@/lib/useElapsed";

/** "1:07" since that moment, counting on. */
export function Elapsed({ since }: { since: string }) {
  return <span>{clock(useElapsed(since))}</span>;
}
