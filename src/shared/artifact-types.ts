// Artifact types: what Kettu shows with a viewer of its own, the content an artifact made from one
// holds, and the page served in place of its entry, alike for the host and the clients.

import { ARTIFACT_RESERVED } from './artifact-files'
import type { Locale } from './locale'

export type ArtifactMode = 'view' | 'comment' | 'edit'

interface ArtifactDefinition {
  entry: string
  /** Keep a viewer for each readable format. The highest is the format new writes use. */
  viewers: Readonly<Record<number, string>>
  exports: readonly ArtifactExportFormat[]
  modes: readonly ArtifactMode[]
}

const EDITABLE = ['view', 'comment', 'edit'] as const

/** Format and viewer contracts only. The host and renderer register their own implementations. */
export const ARTIFACT_DEFINITIONS = {
  document: {
    entry: 'document.md',
    viewers: { 1: 'document' },
    exports: ['docx', 'pdf', 'md'],
    modes: EDITABLE,
  },
  slides: {
    entry: 'slides.json',
    viewers: { 1: 'slides' },
    exports: ['pptx', 'pdf'],
    modes: EDITABLE,
  },
  sheet: {
    entry: 'workbook.json',
    viewers: { 1: 'sheet' },
    exports: ['xlsx', 'csv', 'pdf'],
    modes: EDITABLE,
  },
  diagram: {
    entry: 'diagram.json',
    viewers: { 1: 'diagram' },
    exports: ['png', 'svg', 'mmd'],
    modes: EDITABLE,
  },
  video: { entry: 'video.json', viewers: { 1: 'video' }, exports: [], modes: ['view', 'edit'] },
  article: { entry: 'article.json', viewers: { 1: 'article' }, exports: [], modes: EDITABLE },
} as const satisfies Record<string, ArtifactDefinition>

export type ArtifactTypeName = keyof typeof ARTIFACT_DEFINITIONS
export const ARTIFACT_TYPES = Object.keys(ARTIFACT_DEFINITIONS) as readonly ArtifactTypeName[]

/** All user-facing kinds, including the two HTML-based formats. */
export type ArtifactKind = ArtifactTypeName | 'web' | 'canvas'
export const ARTIFACT_KINDS: readonly ArtifactKind[] = [...ARTIFACT_TYPES, 'web', 'canvas']

/** Videos open directly from the conversation that produced them. */
export const ASK_ARTIFACT_KINDS = ARTIFACT_KINDS.filter((kind) => kind !== 'video')
export type AskArtifactKind = (typeof ASK_ARTIFACT_KINDS)[number]

function byType<T>(
  select: (definition: ArtifactDefinition) => T,
): Readonly<Record<ArtifactTypeName, T>> {
  return Object.fromEntries(
    ARTIFACT_TYPES.map((name) => [name, select(ARTIFACT_DEFINITIONS[name])]),
  ) as Record<ArtifactTypeName, T>
}

export const VIEWER_ENTRIES = byType((type) => type.viewers)
export const CURRENT_FORMATS = byType((type) => Math.max(...Object.keys(type.viewers).map(Number)))
export const CONTENT_ENTRIES = byType((type) => type.entry)
export const EXPORT_FORMATS = byType((type) => type.exports)
export const ARTIFACT_MODES = byType((type) => type.modes)

export function isArtifactTypeName(value: unknown): value is ArtifactTypeName {
  return (ARTIFACT_TYPES as readonly unknown[]).includes(value)
}

/**
 * A version asked for, the latest without one, by a caller with viewers for `types`: a device is
 * given an artifact of any other type as a plain page.
 */
export interface ArtifactOf {
  id: string
  version?: number
  types?: string[]
}

/** A version's type and the version of the type's content format it was written in. */
export interface ArtifactTypeInfo {
  name: ArtifactTypeName
  format: number
}

/** Where the types keep their pictures. */
export const IMAGES_FOLDER = 'images/'

/** What a type exports to; each is one file, except Markdown with pictures, a folder. */
export type ArtifactExportFormat =
  'docx' | 'md' | 'pptx' | 'xlsx' | 'csv' | 'pdf' | 'png' | 'svg' | 'mmd'

export const EXPORT_EXTENSIONS: Readonly<Record<ArtifactExportFormat, string>> = {
  docx: 'docx',
  md: 'md',
  pptx: 'pptx',
  xlsx: 'xlsx',
  csv: 'csv',
  pdf: 'pdf',
  png: 'png',
  svg: 'svg',
  mmd: 'mmd',
}

export const EXPORT_TYPES: Readonly<Record<ArtifactExportFormat, string>> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  md: 'text/markdown',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  pdf: 'application/pdf',
  png: 'image/png',
  svg: 'image/svg+xml',
  mmd: 'text/vnd.mermaid',
}

export function isExportFormat(
  type: ArtifactTypeName,
  value: unknown,
): value is ArtifactExportFormat {
  return (EXPORT_FORMATS[type] as readonly unknown[] | undefined)?.includes(value) ?? false
}

/** A file an export makes: its path in the folder it is saved to, or its name alone. */
export interface ExportedFile {
  path: string
  bytes: Uint8Array
}

/** The viewers' built files, on every typed artifact's origin. */
export const VIEWER_PREFIX = `${ARTIFACT_RESERVED}/viewer/`

/** The entry's "page" query is reserved for numeric legacy canvas positions. */
export const DIAGRAM_PAGE_PARAM = 'diagramPage'

/** How a viewer page shows: as the user sees it, on a card's thumbnail, or every page to print. */
export type ViewerView = 'normal' | 'thumbnail' | 'print'

/** What the served page tells its viewer, in its `kettu-viewer` script element. */
export interface ViewerConfig {
  type: ArtifactTypeName
  format: number
  /** The version the page shows. */
  version: number
  entry: string
  locale: Locale
}

export const VIEWER_CONFIG_ID = 'kettu-viewer'

/**
 * The page served in place of a typed artifact's entry: the viewer of its format, loaded from
 * `base`, the way back to the origin's root from the page, so it works under a version's path and
 * under a web client frame's folder alike. Null for a format this build has no viewer for. Every
 * value in it is a checked name or number.
 */
export function viewerPage(
  type: ArtifactTypeInfo,
  version: number,
  locale: Locale,
  base: string,
): string | null {
  const name = VIEWER_ENTRIES[type.name]?.[type.format]
  if (!name || !/^(?:\.\.\/)*$/.test(base)) return null
  const config: ViewerConfig = {
    type: type.name,
    format: type.format,
    version,
    entry: CONTENT_ENTRIES[type.name],
    locale,
  }
  const asset = `${base}${VIEWER_PREFIX}${name}`
  return (
    `<!doctype html><html lang="${locale}"><head><meta charset="utf-8">` +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<link rel="stylesheet" href="${asset}.css">` +
    `<script type="application/json" id="${VIEWER_CONFIG_ID}">${JSON.stringify(config)}</script>` +
    `<script type="module" src="${asset}.js"></script>` +
    '</head><body><div id="root"></div></body></html>'
  )
}

/** The way back to the origin's root from the entry page of a version, or of the latest. */
export function viewerBase(version: number | null): string {
  // The entry of a version lies under `_kettu/v/<n>/`.
  return version === null ? '' : '../../../'
}
