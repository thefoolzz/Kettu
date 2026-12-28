import { useEffect, useState } from 'react'
import fox from '@renderer/assets/kettu-fox.svg'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Spinner } from '@renderer/components/ui/spinner'
import { modelMoney } from '@renderer/lib/model-money'
import type { UserSnapshot } from '@shared/operations'
import { api, confirmedPassword } from './client'
import { Alert, DataRows, Details, Loading } from './display'
import { NewPassword, PasswordField } from './password-fields'
import { useWords } from './words'

const desktop = location.pathname.endsWith('/signin/app/')
const params = new URLSearchParams(location.search)

export function MemberAccount() {
  const { t } = useWords()
  const [token, setToken] = useState('')
  const [create, setCreate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (desktop && (params.has('done') || params.has('cancelled') || !params.has('state'))) {
    return <p role="status">{t(params.has('done') ? 'desktopDone' : 'invalid_request')}</p>
  }

  async function login(form: FormData) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const body = {
        kind: create ? 'signUp' : 'signIn',
        email: form.get('email'),
        password: create ? confirmedPassword(form) : form.get('password'),
      }
      if (desktop) {
        const { redirect } = await api<{ redirect: string }>('oauth/authorize', '', {
          ...body,
          request: Object.fromEntries(params),
        })
        location.replace(redirect)
        return
      }
      const session = await api<{ token: string }>('member/login', '', body)
      setToken(session.token)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (token) return <MemberProfile token={token} logout={() => setToken('')} />
  return (
    <>
      <div className="grid justify-items-center gap-3 text-center">
        <img src={fox} className="size-16" alt="" draggable={false} />
        <h1 className="font-display text-2xl font-semibold tracking-tight">
          {t(create ? 'memberCreate' : desktop ? 'desktopLogin' : 'memberLogin')}
        </h1>
        {desktop && <p className="leading-6 text-(--text-secondary)">{t('desktopHint')}</p>}
      </div>
      <form
        onChange={() => setError('')}
        onSubmit={(event) => {
          event.preventDefault()
          void login(new FormData(event.currentTarget))
        }}
      >
        <fieldset disabled={busy} className="grid min-w-0 gap-4">
          <label className="grid min-w-0 gap-1.5 font-medium">
            {t('email')}
            <Input
              className="h-11 font-normal"
              name="email"
              type="email"
              maxLength={180}
              autoComplete="username"
              autoCapitalize="none"
              required
            />
          </label>
          {create ? <NewPassword label="password" /> : <PasswordField label="password" current />}
          {error && <Alert code={error} />}
          <Button className="h-11" type="submit" disabled={busy}>
            {busy && <Spinner />}
            {t(create ? 'createAndSignIn' : 'signIn')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setCreate(!create)
              setError('')
            }}
          >
            {t(create ? 'existingMember' : 'memberCreate')}
          </Button>
        </fieldset>
      </form>
    </>
  )
}

type Device = { id: string; name: string; lastUsedAt: string }

function MemberProfile({ token, logout }: { token: string; logout: () => void }) {
  const { t, date } = useWords()
  const [profile, setProfile] = useState<{ snapshot: UserSnapshot; devices: Device[] }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [revision, reload] = useState(0)
  const refresh = () => {
    setBusy(true)
    setError('')
    reload((n) => n + 1)
  }
  useEffect(() => {
    let alive = true
    void Promise.all([
      api<UserSnapshot>('member/me', token),
      api<{ clients: Device[] }>('v1/me/clients', token),
    ])
      .then(([snapshot, { clients }]) => {
        if (alive) setProfile({ snapshot, devices: clients })
      })
      .catch((err) => {
        if (alive) setError(err.message)
      })
      .finally(() => {
        if (alive) setBusy(false)
      })
    return () => {
      alive = false
    }
  }, [revision, token])

  async function end(id?: string) {
    if (busy) return
    setBusy(true)
    try {
      if (id) {
        await api('member/action', token, { kind: 'revoke', id })
        refresh()
      } else {
        await api('member/logout', token, {})
        logout()
      }
    } catch (err) {
      const code = (err as Error).message
      if (code === 'unauthorized') logout()
      else setError(code)
      setBusy(false)
    }
  }

  const member = profile?.snapshot.member
  return (
    <>
      {error && <Alert code={error} />}
      {!profile && !error && <Loading />}
      {profile && member && (
        <>
          <h1 className="text-lg font-semibold wrap-anywhere">{member.email}</h1>
          {profile.snapshot.notice && <p className="wrap-anywhere">{profile.snapshot.notice}</p>}
          <Details
            pairs={[
              ['validUntil', date(member.memberUntil)],
              ['walletAvailable', modelMoney(member.available)],
              ['walletMonth', modelMoney(member.monthly)],
              ['walletPack', modelMoney(member.pack)],
              ['walletBonus', modelMoney(member.bonus)],
              ['walletHeld', modelMoney(member.held)],
            ]}
          />
          <section className="grid min-w-0 gap-2 border-t border-default pt-4">
            <h2 className="font-medium">{t('signedInDevices')}</h2>
            <DataRows
              labels={['device', 'revoke']}
              rows={profile.devices.map((device) => [
                <span key="name">
                  {device.name || t('desktop')}
                  <span className="block text-hint text-(--text-secondary)">
                    {date(Date.parse(device.lastUsedAt))}
                  </span>
                </span>,
                <Button
                  key="action"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void end(device.id)}
                >
                  {t('revoke')}
                </Button>,
              ])}
            />
          </section>
        </>
      )}
      <div className="flex justify-between gap-2">
        <Button variant="outline" disabled={busy} onClick={refresh}>
          {busy && <Spinner />}
          {t('refresh')}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void end()}>
          {t('signOut')}
        </Button>
      </div>
    </>
  )
}
