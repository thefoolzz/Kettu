import { describe, expect, it } from 'vitest'
import {
  ATTACHED_ARTIFACT_HEADERS,
  SELECTED_IMAGES_HEADER,
  splitPrompt,
  startsWithCommand,
  stripSelectedImagesBlock,
} from './prompt-blocks'

describe('splitPrompt', () => {
  it('keeps the command and what the user added from elsewhere apart from their own words', () => {
    const block = `\n\n${ATTACHED_ARTIFACT_HEADERS.one}\n- "Plan" (art_1)`
    expect(splitPrompt(`/review look at this${block}`)).toEqual({
      command: '/review ',
      text: 'look at this',
      blocks: block,
    })
    // A header the user only quotes in a line of theirs is their own text.
    expect(splitPrompt(`They wrote "${ATTACHED_ARTIFACT_HEADERS.one}"`).blocks).toBe('')
  })

  it('gives the whole message back when it is joined again', () => {
    for (const prompt of [
      '',
      ' ',
      'hi ',
      '/a /b  c \n',
      `x\n\n${ATTACHED_ARTIFACT_HEADERS.many}`,
    ]) {
      const { command, text, blocks } = splitPrompt(prompt)
      expect(command + text + blocks).toBe(prompt)
    }
  })

  it('takes a path for no command', () => {
    expect(startsWithCommand('/tmp/a is full')).toBe(false)
    expect(startsWithCommand('  /clear')).toBe(true)
  })

  it('hides only a complete selected-image data block from the visible prompt', () => {
    const mark = 'kettu-data-0123456789abcdef'
    const block = `${SELECTED_IMAGES_HEADER}\n${mark}\n- "photo.png"\n${mark}`
    expect(stripSelectedImagesBlock(`Erase this item.\n\n${block}`)).toBe('Erase this item.')
    expect(stripSelectedImagesBlock(`The label is "${SELECTED_IMAGES_HEADER}"`)).toBe(
      `The label is "${SELECTED_IMAGES_HEADER}"`,
    )
  })
})
