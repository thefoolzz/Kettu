import { useEffect, useMemo, useState } from 'react'
import type { ModelPreview } from '@shared/operations'
import { MAIN_MODELS } from '@renderer/features/session/composer/model-list'
import { loadHostModelProviders } from '@renderer/stores/agent-providers'
import { useAccountStore } from '@renderer/stores/account'
import { providerPickerRow } from './provider-menu-rows'

/** Public rows can start sign-in but must never be saved as session model choices. */
export function useBundledModels(active: boolean, focusRail: () => void) {
  const signedIn = useAccountStore((s) => active && s.status?.state === 'signed-in')
  const [attempt, setAttempt] = useState(0)
  const [catalog, setCatalog] = useState<ModelPreview[] | 'error' | null>(null)
  useEffect(() => {
    if (!active) return
    let cancelled = false
    async function load() {
      const models = await window.kettu.account.models()
      if (signedIn && !cancelled) await loadHostModelProviders(null, { force: true })
      return models
    }
    void load().then(
      (models) => {
        if (!cancelled) setCatalog(models)
      },
      () => {
        if (!cancelled) setCatalog('error')
      },
    )
    return () => {
      cancelled = true
      setCatalog(null)
    }
  }, [active, attempt, signedIn])

  const rows = useMemo(() => {
    if (signedIn || !Array.isArray(catalog)) return null
    const all = catalog.map((model) => providerPickerRow(model))
    return { direct: all.slice(0, MAIN_MODELS), more: all.slice(MAIN_MODELS) }
  }, [catalog, signedIn])

  if (!active) return null
  const providerMissing =
    Array.isArray(catalog) && catalog.some((m) => m.unavailable === 'provider')
  return {
    loading: catalog === null,
    message:
      catalog === 'error' ? 'catalogFailed' : providerMissing ? 'catalogProvider' : 'catalogEmpty',
    retry: () => {
      // Keep keyboard focus in the picker when the retry button unmounts.
      focusRail()
      setAttempt((value) => value + 1)
    },
    direct: rows?.direct ?? [],
    more: rows?.more ?? [],
    signedIn,
  } as const
}
