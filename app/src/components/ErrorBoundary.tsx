import { Component, type ErrorInfo, type ReactNode } from 'react'

/** Catches anything a page throws while rendering, so one broken page shows a message instead of blanking the whole
 *  site. Give it a `key` that changes with the route (and season): moving to another page clears the error.
 *  `whole`: the outermost one, for when the frame itself fails (no menu to fall back on). */
export class ErrorBoundary extends Component<{ children: ReactNode; whole?: boolean }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page crashed:', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    // After a new version goes out, a page opened earlier can ask for a file that no longer exists.
    const stale = /dynamically imported module|Importing a module script failed|ChunkLoadError|Unable to preload/i.test(String(error?.message ?? error))
    return (
      <div className="crash" role="alert" style={this.props.whole ? { margin: '12vh auto', maxWidth: 560 } : undefined}>
        <div className="label eyebrow">{stale ? 'The site was updated' : 'Something went wrong'}</div>
        <h2 className="display">{stale ? 'Reload to get the new version' : 'This page hit a problem'}</h2>
        <p className="muted">
          {stale ? 'A newer version of the site went out while this tab was open.'
            : 'The rest of the site is fine. Try this page again, or head somewhere else from the menu.'}
        </p>
        <div className="crash-actions">
          <button className="btn" onClick={() => location.reload()}>Reload</button>
          {!stale && <button className="btn ghost" onClick={() => this.setState({ error: null })}>Try again</button>}
          <a className="btn ghost" href="/">Home</a>
        </div>
        {!stale && <details><summary>What broke</summary><pre>{String(error?.message ?? error)}</pre></details>}
      </div>
    )
  }
}
