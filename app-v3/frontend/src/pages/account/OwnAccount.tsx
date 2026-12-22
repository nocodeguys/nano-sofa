import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api, call } from "@/api/client";
import type { User } from "@/api/types";
import { ErrorBox } from "@/ui/bits";
import { useToast } from "@/ui/Toast";

const MIN_PASSWORD = 10;

export function OwnAccount({ me }: { me: User }) {
  return (
    <section className="account-part" aria-label="Moje konto">
      <div className="section-intro">
        <div>
          <h2>Moje konto</h2>
          <p>Imię widać przy partiach zdjęć, które zlecasz.</p>
        </div>
      </div>
      <div className="account-cards">
        <NameForm me={me} />
        <PasswordForm me={me} />
      </div>
    </section>
  );
}

function NameForm({ me }: { me: User }) {
  const client = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(me.name);
  const save = useMutation({
    mutationFn: () => call(api.PATCH("/api/account", { body: { name } })),
    onSuccess: (user) => {
      client.setQueryData(["me"], user);
      client.invalidateQueries({ queryKey: ["users"] });
      setName(user.name);
      toast("Imię zapisane.");
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }
  return (
    <form className="collection-card" onSubmit={submit}>
      <label className="admin-field">
        <span>Imię i nazwisko</span>
        <input value={name} maxLength={120} autoComplete="name" onChange={(e) => setName(e.target.value)} />
      </label>
      <ErrorBox error={save.error} compact />
      <button
        type="submit"
        className="admin-button secondary"
        disabled={save.isPending || name.trim() === me.name}
      >
        {save.isPending ? "Zapisuję…" : "Zapisz imię"}
      </button>
    </form>
  );
}

function PasswordForm({ me }: { me: User }) {
  const client = useQueryClient();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const change = useMutation({
    mutationFn: () => call(api.POST("/api/auth/password", { body: { current, new: next } })),
    onSuccess: (user) => {
      client.setQueryData(["me"], user);
      for (const clear of [setCurrent, setNext, setAgain]) clear("");
      toast("Hasło zmienione. Inne urządzenia zostały wylogowane.");
    },
  });
  const different = again !== "" && next !== again;
  function submit(event: FormEvent) {
    event.preventDefault();
    change.mutate();
  }
  return (
    <form className="collection-card" onSubmit={submit}>
      {/* so that a password manager saves the password under the right name */}
      <input type="hidden" name="username" autoComplete="username" value={me.email} />
      <label className="admin-field">
        <span>Obecne hasło</span>
        <input
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      </label>
      <label className="admin-field">
        <span>Nowe hasło (co najmniej {MIN_PASSWORD} znaków)</span>
        <input
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
      </label>
      <label className="admin-field">
        <span>Powtórz nowe hasło</span>
        <input
          type="password"
          autoComplete="new-password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
        />
      </label>
      {different && (
        <p className="account-warning" role="alert">
          Hasła są różne.
        </p>
      )}
      <ErrorBox error={change.error} compact />
      <button
        type="submit"
        className="admin-button secondary"
        disabled={change.isPending || !current || next.length < MIN_PASSWORD || next !== again}
      >
        {change.isPending ? "Zmieniam…" : "Zmień hasło"}
      </button>
    </form>
  );
}
