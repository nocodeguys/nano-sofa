import { type ReactNode, useEffect, useRef } from "react";

/** A window over the page. Esc and a click outside close it. */
export function Dialog(props: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog?.open) dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog${props.wide ? " wide" : ""}`}
      aria-label={props.title}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      onClick={(e) => e.target === ref.current && props.onClose()}
    >
      <div className="dialog-body">
        <header>
          <h2 className="serif">{props.title}</h2>
          <button type="button" className="ghost-btn" onClick={props.onClose}>
            Zamknij
          </button>
        </header>
        {props.children}
      </div>
    </dialog>
  );
}

/** "Are you sure?" for things that cannot be undone. */
export function Confirm(props: {
  title: string;
  text: ReactNode;
  yes: string;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <Dialog title={props.title} onClose={props.onNo}>
      <p>{props.text}</p>
      <div className="dialog-actions">
        <button type="button" className="ghost-btn" onClick={props.onNo}>
          Anuluj
        </button>
        <button type="button" className="danger-btn" onClick={props.onYes}>
          {props.yes}
        </button>
      </div>
    </Dialog>
  );
}
