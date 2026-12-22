import type { ReactNode } from "react";
import { Link } from "react-router";

function Rows({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <div className="card">
      <table>
        <tbody>
          {rows.map(([name, text], i) => (
            <tr key={i}>
              <th scope="row">{name}</th>
              <td>{text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Guide() {
  return (
    <>
      <h2 id="start">Pierwsze kroki</h2>
      <div className="how">
        <ol>
          <li>
            <b>Zaloguj się</b> swoim adresem e-mail i hasłem. Konto zakłada administrator. Żadnych kluczy nie
            trzeba wklejać: firmowe klucze do modeli AI są na serwerze.
          </li>
          <li>
            <b>Wgraj zdjęcie bazowe</b> mebla (JPG, PNG albo WEBP). To punkt startowy: z niego model bierze
            kształt i kadr.
          </li>
          <li>
            <b>Wybierz ustawienia</b>: kolor, materiał, tło, kamera, światło. Każda opcja dokłada do polecenia
            dla modelu jedno konkretne zdanie.
          </li>
          <li>
            <b>Naciśnij duży przycisk przy podglądzie.</b> Obok niego widać przewidywany koszt.
          </li>
          <li>
            <b>Obejrzyj i pobierz wynik.</b> Każde zdjęcie zostaje też w <Link to="/history">Historii</Link>.
          </li>
        </ol>
      </div>
      <div className="callout">
        Wskazówka: im więcej zmieniasz naraz, tym trudniej ocenić, która opcja odpowiada za efekt. Do prób
        zmieniaj jedną rzecz i porównuj w <Link to="/experiments">Porównywarce</Link>.
      </div>

      <h2 id="partie">Kolejka i partie</h2>
      <p className="sec-note">
        Każde zlecenie to <b>partia</b>: jedno zdjęcie albo wiele. Zdjęcia robią się na serwerze, nie w Twojej
        przeglądarce. Możesz zamknąć kartę, wyłączyć komputer i wrócić później — partia będzie dokończona.
        Adres strony prowadzi do partii, więc można go zapisać albo wysłać komuś z zespołu.
      </p>
      <Rows
        rows={[
          [
            "Czeka w kolejce",
            "Przed Tobą są inne zdjęcia. Nic nie trzeba robić. Na tym etapie można jeszcze anulować.",
          ],
          [
            "Robi się",
            "Zdjęcie trwa zwykle od kilkunastu sekund do paru minut, film 1–3 minuty, czasem do 10.",
          ],
          [
            "Nie udało się",
            <>
              Pod zdjęciem jest powód i przycisk <b>Ponów</b>. Chwilowe błędy serwer sam próbuje naprawić (do
              trzech razy). Jedno nieudane zdjęcie nie zatrzymuje pozostałych.
            </>,
          ],
          [
            "Wstrzymane",
            <>
              Problem dotyczy całej partii, na przykład skończyły się środki na koncie Google. Gdy zostanie
              usunięty, naciśnij <b>Wznów</b>. Gotowe zdjęcia zostają.
            </>,
          ],
        ]}
      />

      <h2 id="duzo">Dużo zdjęć naraz</h2>
      <div className="how">
        <ol>
          <li>
            <b>Najpierw trzy.</b> W Meli Batch i Meli Tła jest przycisk „Wypróbuj na 3”. Zobaczysz efekt za
            ułamek ceny, zanim zlecisz cały folder.
          </li>
          <li>
            <b>Potem reszta.</b> Jeśli efekt jest dobry, zleć pozostałe — gotowe zdjęcia nie są robione ani
            płacone drugi raz. Jeśli zmienisz ustawienia, próbne zdjęcia trzeba zrobić od nowa, żeby cała
            partia była jednakowa.
          </li>
          <li>
            <b>Akceptuj albo odrzuć.</b> Obejrzyj zdjęcia po kolei i oznacz każde. Oceny widzi cały zespół, a
            w <Link to="/history?stan=accepted">Historii</Link> można pokazać same zaakceptowane.
          </li>
          <li>
            <b>Popraw pojedyncze.</b> Odrzucone zdjęcie można zrobić od nowa bez ruszania pozostałych. Starsza
            wersja zostaje w Historii z dopiskiem „zastąpione”.
          </li>
        </ol>
      </div>

      <h2 id="strony">Która strona do czego</h2>
      <Rows
        rows={[
          [
            <Link key="s" to="/">
              Zdjęcia
            </Link>,
            "Główne studio: zdjęcie sofy lub łóżka z nowym kolorem, tkaniną, tłem i światłem. Także zestawy kadrów i serie.",
          ],
          [
            <Link key="v" to="/video">
              Wideo
            </Link>,
            "Krótki film z opisu, opcjonalnie od wskazanego zdjęcia.",
          ],
          [
            <Link key="l" to="/lab">
              Generator OpenRouter
            </Link>,
            "To samo co studio, ale na modelach innych firm. Do porównań.",
          ],
          [
            <Link key="e" to="/editorial">
              Editorial
            </Link>,
            "Kadr od zera, bez zdjęcia produktu: okładka, baner na stronę, kampania.",
          ],
          [
            <Link key="m" to="/meli">
              Meli
            </Link>,
            "Zmiana koloru drewna na jednym zdjęciu łóżka.",
          ],
          [
            <Link key="b" to="/meli-batch">
              Meli Batch
            </Link>,
            "Zmiana koloru drewna na wielu zdjęciach naraz.",
          ],
          [
            <Link key="t" to="/meli-scene">
              Meli Tła
            </Link>,
            "Folder packshotów łóżek: maski, wspólne tło, materac i dodatki.",
          ],
          [
            <Link key="r" to="/retusz">
              Retusz
            </Link>,
            "Kolor w zaznaczonym miejscu, produkt bez tła, powiększenie.",
          ],
          [
            <Link key="p" to="/experiments">
              Porównywarka
            </Link>,
            "Dwa zdjęcia obok siebie i lista różnic: ustawienia, polecenie, koszt, czas.",
          ],
        ]}
      />

      <h2 id="historia">Historia i koszty</h2>
      <p className="sec-note">
        W <Link to="/history">Historii</Link> są zdjęcia i filmy całego zespołu, od najnowszych. Można szukać
        po nazwie, stronie, osobie i dacie. Po kliknięciu widać ustawienia, model, koszt i autora; stamtąd
        pobierzesz plik albo wrócisz do partii. Napis „plik usunięty” znaczy, że plik skasowano przy
        sprzątaniu dysku — opis i koszt zostają. W zakładce <Link to="/history/koszty">Koszty</Link> jest
        podsumowanie według dni, osób, stron i modeli.
      </p>

      <h2 id="katalog">Katalog</h2>
      <p className="sec-note">
        Kolory, tkaniny, tła i sceny zmienia administrator na stronie Katalog. Zmiana działa od razu po
        publikacji, bez aktualizacji programu; wystarczy odświeżyć stronę. Partia zlecona wcześniej kończy się
        na tej wersji katalogu, z którą ją zlecono, więc zdjęcia w jednej partii zawsze do siebie pasują.
      </p>

      <h2 id="problemy">Gdy coś nie działa</h2>
      <Rows
        rows={[
          [
            "„Serwer zdjęć nie działa”",
            "Zlecenia czekają i ruszą same, gdy serwer wróci. Jeśli napis nie znika po kilku minutach, daj znać administratorowi.",
          ],
          [
            "„Na serwerze nie ma klucza…”",
            "Ten model wymaga klucza, którego firma jeszcze nie dodała. Wybierz inny model albo poproś administratora.",
          ],
          [
            "Model odmówił zrobienia zdjęcia",
            "Zadziałał filtr bezpieczeństwa modelu. Zmień opis albo zdjęcie i ponów.",
          ],
          [
            "Wynik jest dziwny",
            "Ponów — ten sam opis daje za każdym razem trochę inny obraz. Jeśli błąd wraca, zmień jedną opcję naraz.",
          ],
          ["Zapomniane hasło", "Nowe ustawi administrator na stronie Konto i zespół."],
        ]}
      />
    </>
  );
}
