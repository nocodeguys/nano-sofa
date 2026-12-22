import { useEffect, useState } from "react";

/** Seconds since that moment, counted every second; null stops the clock. */
export function useElapsed(since: string | null | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  // the clock of this computer may be a little behind the server
  return since ? Math.max(0, Math.round((now - Date.parse(since)) / 1000)) : 0;
}

/** 75 → "1:15" */
export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
