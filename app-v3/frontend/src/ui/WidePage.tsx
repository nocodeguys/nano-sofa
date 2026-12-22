import type { ReactNode } from "react";
import "./wide-page.css";

/** A page without the two panes of `Workspace`. `className` = the page's own class for its styles. */
export function WidePage({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`wide-page ${className}`}>
      <main>{children}</main>
    </div>
  );
}
