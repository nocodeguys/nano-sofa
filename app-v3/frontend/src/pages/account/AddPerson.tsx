import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api, call } from "@/api/client";
import { Choice, ErrorBox } from "@/ui/bits";
import { Dialog } from "@/ui/Dialog";
import type { Fresh } from "./NewPassword";

type Role = "user" | "admin";

export function AddPerson(props: { onClose: () => void; onAdded: (added: Fresh) => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("user");
  const add = useMutation({
    mutationFn: () => call(api.POST("/api/users", { body: { email, name, role } })),
    onSuccess: props.onAdded,
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    add.mutate();
  }
  return (
    <Dialog title="Dodaj osobę" onClose={props.onClose}>
      <form className="account-form" onSubmit={submit}>
        <label className="admin-field">
          <span>E-mail (służy do logowania)</span>
          <input
            type="email"
            required
            maxLength={200}
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="admin-field">
          <span>Imię i nazwisko</span>
          <input value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </label>
        <Choice<Role>
          label="Rola"
          value={role}
          onChange={setRole}
          options={[
            { value: "user", label: "Osoba w zespole" },
            { value: "admin", label: "Administrator" },
          ]}
        />
        <ErrorBox error={add.error} compact />
        <div className="dialog-actions">
          <button type="submit" className="admin-button primary" disabled={add.isPending || !email.trim()}>
            {add.isPending ? "Dodaję…" : "Dodaj i pokaż hasło"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
