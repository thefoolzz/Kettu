// The page only names blocks. The window gets their words from the checked version and owns
// comments, agent requests and navigation.
import { THREADS_PER_ARTIFACT } from '../artifact-comments'
import type { RUNTIME_VERSION } from '../artifact-capabilities'
import { isArticleId, isArticleChannel, type ArticleChannelName } from '../article'

export const ARTICLE_REPORT_EVENT = 'kettu:article'

export interface ArticleState {
  mode: 'view' | 'comment' | 'edit'
  preview: ArticleChannelName | null
  covers: boolean
  resume: string | null
  pins: { id: string; n: number }[]
  changed: string[]
  sourceChanged?: string[]
  writing: string | null
  active: string | null
  target: { seq: number; id: string | null } | null
}

export interface ArticleDrive {
  v: typeof RUNTIME_VERSION
  kind: 'select-article'
  channel: string
  state: ArticleState
}

export type ArticleReport =
  | { t: 'here'; id: string | null; top: number; height: number }
  | { t: 'sight'; id: string; sight: 'in' | 'above' | 'below' | 'away' }
  | { t: 'preview'; name: ArticleChannelName | null }
  | { t: 'comment'; id: string; n?: number }
  | { t: 'landed'; seq: number }

export function parseArticleReport(value: unknown): ArticleReport | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { t, id, n, name, seq, top, height, sight } = value as Record<string, unknown>
  if (t === 'preview' && (name === null || isArticleChannel(name))) return { t, name }
  if (
    t === 'sight' &&
    isArticleId(id) &&
    (sight === 'in' || sight === 'above' || sight === 'below' || sight === 'away')
  )
    return { t, id, sight }
  if (t === 'landed' && typeof seq === 'number' && Number.isSafeInteger(seq)) return { t, seq }
  if (t === 'comment' && isArticleId(id)) {
    if (n === undefined) return { t, id }
    if (typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= THREADS_PER_ARTIFACT)
      return { t, id, n }
  }
  if (
    t === 'here' &&
    (id === null || isArticleId(id)) &&
    typeof top === 'number' &&
    Math.abs(top) <= 10_000_000 &&
    typeof height === 'number' &&
    height >= 0 &&
    height <= 10_000_000
  )
    return { t, id, top, height }
  return null
}
