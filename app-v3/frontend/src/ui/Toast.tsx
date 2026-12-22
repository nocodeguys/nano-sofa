import { createContext, type ReactNode, useCallback, useContext, useState } from "react";

type Tone = "info" | "error";
const Context = createContext<(text: string, tone?: Tone) => void>(() => undefined);

/** `const toast = useToast(); toast("Zapisano"); toast("Nie udało się…", "error")` */
export const useToast = () => useContext(Context);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: string; text: string; tone: Tone }[]>([]);
  const show = useCallback((text: string, tone: Tone = "info") => {
    const id = crypto.randomUUID();
    setToasts((old) => [...old.slice(-3), { id, text, tone }]);
    setTimeout(() => setToasts((old) => old.filter((t) => t.id !== id)), tone === "error" ? 9000 : 4000);
  }, []);
  return (
    <Context.Provider value={show}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <button
            type="button"
            key={t.id}
            className={`toast-note ${t.tone}`}
            onClick={() => setToasts((old) => old.filter((x) => x.id !== t.id))}
          >
            {t.text}
          </button>
        ))}
      </div>
    </Context.Provider>
  );
}
