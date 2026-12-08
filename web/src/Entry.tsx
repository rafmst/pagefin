import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Eye, EyeOff, Globe2, LockKeyhole, Server, UserRound } from 'lucide-react'
import { api, message } from './api'
import type { Profile } from './api'

export function Brand() {
  return <div className="brand"><span className="brand-mark"><BookOpen size={22} strokeWidth={1.7} /></span><span>pagefin<span className="brand-dot">.</span></span></div>
}

export function ShelfArt() {
  return (
    <div className="shelf-art" aria-hidden="true">
      <div className="art-orbit orbit-1" /><div className="art-orbit orbit-2" /><div className="art-orbit orbit-3" />
      <div className="art-sun" />
      <span className="spark spark-1">✦</span><span className="spark spark-2">✧</span><span className="spark spark-3">✦</span>
      <div className="art-books">
        <div className="art-book art-book-one"><i /><b>✳</b><i /></div>
        <div className="art-book art-book-two"><i /><b>✺</b><i /></div>
        <div className="art-book art-book-three"><i /><b>✦</b><i /></div>
        <div className="art-book art-book-four"><i /><b>◈</b><i /></div>
      </div>
      <div className="art-shelf" />
    </div>
  )
}

export function Input({ label, name, placeholder, type = 'text', autoComplete, defaultValue, minLength }: {
  label: string; name: string; placeholder?: string; type?: string; autoComplete?: string; defaultValue?: string; minLength?: number
}) {
  const [visible, setVisible] = useState(false)
  const Icon = type === 'url' ? Globe2 : type === 'password' ? LockKeyhole : UserRound
  return <label className="field">{label}
    <span className="input-wrap">
      <Icon aria-hidden="true" size={17} />
      <input name={name} type={visible ? 'text' : type} placeholder={placeholder} autoComplete={autoComplete} defaultValue={defaultValue} minLength={minLength} required={name !== 'jellyPassword'} />
      {type === 'password' && <button className="icon-btn reveal" type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>}
    </span>
  </label>
}

export function ServerFields({ url }: { url?: string }) {
  return <>
    <Input label="Server address" name="url" type="url" placeholder="http://jellyfin.local:8096" defaultValue={url} autoComplete="url" />
    <div className="field-row">
      <Input label="Jellyfin username" name="jellyUser" placeholder="Your username" autoComplete="off" />
      <Input label="Jellyfin password" name="jellyPassword" type="password" placeholder="Your password" autoComplete="off" />
    </div>
  </>
}

export function Entry({ configured, onEnter }: { configured: boolean; onEnter: (user: Profile) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [server, setServer] = useState<Record<string, string>>()
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const step = configured ? mode : server ? 'account' : 'server'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>
    setError('')
    if (step === 'server') { setServer(fields); return }
    setWorking(true)
    try {
      onEnter(await api<Profile>(configured ? '/' + mode : '/setup', 'POST', { ...server, ...fields }))
    } catch (issue) { setError(message(issue)) }
    finally { setWorking(false) }
  }

  return <main className="entry">
    <section className="entry-main">
      <header className="entry-header"><Brand /></header>
      <div className="entry-content">
        {!configured && <div className="steps" aria-label="Setup progress">
          <span className={step === 'server' ? 'current' : 'done'}>1<span>Jellyfin server</span></span><i />
          <span className={step === 'account' ? 'current' : ''}>2<span>Reader account</span></span>
        </div>}
        <div className="entry-icon">{step === 'server' ? <Server size={23} /> : <BookOpen size={23} />}</div>
        <h1>{step === 'server' ? 'Connect to Jellyfin' : step === 'account' ? 'Create your account' : step === 'register' ? 'Join Pagefin' : 'Welcome back'}</h1>
        <p className="entry-description">{step === 'server' ? 'Enter the address and credentials for the Jellyfin server that holds your books.' : step === 'account' ? 'Create the first reader account. You can invite other readers from Settings.' : step === 'register' ? 'Use the invite code from your Pagefin administrator to create your own account.' : 'Sign in to pick up where you left off.'}</p>
        <form key={step} onSubmit={submit} className="form">
          {step === 'server' ? <ServerFields url={server?.url} /> : <>
            {step === 'register' && <Input label="Invite code" name="invite" placeholder="Paste your invite code" autoComplete="off" />}
            <Input label="Pagefin username" name="username" placeholder="Your username" autoComplete="username" />
            <Input label="Pagefin password" name="password" type="password" placeholder={step === 'login' ? 'Your password' : 'At least 10 characters'} autoComplete={step === 'login' ? 'current-password' : 'new-password'} minLength={step === 'login' ? undefined : 10} />
          </>}
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" className="button primary wide" disabled={working}>
            {working ? 'Please wait…' : step === 'server' ? 'Continue' : step === 'account' ? 'Connect and create account' : step === 'register' ? 'Create account' : 'Sign in'}<ArrowRight size={17} />
          </button>
        </form>
        {step === 'account' && <button className="text-button" onClick={() => { setError(''); setServer(undefined) }}><ArrowLeft size={16} /> Back to server address</button>}
        {configured && <button className="text-button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }}>{mode === 'login' ? 'Create an account with an invite' : 'Back to sign in'}</button>}
      </div>
      <footer className="entry-footer"><LockKeyhole size={14} /> Open-source, self-hosted reading</footer>
    </section>
    <aside className="entry-aside">
      <div className="art-frame" />
      <ShelfArt />
      <div className="entry-aside-copy"><span>THE JELLYFIN BOOKSHELF</span><h2>Your books.<br /><em>Your place.</em></h2><p>A shared library with a bookmark of your own.</p></div>
    </aside>
  </main>
}
