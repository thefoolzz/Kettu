import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ImageModel } from '@shared/generated-image'
import type { ViewerItem } from '../session/media/viewer-items'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@renderer/components/ui/alert-dialog'
import { Button } from '@renderer/components/ui/button'
import { errorMessage } from '@renderer/lib/host'
import { estimate } from './picture-pricing'
import type { Expansion } from './picture-geometry'
import type { Drawing } from './pixels'

interface Generation {
  model: ImageModel
  prompt: string
  options: { expand?: Expansion; exactSize?: string; transparent?: boolean; erase?: Drawing }
  afterSubmit?: () => void
}

/** Capture the quoted targets. Selection changes cannot turn a quote into a different order. */
export function usePictureGeneration(sessionId: string | null, targets: ViewerItem[]) {
  const { t } = useTranslation('artifacts')
  const [order, setOrder] = useState<
    (Generation & { sessionId: string; targets: ViewerItem[] }) | null
  >(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  function requestGeneration(generation: Generation) {
    if (!sessionId || !targets.length || sending.current) return
    setError('')
    setOrder({ ...generation, sessionId, targets })
  }
  const valid =
    order &&
    sessionId === order.sessionId &&
    targets.length === order.targets.length &&
    order.targets.every(({ source }, i) => {
      const live = targets[i]?.source
      return (
        source.kind === 'picture' &&
        live?.kind === 'picture' &&
        !live.readOnly &&
        live.id === source.id &&
        live.frame === source.frame &&
        live.hash === source.hash
      )
    })
  async function submit() {
    if (!order || !valid || sending.current) return
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const { generatePicture } = await import('./generate-picture')
      await generatePicture(
        order.sessionId,
        order.targets,
        order.model,
        order.prompt,
        order.options,
      )
      setOrder(null)
      order.afterSubmit?.()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  const confirmation = order && (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !sending.current) setOrder(null)
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('studio.confirmGeneration')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('studio.quote', {
              model: order.model.id,
              count: order.targets.length,
              cost: estimate(order.model, order.targets.length),
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="max-h-32 overflow-auto text-small break-words">
          {order.targets.map((item) => item.name).join(', ')}
        </p>
        {(!valid || error) && (
          <p role="alert" className="text-small text-danger">
            {!valid ? t('studio.reselectTargets') : error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t('pictures.cancel')}</AlertDialogCancel>
          <Button disabled={!valid || busy} onClick={() => void submit()}>
            {t('studio.send', { count: order.targets.length })}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
  return { requestGeneration, confirmation }
}
