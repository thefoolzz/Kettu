import { useEffect, useState } from 'react'
import { useCloudOff } from '@renderer/lib/cloud'
import { useAccountStore } from '@renderer/stores/account'
import type { VideoApi, ResourceCatalog } from '@shared/video-api'
import type { VideoResource } from '@shared/video/catalog'

const empty: VideoResource[] = []
const unavailable: ResourceCatalog = { resources: empty, source: 'unavailable' }

export function useVideoCatalog(api: VideoApi | undefined, editing: boolean) {
  const account = useAccountStore((s) =>
    s.status?.state === 'signed-in' ? s.status.account.id : null,
  )
  const cloudOff = useCloudOff()
  const enabled = !!api?.catalog && editing
  const [snapshot, setSnapshot] = useState<{
    account: string | null
    cloudOff: boolean
    result: ResourceCatalog
  }>()
  const [busy, setBusy] = useState(false)
  const [refresh, request] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let active = true
    let loading = false
    let timer: ReturnType<typeof setTimeout>
    async function read(force: boolean) {
      if (loading || !api) return
      loading = true
      setBusy(true)
      const result = await api.catalog(force).catch(() => unavailable)
      if (!active) return
      loading = false
      setBusy(false)
      setSnapshot({ account, cloudOff, result })
      clearTimeout(timer)
      if (result.memberUntil && result.memberUntil > Date.now()) {
        timer = setTimeout(
          () => void read(false),
          Math.min(result.memberUntil - Date.now() + 1, 2147483647),
        )
      }
    }
    const onFocus = () => void read(false)
    const onOnline = () => void read(true)
    void read(refresh > 0)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)
    return () => {
      active = false
      clearTimeout(timer)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
    }
  }, [account, api, enabled, cloudOff, refresh])
  const current = snapshot?.account === account && snapshot.cloudOff === cloudOff
  const result = enabled ? (current ? snapshot.result : undefined) : unavailable
  return {
    catalog: result?.resources ?? empty,
    catalogStatus: result?.source ?? ('loading' as const),
    refreshing: enabled && busy,
    refreshCatalog: enabled && !cloudOff ? () => request((n) => n + 1) : undefined,
  }
}
