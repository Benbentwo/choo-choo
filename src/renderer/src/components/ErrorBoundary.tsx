import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  label?: string
  /** Resets the error boundary automatically when this key changes (e.g. switching workspace or modal). */
  resetKey?: string | number | null
  children: ReactNode
}

interface State {
  error: Error | null
}

/**
 * Isolates render crashes to a single pane, panel, or dialog so one bad view never white-screens the app.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary${this.props.label ? `:${this.props.label}` : ''}]`, error, info.componentStack)
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const message = error.message || String(error)
    return (
      <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="max-w-md rounded-xl border border-del/40 bg-panel px-5 py-4 text-left shadow-lg">
          <div className="mb-1 text-[13px] font-semibold text-del">
            {this.props.label ? `${this.props.label} ran into a problem` : 'This view ran into a problem'}
          </div>
          <div className="selectable mb-3 max-h-36 overflow-auto font-mono text-[11.5px] whitespace-pre-wrap text-muted">{message}</div>
          <div className="flex items-center gap-2 text-[12px]">
            <button className="rounded-md bg-fg px-2.5 py-1 font-medium text-bg hover:opacity-90" onClick={() => this.setState({ error: null })}>
              Retry
            </button>
            <button
              className="rounded-md border border-line px-2.5 py-1 text-muted hover:bg-hover hover:text-fg"
              onClick={() => void navigator.clipboard.writeText(`${message}\n\n${error.stack ?? ''}`)}
            >
              Copy details
            </button>
          </div>
        </div>
      </div>
    )
  }
}
