import { Component, type ReactNode } from "react";

/** A broken page shows this instead of an empty window; the menu keeps working. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="center-note">
        <p>Coś się zepsuło na tej stronie. Odśwież ją — zlecone zdjęcia robią się dalej na serwerze.</p>
        <p className="mono faint">{this.state.error.message}</p>
        <button type="button" className="ghost-btn" onClick={() => location.reload()}>
          Odśwież
        </button>
      </div>
    );
  }
}
