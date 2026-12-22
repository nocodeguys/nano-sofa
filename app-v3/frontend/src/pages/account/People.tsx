import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, call } from "@/api/client";
import type { User } from "@/api/types";
import { dateTime } from "@/lib/format";
import { ErrorBox, Spinner } from "@/ui/bits";
import { Confirm } from "@/ui/Dialog";
import { useToast } from "@/ui/Toast";
import { AddPerson } from "./AddPerson";
import { type Fresh, NewPassword } from "./NewPassword";

type Patch = { role?: "admin" | "user"; active?: boolean };
type Question = { user: User; kind: "password" | "off" };

export function People({ me }: { me: User }) {
  const client = useQueryClient();
  const toast = useToast();
  const people = useQuery({ queryKey: ["users"], queryFn: () => call(api.GET("/api/users")) });
  const [adding, setAdding] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const reload = () => client.invalidateQueries({ queryKey: ["users"] });
  const failed = (error: Error) => toast(error.message, "error");

  const change = useMutation({
    mutationFn: ({ user, patch }: { user: User; patch: Patch }) =>
      call(api.PATCH("/api/users/{user_id}", { params: { path: { user_id: user.id } }, body: patch })),
    onSuccess: (user) => {
      if (user.id === me.id) client.setQueryData(["me"], user);
      toast("Zapisano.");
    },
    onError: failed,
    onSettled: reload,
  });
  const reset = useMutation({
    mutationFn: (user: User) =>
      call(api.POST("/api/users/{user_id}/password", { params: { path: { user_id: user.id } } })),
    onSuccess: setFresh,
    onError: failed,
  });
  const busy = change.isPending || reset.isPending;

  return (
    <section className="account-part" aria-label="Osoby">
      <div className="section-intro">
        <div>
          <h2>Osoby</h2>
          <p>Zdjęcia robią wszyscy. Administrator dodaje też osoby, zmienia katalog i widzi stan serwera.</p>
        </div>
        <button type="button" className="admin-button primary" onClick={() => setAdding(true)}>
          Dodaj osobę
        </button>
      </div>
      {people.isPending && <Spinner />}
      <ErrorBox error={people.error} onRetry={() => people.refetch()} />
      <ul className="people">
        {people.data?.map((user) => (
          <Person
            key={user.id}
            user={user}
            own={user.id === me.id}
            busy={busy}
            onRole={(role) => change.mutate({ user, patch: { role } })}
            onOn={() => change.mutate({ user, patch: { active: true } })}
            onAsk={(kind) => setQuestion({ user, kind })}
          />
        ))}
      </ul>
      {adding && (
        <AddPerson
          onClose={() => setAdding(false)}
          onAdded={(added) => {
            setAdding(false);
            setFresh(added);
            reload();
          }}
        />
      )}
      {question && (
        <Confirm
          title={question.kind === "off" ? "Wyłączyć konto?" : "Nadać nowe hasło?"}
          text={
            question.kind === "off"
              ? `Konto ${question.user.email} zostanie od razu wylogowane i nie da się na nie zalogować, dopóki go nie włączysz. Zdjęcia zostają.`
              : `Obecne hasło konta ${question.user.email} przestanie działać na wszystkich urządzeniach.`
          }
          yes={question.kind === "off" ? "Wyłącz konto" : "Nadaj nowe hasło"}
          onNo={() => setQuestion(null)}
          onYes={() => {
            if (question.kind === "off") change.mutate({ user: question.user, patch: { active: false } });
            else reset.mutate(question.user);
            setQuestion(null);
          }}
        />
      )}
      {fresh && <NewPassword fresh={fresh} onClose={() => setFresh(null)} />}
    </section>
  );
}

const shown = (user: User) => user.name || user.email;

function Person(props: {
  user: User;
  own: boolean;
  busy: boolean;
  onRole: (role: "admin" | "user") => void;
  onOn: () => void;
  onAsk: (kind: Question["kind"]) => void;
}) {
  const { user, own, busy } = props;
  return (
    <li className={`collection-card person${user.active ? "" : " off"}`}>
      <div className="person-name">
        <strong>
          {shown(user)} {own && <span className="faint">(Ty)</span>}
        </strong>
        <small>
          {user.name ? `${user.email} · ` : ""}
          {user.last_login_at ? `ostatnio: ${dateTime(user.last_login_at)}` : "jeszcze bez logowania"}
        </small>
      </div>
      {user.active ? (
        <label className="admin-field person-role">
          <span className="sr-only">Rola: {shown(user)}</span>
          <select
            value={user.role}
            disabled={busy}
            onChange={(e) => props.onRole(e.target.value as "admin" | "user")}
          >
            <option value="user">Osoba w zespole</option>
            <option value="admin">Administrator</option>
          </select>
        </label>
      ) : (
        <span className="repo-pill off">konto wyłączone</span>
      )}
      <div className="repo-actions">
        {!own && user.active && (
          <>
            <button
              type="button"
              className="admin-button secondary"
              disabled={busy}
              onClick={() => props.onAsk("password")}
            >
              Nowe hasło
            </button>
            <button
              type="button"
              className="admin-button secondary"
              disabled={busy}
              onClick={() => props.onAsk("off")}
            >
              Wyłącz
            </button>
          </>
        )}
        {!user.active && (
          <button type="button" className="admin-button secondary" disabled={busy} onClick={props.onOn}>
            Włącz
          </button>
        )}
      </div>
    </li>
  );
}
