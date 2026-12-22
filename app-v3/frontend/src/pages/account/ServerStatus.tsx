/* What an administrator should know about the server, each with "what to do" when it is not fine. */
import type { ReactNode } from "react";
import { useSystem } from "@/api/hooks";
import type { SystemStatus } from "@/api/types";
import { dateTime, plural } from "@/lib/format";
import { ErrorBox, Spinner } from "@/ui/bits";

type Tone = "ok" | "warn" | "err" | "off";
type Line = { name: string; tone: Tone; word: string; text: ReactNode };

export function ServerStatus() {
  const system = useSystem();
  return (
    <section className="account-part" aria-label="Serwer">
      <div className="section-intro">
        <div>
          <h2>Serwer</h2>
          <p>Odświeża się samo co pół minuty.</p>
        </div>
      </div>
      {system.isPending && <Spinner />}
      <ErrorBox error={system.error} onRetry={() => system.refetch()} />
      {system.data && (
        <dl className="collection-card server-lines">
          {linesOf(system.data).map((line) => (
            <div key={line.name}>
              <dt>{line.name}</dt>
              <dd>
                <span className={`repo-pill ${line.tone}`}>{line.word}</span> {line.text}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function linesOf(s: SystemStatus): Line[] {
  return [workerLine(s), diskLine(s), keysLine(s), backupLine(s), nightLine(s), versionLine(s)];
}

function workerLine(s: SystemStatus): Line {
  const name = "Serwer zdjęć";
  if (!s.worker_alive) {
    const seen = s.worker_seen_at ? ` Ostatni znak życia: ${dateTime(s.worker_seen_at)}.` : "";
    return { name, tone: "err", word: "nie działa", text: `Uruchom w Coolify aplikację worker.${seen}` };
  }
  if (!s.folder_shared) {
    const text =
      "Obie aplikacje w Coolify muszą mieć ten sam folder (Source Path), inaczej zdjęcia nie dotrą.";
    return { name, tone: "err", word: "inny folder", text };
  }
  const count = s.jobs_running + s.jobs_waiting;
  const text = count
    ? `${plural(count, "zdjęcie", "zdjęcia", "zdjęć")} w toku lub w kolejce.`
    : "Nic nie czeka w kolejce.";
  return { name, tone: "ok", word: "działa", text };
}

function diskLine(s: SystemStatus): Line {
  const text = `Zajęte ${Math.round(s.disk_percent)}%, wolne ${size(s.disk_free)}.`;
  if (!s.disk_warning) return { name: "Dysk", tone: "ok", word: "w porządku", text };
  const advice = " Usuń niepotrzebne partie w Historii albo powiększ dysk serwera.";
  return { name: "Dysk", tone: "warn", word: "mało miejsca", text: text + advice };
}

function keysLine(s: SystemStatus): Line {
  const name = "Klucze AI";
  if (s.fake_ai) {
    const text = "Zdjęcia są udawane i nic nie kosztują. Prawdziwe: usuń FAKE_AI w obu aplikacjach.";
    return { name, tone: "warn", word: "tryb próbny", text };
  }
  const has = (yes: boolean | undefined) => (yes ? "jest" : "brak");
  const text = `Google: ${has(s.keys.gemini)} · OpenRouter: ${has(s.keys.openrouter)} · OpenAI: ${has(s.keys.openai)}`;
  return s.keys.gemini
    ? { name, tone: "ok", word: "ustawione", text }
    : { name, tone: "err", word: "brak klucza Google", text: `${text}. Wpisz GEMINI_API_KEY w Coolify.` };
}

function backupLine({ backup }: SystemStatus): Line {
  const name = "Kopia zdjęć";
  if (!backup.enabled) {
    const text = "Zdjęcia są tylko na tym serwerze. Jak to włączyć: DEPLOY.md, krok „Copy of the photos”.";
    return { name, tone: "off", word: "wyłączona", text };
  }
  if (!backup.at) return { name, tone: "off", word: "jeszcze nie było", text: "Pierwsza zrobi się w nocy." };
  const last = backup.last_ok
    ? `Ostatnia udana: ${dateTime(backup.last_ok)}.`
    : "Żadna się jeszcze nie udała.";
  if (!backup.ok)
    return { name, tone: "err", word: "nie udała się", text: <Problem text={last} detail={backup.error} /> };
  return { name, tone: "ok", word: "zrobiona", text: `${last} Nowe pliki: ${backup.copied}.` };
}

function nightLine({ nightly }: SystemStatus): Line {
  const name = "Nocne porządki";
  if (!nightly.at)
    return { name, tone: "off", word: "jeszcze nie było", text: "Pierwsze zrobią się w nocy." };
  const when = dateTime(nightly.at);
  if (!nightly.ok)
    return { name, tone: "err", word: "nie udały się", text: <Problem text={when} detail={nightly.error} /> };
  const text = `${when} · usunięte stare pliki: ${nightly.files} (${size(nightly.bytes)}).`;
  return { name, tone: "ok", word: "zrobione", text };
}

function versionLine(s: SystemStatus): Line {
  const same = !s.worker_build || s.worker_build === s.build;
  const text = same ? s.build : `Strony: ${s.build}, serwer zdjęć: ${s.worker_build}. Wdróż obie aplikacje.`;
  return { name: "Wersja", tone: same ? "ok" : "warn", word: same ? "zgodna" : "różne wersje", text };
}

function Problem({ text, detail }: { text: string; detail: string }) {
  return (
    <>
      {text}
      <code>{detail}</code>
    </>
  );
}

function size(bytes: number): string {
  const gb = bytes / 1e9;
  return gb >= 1 ? `${gb.toFixed(gb < 10 ? 1 : 0).replace(".", ",")} GB` : `${Math.round(bytes / 1e6)} MB`;
}
