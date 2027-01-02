import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Grade } from '@shared/video/visual-catalog'
import { useSavedGrades } from './state/saved-grades'
import { Input } from '@renderer/components/ui/input'
import { Button } from '@renderer/components/ui/button'

export function SaveGrade({ grade }: { grade: Grade }) {
  const [name, set] = useState('')
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { save } = useSavedGrades()
  return (
    <div className="kv-grade-save">
      <Input
        maxLength={32}
        className="min-w-0 flex-1"
        value={name}
        onChange={(e) => set(e.target.value)}
        placeholder={t('fxFilterName')}
        aria-label={t('fxFilterName')}
      />
      <Button
        size="xs"
        variant="outline"
        disabled={!name.trim() || !Object.keys(grade).length}
        onClick={() => {
          save(name.trim(), grade)
          set('')
        }}
      >
        {t('fxSave')}
      </Button>
    </div>
  )
}
