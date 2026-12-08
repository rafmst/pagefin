import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Entry, Brand } from './Entry'
import { Library } from './Library'
import { api, message } from './api'
import type { AppState, Profile } from './api'
import './styles.css'

function App() {
  const [state, setState] = useState<AppState>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setError('')
    api<AppState>('/state', 'GET', undefined, controller.signal).then(setState).catch(issue => {
      if (!controller.signal.aborted) setError(message(issue))
    })
    return () => controller.abort()
  }, [attempt])
  const onUser = (user: Profile) => setState({ configured: true, user })
  if (!state) return <main className="startup"><Brand />{error ? <><p role="alert">{error}</p><button className="button primary" onClick={() => setAttempt(value => value + 1)}>Try again</button></> : <p role="status">Opening Pagefin…</p>}</main>
  if (!state.user) return <Entry configured={state.configured} onEnter={onUser} />
  return <Library user={state.user} onUser={onUser} onLogout={async () => {
    await api('/logout', 'POST')
    setState({ configured: true })
  }} />
}

createRoot(document.getElementById('root')!).render(<App />)

if (window.isSecureContext && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(error => console.warn('Pagefin offline support could not start.', error))
}
