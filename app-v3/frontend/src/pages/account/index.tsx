/* Konto i zespół: own name and password; for administrators also the people and the server. */
import { useMe } from "@/api/hooks";
import "@/styles/admin.css";
import "./account.css";
import { OwnAccount } from "./OwnAccount";
import { People } from "./People";
import { ServerStatus } from "./ServerStatus";

export default function AccountPage() {
  const me = useMe().data;
  if (!me) return null; // the frame shows the login
  const admin = me.role === "admin";
  return (
    <main className="account">
      <div className="admin-shell">
        <header className="admin-hero account-hero">
          <div>
            <div className="admin-eyebrow">KONTO I ZESPÓŁ</div>
            <p>
              Zalogowano jako <strong>{me.email}</strong>.{" "}
              {admin
                ? "Tu zmienisz swoje dane, dodasz osoby i sprawdzisz serwer."
                : "Tu zmienisz swoje dane."}
            </p>
          </div>
        </header>
        <OwnAccount me={me} />
        {admin && <People me={me} />}
        {admin && <ServerStatus />}
      </div>
    </main>
  );
}
