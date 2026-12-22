import { useState } from "react";
import type { User } from "@/api/types";
import { Dialog } from "@/ui/Dialog";

export type Fresh = { user: User; password: string };

/** The only moment the password can be seen: the server keeps no readable copy. */
export function NewPassword({ fresh, onClose }: { fresh: Fresh; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `${location.origin}\nE-mail: ${fresh.user.email}\nHasło: ${fresh.password}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false); // no permission: the password stays on the screen to copy by hand
    }
  }
  return (
    <Dialog title="Hasło startowe" onClose={onClose}>
      <p>
        Przekaż je osobiście: <strong>{fresh.user.email}</strong>. Aplikacja nie wysyła e-maili, a tego hasła
        nie da się pokazać drugi raz.
      </p>
      <output className="account-secret" aria-label="Hasło startowe">
        {fresh.password}
      </output>
      <p>Poproś o zmianę hasła po pierwszym zalogowaniu: menu z imieniem → Konto i zespół.</p>
      <div className="dialog-actions">
        <button type="button" className="ghost-btn" onClick={copy}>
          {copied ? "Skopiowano" : "Kopiuj adres i hasło"}
        </button>
        <button type="button" className="admin-button primary" onClick={onClose}>
          Hasło przekazane
        </button>
      </div>
    </Dialog>
  );
}
