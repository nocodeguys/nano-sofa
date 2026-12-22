import { useEffect, useRef } from "react";
import { ErrorBox } from "./bits";

/** Why the order was not sent. The button sits at the bottom of a long form, so the reason is scrolled into view. */
export function FormProblem({ error }: { error: Error | null }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [error]);
  return (
    <div ref={box}>
      <ErrorBox error={error} />
    </div>
  );
}
