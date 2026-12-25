import { Component, type ErrorInfo, type ReactNode } from 'react'

interface State {
  failed: boolean
}

/** Keeps a rendering error on one screen from blanking the whole app; no error details are logged. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Intentionally silent: errors may include personal data and nothing is sent to third parties.
  }

  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="mx-auto mt-10 flex max-w-md flex-col items-center gap-3 rounded-xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">
        <p className="font-medium text-stone-900">This screen could not be shown.</p>
        <p>Your data is unchanged. Reload to try again; if it keeps happening, export a backup from Settings.</p>
        <button className="rounded-lg bg-brand-700 px-4 py-2 font-medium text-white" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    )
  }
}
