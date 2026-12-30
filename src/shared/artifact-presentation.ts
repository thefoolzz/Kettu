import type { Locale } from './locale'

export type PresentationTarget =
  | { kind: 'file'; file: string }
  | { kind: 'legacy'; group: number; index: number }
  | { kind: 'slide'; number: number }
  | { kind: 'diagram'; page: string }

export interface PresentSheet {
  key: string
  width: number
  height: number
  name: string
  group: string
  groupName: string
}

export interface PresentationPlan {
  version: number
  title: string
  start: string
  sheets: (PresentSheet & { target: PresentationTarget })[]
  reduceMotion: boolean
}

/** Only main supplies the origin. The player never receives the app bridge. */
export interface PresentationPage extends PresentationPlan {
  origin: string
  locale: Locale
}
