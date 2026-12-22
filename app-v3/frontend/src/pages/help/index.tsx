/* Instrukcja: how to work with the app, and what every option tells the model. */
import { Link } from "react-router";
import { Guide } from "./Guide";
import { Parameters } from "./Parameters";
import "./help.css";

export default function HelpPage() {
  return (
    <div className="wide-page help">
      <main>
        <h1>Instrukcja</h1>
        <p className="lede">
          Nano Sofa robi zdjęcia i filmy mebli z pomocą modeli AI. Na górze jest krótki przewodnik po pracy, a
          niżej słownik: co dokładnie zmienia każda opcja w formularzu.
        </p>
        <nav className="toc" aria-label="Spis treści">
          <a href="#start">Pierwsze kroki</a>
          <a href="#partie">Kolejka i partie</a>
          <a href="#duzo">Dużo zdjęć naraz</a>
          <a href="#strony">Która strona do czego</a>
          <a href="#historia">Historia i koszty</a>
          <a href="#katalog">Katalog</a>
          <a href="#problemy">Gdy coś nie działa</a>
          <a href="#parametry">Co robi każda opcja</a>
        </nav>
        <Guide />
        <Parameters />
        <p className="sec-note">
          Czegoś tu brakuje? <Link to="/">Wróć do studia</Link> albo zapytaj administratora.
        </p>
      </main>
    </div>
  );
}
