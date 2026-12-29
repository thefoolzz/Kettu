import type { ReactNode } from 'react'
import {
  ArrowUpRight01Icon,
  AiMagicIcon,
  BrushIcon,
  CircleIcon,
  CursorRectangleSelection01Icon,
  Eraser01Icon,
  LassoTool01Icon,
  Pen01Icon,
  RectangularIcon,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { NOTE_COLORS, type NoteColor } from '@shared/canvas-doc'
import { Button } from '@renderer/components/ui/button'
import { PaneIcon, PanelButton } from '@renderer/features/shell/panel-button'
import { NOTE_COLOR_VAR } from '@renderer/features/artifacts/canvas-tools'
import { cn } from '@renderer/lib/utils'

import { PictureRange } from './picture-controls'
import type { Shape } from './pixels'

export function Choice({
  active,
  onClick,
  disabled,
  children,
}: {
  active?: boolean
  onClick: () => void
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <Button size="xs" variant="quiet" aria-pressed={active} disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  )
}
export function Divider() {
  return <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />
}

export function Brushes({
  select,
  shape,
  onShape,
  color,
  onColor,
  width,
  onWidth,
}: {
  select: boolean
  shape: Shape
  onShape: (s: Shape) => void
  color: NoteColor
  onColor: (c: NoteColor) => void
  width: number
  onWidth: (w: number) => void
}) {
  const { t } = useTranslation('artifacts')
  const shapes = select
    ? (['smart', 'rect', 'ellipse', 'lasso', 'brush'] as const)
    : (['pen', 'arrow', 'rect', 'ellipse', 'eraser'] as const)
  const icons = {
    smart: AiMagicIcon,
    rect: select ? CursorRectangleSelection01Icon : RectangularIcon,
    ellipse: CircleIcon,
    lasso: LassoTool01Icon,
    brush: BrushIcon,
    pen: Pen01Icon,
    arrow: ArrowUpRight01Icon,
    eraser: Eraser01Icon,
  }
  return (
    <>
      {shapes.map((s) => (
        <PanelButton
          key={s}
          className="kp-tool--annotate"
          pressed={shape === s}
          label={s === 'smart' ? t('studio.smart') : t(`pictures.${s}`)}
          shortcut={select && s === 'brush' ? '[  ]' : undefined}
          onClick={() => onShape(s)}
        >
          <PaneIcon icon={icons[s]} />
        </PanelButton>
      ))}
      {!select && shape !== 'eraser' && <Divider />}
      {!select && shape !== 'eraser' && (
        <div className="flex items-center gap-1.5 px-1">
          {NOTE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={t(`pictures.colors.${c}`)}
              aria-pressed={c === color}
              className={cn(
                'size-3.5 shrink-0 rounded-full ring-offset-2 ring-offset-card focus-ring hover:ring-1 hover:ring-border-strong',
                c === color && 'ring-1 ring-foreground',
              )}
              style={{ background: NOTE_COLOR_VAR[c] }}
              onClick={() => onColor(c)}
            />
          ))}
        </div>
      )}
      {(!select || shape === 'brush') && (
        <PictureRange
          label={t('pictures.width')}
          compact
          min={1}
          max={select || shape === 'eraser' ? 96 : 32}
          value={width}
          onChange={onWidth}
        />
      )}
    </>
  )
}
