import { RotateCcw } from "lucide-react";
import React from "react";

interface Props {
  readonly appTitle: string;
  readonly children: React.ReactNode;
}

interface State {
  readonly error: Error | null;
  readonly resetKey: number;
}

/**
 * Per-window Error Boundary so a crash inside any individual app or dynamic
 * agent-built app is isolated and recoverable without crashing the OS desktop.
 */
export class WindowErrorBoundary extends React.Component<Props, State> {
  public override state: State = { error: null, resetKey: 0 };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  public override componentDidCatch(error: Error): void {
    console.error(`[unkernelOS] Window crash in ${this.props.appTitle}:`, error);
  }

  private handleReload = () => {
    this.setState((s) => ({ error: null, resetKey: s.resetKey + 1 }));
  };

  public override render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div className="hz-crash" role="alert">
          <h3>{this.props.appTitle} s’est arrêté</h3>
          <p>
            Vos fichiers sont intacts. Relancez l’application pour reprendre.
            <code>{this.state.error.message}</code>
          </p>
          <button type="button" onClick={this.handleReload} className="hz-btn hz-btn-primary">
            <RotateCcw size={16} />
            Relancer
          </button>
        </div>
      );
    }
    return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>;
  }
}
