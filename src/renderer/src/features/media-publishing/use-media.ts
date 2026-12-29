import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  MediaAccount,
  MediaDelivery,
  MediaLogin,
  MediaPublishingApi,
} from '@shared/media-publishing'

export type ListedAccount = MediaAccount & { label: string }

const MIN_CODE_LENGTH = 4

// Use the local account id, never the platform identity. Derive labels before filtering so
// searching, starring or reordering an account cannot change the code on its confirmation.
export function accountLabels(accounts: MediaAccount[]) {
  const codes = new Map<string, string>()
  const groups = Map.groupBy(
    accounts,
    (a) => a.platform + ':' + a.name.normalize('NFKC').toLowerCase(),
  )
  for (const group of groups.values()) {
    if (group.length < 2) continue
    let size = MIN_CODE_LENGTH
    while (
      size < group[0]!.id.length &&
      new Set(group.map((a) => a.id.slice(0, size))).size < group.length
    )
      size++
    for (const { id } of group) codes.set(id, id.slice(0, size))
  }
  return (id: string, name: string) => {
    const code = codes.get(id)
    return code ? '#' + code + ' · ' + name : name
  }
}

interface MediaData {
  accounts: ListedAccount[]
  history: MediaDelivery[]
}

export function useMedia(articleId?: string) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'publishing' })
  const [data, setData] = useState<MediaData | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const api = window.kettu.publishing
  useEffect(() => {
    let request = 0
    const load = async () => {
      const read = ++request
      try {
        if (!api) throw new Error('Desktop only')
        const [accounts, history] = await Promise.all([
          api.accounts(),
          articleId ? api.history(articleId) : [],
        ])
        if (read !== request) return
        const label = accountLabels(accounts)
        setData({
          accounts: accounts.map((a) => ({ ...a, label: label(a.id, a.name) })),
          history: history.map((row) => ({ ...row, name: label(row.accountId, row.name) })),
        })
        setFailed(false)
      } catch {
        if (read === request) setFailed(true)
      }
    }
    void load()
    const unsubscribe = api?.onChanged(() => void load())
    return () => {
      request++
      unsubscribe?.()
    }
  }, [api, articleId, attempt])
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const run = async (action: (api: MediaPublishingApi) => Promise<unknown>) => {
    if (!api || busy) return
    setBusy(true)
    setMessage('')
    try {
      await action(api)
    } catch {
      setMessage(t('error'))
    } finally {
      setBusy(false)
    }
  }
  const login = (request: MediaLogin, select?: (account: MediaAccount) => void) =>
    run(async (api) => {
      setMessage(t('connecting'))
      const result = await api.login(request)
      if ('account' in result) {
        select?.(result.account)
        setMessage(result.state === 'existing' ? t('existing') : '')
      } else setMessage(result.state === 'cancelled' ? '' : t(result.state))
    })
  return { data, failed, retry, busy, message, setMessage, login, run }
}
