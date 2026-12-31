import { ARTIFACT_ENTRY, ARTIFACT_PATH_CHARS, VERSION_FILES } from '@shared/artifact-files'
import { CANVAS_FILE } from '@shared/canvas-doc'

export const SOURCE_CHARS = 4_096
export type Schema = Record<string, unknown>

interface ObjectSchema {
  [key: string]: unknown
  type: 'object'
  properties: Record<string, Schema>
  required: string[]
}

export function object(properties: Record<string, Schema>, required: string[] = []): ObjectSchema {
  return { type: 'object', properties, required, additionalProperties: false }
}

export const PATH: Schema = {
  type: 'string',
  minLength: 1,
  maxLength: ARTIFACT_PATH_CHARS,
  description: 'Relative artifact path.',
}
export const OPTIONAL_PATH: Schema = {
  type: 'string',
  maxLength: ARTIFACT_PATH_CHARS,
}

function fileItems(update: boolean): Schema {
  return object(
    {
      path: PATH,
      content: {
        type: 'string',
        description: update
          ? 'UTF-8 text, at most 5 MiB; omit with source or remove.'
          : 'UTF-8, up to 5 MiB.',
      },
      source: {
        type: 'string',
        maxLength: SOURCE_CHARS,
        description: update
          ? 'Working-directory file path, at most 20 MiB (images, fonts, large files); omit with content or remove.'
          : 'Working-directory path, up to 20 MiB.',
      },
      ...(update ? { remove: { type: 'boolean', description: 'true removes the file.' } } : {}),
    },
    ['path'],
  )
}

export function filesSchema(mode: 'create' | 'update' | 'typed'): Schema {
  const update = mode === 'update'
  return {
    type: 'array',
    maxItems: VERSION_FILES,
    items: fileItems(update),
    description:
      mode === 'update'
        ? 'Files to add, replace or remove, each with one of content, source or remove.'
        : mode === 'typed'
          ? 'document.md, article.json, slides.json, workbook.json, diagram.json, .mmd or video.json, plus images/ and (for video) media/. Use source for binary.'
          : `content or source: ${ARTIFACT_ENTRY} (unless html), or ${CANVAS_FILE} + pages.`,
  }
}

export const FILE_LIST: Schema = {
  type: 'array',
  items: object(
    {
      path: PATH,
      size: { type: 'integer', description: 'Bytes.' },
      type: { type: 'string', description: 'The type it is served with.' },
    },
    ['path', 'size', 'type'],
  ),
}
