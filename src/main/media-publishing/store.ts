import { isMediaPlatform, type MediaAccount, type MediaDelivery } from '@shared/media-publishing'
import { isVideoPlatform, type VideoTarget } from '@shared/video-publishing'
import { readJsonFile, writeFileAtomic } from '../json-file'
import type { DriverKind } from './driver'
import { cachedAvatar } from './avatar'
import { closedEditor, interrupted, stages } from './lifecycle'
import { localArticle, mediaId, receiptFor, record, target } from './validation'

export interface Binding extends MediaAccount {
  profile: string
  identity: string
}

// Keep receipts from the video preview build readable, outside the active delivery queue.
type ArchivedVideo = Omit<MediaDelivery, 'platform' | 'action' | 'articleId' | 'version'> &
  VideoTarget & { title: string; videoHash: string; videoScope?: string }
export type ArticleDelivery = MediaDelivery & { driver: DriverKind; postHash?: string }
type StoredDelivery = ArticleDelivery | ArchivedVideo

interface StoredState {
  accounts: Binding[]
  deliveries: ArticleDelivery[]
}

export function displayText(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 256 || /\p{Cc}/u.test(value))
    throw new Error('Invalid media account')
  return value.trim()
}

function binding(value: unknown): Binding {
  if (
    !record(value) ||
    !isMediaPlatform(value.platform) ||
    (value.status !== 'connected' && value.status !== 'expired')
  )
    throw new Error('Invalid media account')
  return {
    id: mediaId(value.id),
    profile: mediaId(value.profile),
    identity: displayText(value.identity),
    name: displayText(value.name),
    avatar: cachedAvatar(value.avatar),
    platform: value.platform,
    status: value.status,
    ...(value.favorite === true && { favorite: true }),
  }
}

function destination(value: Record<string, unknown>) {
  if ('videoHash' in value) {
    if (
      !isVideoPlatform(value.platform) ||
      (value.action !== 'fill_editor' && value.action !== 'publish') ||
      typeof value.videoHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(value.videoHash) ||
      'articleId' in value ||
      'version' in value
    )
      throw new Error('Invalid video receipt')
    const scope = value.videoScope
    if (scope !== undefined && (typeof scope !== 'string' || !/^[a-f0-9]{64}$/.test(scope)))
      throw new Error('Invalid video scope')
    return {
      platform: value.platform,
      action: value.action as VideoTarget['action'],
      accountId: mediaId(value.accountId),
      title: displayText(value.title),
      videoHash: value.videoHash,
      videoScope: scope,
    }
  }
  if (
    typeof value.version !== 'number' ||
    !Number.isSafeInteger(value.version) ||
    value.version < 1
  )
    throw new Error('Invalid receipt')
  const driver = value.driver === undefined ? 'web' : value.driver
  if (driver !== 'web' && driver !== 'official_api' && driver !== 'cli')
    throw new Error('Invalid media driver')
  const hash = value.postHash
  if (hash !== undefined && (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)))
    throw new Error('Invalid post hash')
  return {
    driver: driver as DriverKind,
    ...(hash && { postHash: hash }),
    ...target(value),
    articleId: localArticle(value.articleId),
    version: value.version,
  }
}

function recover(value: unknown): StoredDelivery {
  if (
    !record(value) ||
    typeof value.createdAt !== 'number' ||
    !Number.isSafeInteger(value.createdAt)
  )
    throw new Error('Invalid receipt')
  const job = {
    ...destination(value),
    id: mediaId(value.id),
    reviewId: mediaId(value.reviewId),
    name: displayText(value.name),
    createdAt: value.createdAt,
  }
  const { result, stage } = value
  switch (result) {
    case 'running': {
      const step = stages[job.action].find((candidate) => candidate === stage)
      if (!step) throw new Error('Invalid publishing stage')
      return { ...job, ...interrupted(job.action, step) }
    }
    case 'draft_saved':
    case 'submitted': {
      const receipt = receiptFor(job.action, value)
      if (!receipt) throw new Error('Invalid media receipt')
      return { ...job, ...receipt }
    }
    case 'editor_ready':
      return { ...job, result: closedEditor(job.action) }
    case 'expired':
    case 'unavailable':
    case 'editor_failed':
    case 'invalid_content':
    case 'fill_failed':
    case 'cover_failed':
      return { ...job, result }
    case 'editor_closed':
    case 'unknown':
      return { ...job, result }
    default:
      throw new Error('Invalid delivery result')
  }
}

export class MediaStore {
  private state?: StoredState
  private archive: ArchivedVideo[] = []
  private pending = Promise.resolve()

  constructor(
    private readonly path: string,
    private readonly changed: () => void,
  ) {}

  private async read(): Promise<StoredState> {
    if (this.state) return this.state
    const file = await readJsonFile(this.path)
    if (file.kind === 'missing') return { accounts: [], deliveries: [] }
    if (
      file.kind !== 'ok' ||
      !record(file.value) ||
      !Array.isArray(file.value.accounts) ||
      !Array.isArray(file.value.deliveries)
    )
      throw new Error('Cannot read media history')
    const accounts = file.value.accounts.map(binding)
    if (
      new Set(accounts.map((a) => a.id)).size !== accounts.length ||
      new Set(accounts.map((a) => a.profile)).size !== accounts.length
    )
      throw new Error('Duplicate media profile')
    const rows = file.value.deliveries.map(recover)
    this.archive = rows.filter((row) => 'videoHash' in row)
    return { accounts, deliveries: rows.filter((row) => 'articleId' in row) }
  }

  // Check and commit under one queue, including requests from other windows. Expose only durable state.
  run<T>(task: (state: StoredState) => T | Promise<T>, write = false): Promise<T> {
    const run = this.pending.then(async () => {
      const current = (this.state ??= await this.read())
      const next = write ? structuredClone(current) : current
      const answer = await task(next)
      if (write) {
        await writeFileAtomic(
          this.path,
          JSON.stringify({ ...next, deliveries: [...next.deliveries, ...this.archive] }),
          0o600,
        )
        this.state = next
        this.changed()
      }
      return answer
    })
    this.pending = run.then(
      () => {},
      () => {},
    )
    return run
  }
}
