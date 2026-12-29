import { useEffect, useState } from 'react'
import {
  articleChannels,
  parseArticle,
  type ArticleChannelName,
  type ArticleDocument,
} from '@shared/article'
import { CONTENT_ENTRIES } from '@shared/artifact-types'
import { host } from '@renderer/lib/host'

export interface ArticleContent {
  id: string
  version: number
  article: ArticleDocument
  channels: ArticleChannelName[]
}

export function useArticle(id: string, version: number | null, reloads: number) {
  const [read, setRead] = useState<ArticleContent | null>(null)
  useEffect(() => {
    if (version === null) return
    let live = true
    void host('artifacts.file', { id, version, path: CONTENT_ENTRIES.article })
      .then(({ bytes }) => {
        if (!live) return
        const parsed = parseArticle(new TextDecoder().decode(bytes))
        if ('article' in parsed)
          setRead({
            id,
            version,
            article: parsed.article,
            channels: articleChannels(parsed.article),
          })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [id, version, reloads])
  return read?.id === id && read.version === version ? read : null
}
