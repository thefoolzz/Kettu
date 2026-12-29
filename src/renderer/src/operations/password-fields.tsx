import { useId, useState } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { EyeIcon, ViewOffIcon } from '@hugeicons/core-free-icons'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { passwordLimits } from '@shared/operations'
import { memberPage, passwordMinimum } from './client'
import { useWords } from './words'

type PasswordLabel =
  'password' | 'currentPassword' | 'temporaryPassword' | 'newPassword' | 'confirmPassword'

export function PasswordField({
  label,
  current = false,
}: {
  label: PasswordLabel
  current?: boolean
}) {
  const { t } = useWords()
  const id = useId()
  const [visible, setVisible] = useState(false)
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-medium">
        {t(label)}
      </label>
      <div className="relative flex items-center">
        <Input
          className="h-11 pr-11"
          id={id}
          name={current ? 'password' : label === 'confirmPassword' ? label : 'newPassword'}
          type={visible ? 'text' : 'password'}
          minLength={current && !memberPage ? undefined : passwordMinimum}
          maxLength={passwordLimits.max}
          placeholder={!current && label !== 'confirmPassword' ? t('passwordLength') : undefined}
          autoComplete={current ? 'current-password' : 'new-password'}
          required
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="absolute right-2 text-(--text-secondary)"
          aria-label={t(visible ? 'hidePassword' : 'showPassword')}
          aria-controls={id}
          onClick={() => setVisible(!visible)}
        >
          <HugeiconsIcon icon={visible ? ViewOffIcon : EyeIcon} strokeWidth={1.9} />
        </Button>
      </div>
    </div>
  )
}

export function NewPassword({ label = 'newPassword' }: { label?: PasswordLabel }) {
  return (
    <>
      <PasswordField label={label} />
      <PasswordField label="confirmPassword" />
    </>
  )
}
