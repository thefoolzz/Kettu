import { useState } from 'react'
import { ArrowRight02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import fox from '@renderer/assets/kettu-fox.svg'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Spinner } from '@renderer/components/ui/spinner'
import { api, confirmedPassword } from './client'
import { Alert } from './display'
import { NewPassword, PasswordField } from './password-fields'
import { useWords } from './words'

export function StaffLogin({
  start,
  review,
  changed,
}: {
  start: (token: string) => void
  review: boolean
  changed: boolean
}) {
  const { t } = useWords()
  const [rotate, setRotate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function login(form: FormData) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const username = form.get('username')
      const result = await api<{ token: string } | { mustChange: true }>('staff/login', '', {
        username,
        password: form.get('password'),
        newPassword: rotate ? confirmedPassword(form) : undefined,
      })
      if ('token' in result) start(result.token)
      else setRotate(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'internal')
    } finally {
      setBusy(false)
    }
  }

  const hint = rotate ? 'rotateHint' : review ? 'reviewLoginHint' : null
  return (
    <>
      <div className="grid justify-items-center gap-3 text-center">
        <img src={fox} alt="" draggable={false} className="size-16" />
        <h1 className="font-display text-2xl font-semibold tracking-tight">
          {t(rotate ? 'changePassword' : 'staffLogin')}
        </h1>
        {hint && <p className="leading-6 text-(--text-secondary)">{t(hint)}</p>}
        {changed && !rotate && (
          <p role="status" className="text-success">
            {t('passwordChanged')}
          </p>
        )}
      </div>
      <form
        onChange={() => setError('')}
        onSubmit={(event) => {
          event.preventDefault()
          void login(new FormData(event.currentTarget))
        }}
      >
        <fieldset className="grid min-w-0 gap-4" disabled={busy}>
          <label className="grid gap-1.5 font-medium">
            {t('accountId')}
            <Input
              className="h-11 font-normal"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={48}
              readOnly={rotate}
              required
            />
          </label>
          <PasswordField label={rotate ? 'temporaryPassword' : 'password'} current />
          {rotate && <NewPassword />}
          {error && <Alert code={error} />}
          <Button className="mt-1 h-11 w-full" type="submit" disabled={busy}>
            {t(rotate ? 'saveAndSignIn' : 'signIn')}
            {busy ? <Spinner /> : <HugeiconsIcon icon={ArrowRight02Icon} strokeWidth={1.9} />}
          </Button>
          {rotate && (
            <Button
              variant="ghost"
              type="reset"
              onClick={() => {
                setError('')
                setRotate(false)
              }}
            >
              {t('cancel')}
            </Button>
          )}
        </fieldset>
      </form>
    </>
  )
}
