import type { ReactNode } from 'react'
import { brandKeyForModelFamily, useBrandAssets } from '@renderer/components/providers/brand-icons'

export function ModelIcon({ model, fallback }: { model: string; fallback?: ReactNode }) {
  const key = brandKeyForModelFamily(model)
  const assets = useBrandAssets(!!key)
  const icon = key && assets?.[key]
  if (!key) return fallback ?? null
  if (icon && icon.kind === 'img')
    return <img alt="" className="size-5 shrink-0 object-contain" src={icon.src} />
  return (
    <span
      aria-hidden
      className="inline-flex size-5 shrink-0 items-center [&_svg]:size-full"
      dangerouslySetInnerHTML={{ __html: icon ? icon.svg : '' }}
    />
  )
}
