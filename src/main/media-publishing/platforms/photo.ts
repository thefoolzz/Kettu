import type { MediaPost } from '../source'
import fields from './photo-fields.js?raw'

export function photoEditor(editor: string): string {
  return `(tools) => (${editor})(tools, (options) => (${fields})(tools, options))`
}

export function validatePhoto(post: MediaPost) {
  return post.images.length > 0 && post.parts.every((part) => 'text' in part)
}
