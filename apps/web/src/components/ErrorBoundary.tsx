import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Last-resort boundary: shows a recoverable screen instead of a blank page. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Console only: no telemetry. Never includes gist content (component stack + message).
    console.error('SnipSpaces crashed:', error.message, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        className="flex h-full flex-col items-center justify-center gap-3 bg-editor p-6 text-editor-fg"
      >
        <h1 className="text-xl">Something went wrong</h1>
        <p className="max-w-md text-center text-muted">
          SnipSpaces hit an unexpected error. Your local drafts are kept. Reload to continue.
        </p>
        <button
          type="button"
          className="bg-button px-4 py-1.5 text-button-fg hover:bg-button-hover"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </div>
    );
  }
}
