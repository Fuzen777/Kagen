import { Component, type ErrorInfo, type ReactNode } from "react";
import { isTauriRuntime } from "../adapter.ts";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Kagen startup/render crash:", error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleClose = () => {
    void import("@tauri-apps/api/window")
      .then((mod) => mod.getCurrentWindow().close())
      .catch(() => {
        window.close();
      });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    const message = error.stack || error.message || String(error);
    const showClose = isTauriRuntime();

    return (
      <div className="flex h-full w-full flex-col bg-[var(--kg-page)] text-[var(--kg-text-1)]">
        <div
          data-tauri-drag-region="deep"
          className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--kg-border)] bg-[var(--kg-surface)] px-3 text-xs font-semibold"
        >
          <span className="pointer-events-none">Kagen</span>
          {showClose && (
            <button
              type="button"
              onClick={this.handleClose}
              className="kg-focus h-7 cursor-pointer rounded-md px-2 text-xs font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            >
              Close
            </button>
          )}
        </div>

        <main className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-lg space-y-4 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-5">
            <div className="space-y-1">
              <h1 className="text-base font-semibold text-[var(--kg-red)]">
                Kagen Encountered a Startup Error
              </h1>
              <p className="text-xs leading-relaxed text-[var(--kg-text-2)]">
                Something went wrong while rendering the interface. You can reload the app or close
                this window.
              </p>
            </div>

            <pre className="kg-mono kg-scroll max-h-56 overflow-auto rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-3 text-[11px] leading-relaxed whitespace-pre-wrap break-words text-[var(--kg-text-1)] select-text">
              {message}
            </pre>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {showClose && (
                <button
                  type="button"
                  onClick={this.handleClose}
                  className="kg-focus h-9 cursor-pointer rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3.5 text-xs font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
                >
                  Close Window
                </button>
              )}
              <button
                type="button"
                onClick={this.handleReload}
                className="kg-focus h-9 cursor-pointer rounded-lg bg-[var(--kg-sig-fill)] px-3.5 text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
              >
                Reload App
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }
}
