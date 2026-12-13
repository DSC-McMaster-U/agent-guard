import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

class DashboardBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main role="alert">
        <h1>AgentGuard could not display this page</h1>
        <p>Reload and check activity before repeating a submission or review.</p>
        <button onClick={() => window.location.reload()}>Reload</button>
      </main>
    )
  }
}

const theme = localStorage.getItem('agentguard-theme')
if (theme === 'light' || theme === 'dark') document.documentElement.style.colorScheme = theme

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DashboardBoundary>
      <App />
    </DashboardBoundary>
  </StrictMode>,
)
