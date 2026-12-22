import { Component, type ReactNode } from "react";

interface Props {
  /** Another address = another try. The page itself stays: it may be sending photos while its batch gets an address. */
  address: string;
  children: ReactNode;
}

/** A broken page shows this instead of an empty window; the menu keeps working. */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidUpdate(before: Props) {
    if (this.state.error && before.address !== this.props.address) this.setState({ error: null });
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
