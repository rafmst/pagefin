import { useEffect, useState } from 'react'
import appPackage from '../package.json' with { type: 'json' }
import { getUserAvatar, getUserProfile, type Session } from './api'
import { ProfileIcon } from './NavigationIcons'

export default function Profile({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let avatarURL: string | undefined
    const { signal } = controller

    void getUserProfile(session, signal).then(profile => {
      if (signal.aborted) return
      setName(profile.Name ?? '')
      if (profile.PrimaryImageTag) {
        void getUserAvatar(session, profile.PrimaryImageTag, signal).then(image => {
          if (signal.aborted) return
          avatarURL = URL.createObjectURL(image)
          setAvatar(avatarURL)
        }).catch(() => {
          // Keep the account placeholder if Jellyfin cannot load the avatar.
        })
      }
    }).catch(() => {
      if (!signal.aborted) setError(true)
    }).finally(() => {
      if (!signal.aborted) setLoading(false)
    })

    return () => {
      controller.abort()
      if (avatarURL) URL.revokeObjectURL(avatarURL)
    }
  }, [session])

  return <div className="profile-content">
    <div className="profile-identity">
      <div className="profile-avatar" aria-hidden="true">
        {avatar ? <img src={avatar} alt="" onError={() => setAvatar(undefined)} /> : <ProfileIcon size={29} />}
      </div>
      <h2>{name || 'Jellyfin account'}</h2>
    </div>
    {loading && <p role="status">Loading profile…</p>}
    {error && <p role="alert">Couldn’t load your Jellyfin profile.</p>}
    <dl>
      <dt>Jellyfin server</dt><dd>{new URL(session.server).host}</dd>
      <dt>Pagefin version</dt><dd>{appPackage.version}</dd>
    </dl>
    <button onClick={onSignOut}>Sign out</button>
  </div>
}
