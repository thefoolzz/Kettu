import { expect, it } from 'vitest'
import { parsePresentation } from './presentation-plan'

const frame = {
  key: 'one',
  width: 900,
  height: 600,
  name: 'Page',
  group: 'first',
  groupName: 'First',
  target: { kind: 'file', file: 'details.html' },
}
const request = { version: 2, title: 'Preview', start: 'one', sheets: [frame], reduceMotion: true }

it('accepts only bounded presentation requests and local page targets', () => {
  expect(parsePresentation(request)).toEqual(request)
  for (const value of [
    null,
    {},
    { ...request, version: 0 },
    { ...request, start: 'gone' },
    { ...request, sheets: [] },
    { ...request, sheets: [frame, frame] },
    { ...request, sheets: [{ ...frame, width: Infinity }] },
  ]) {
    expect(() => parsePresentation(value)).toThrow()
  }
  for (const target of [
    { kind: 'url', url: 'https://example.test/' },
    { kind: 'file', file: '../frame.html' },
    { kind: 'file', file: 'images/cat.jpg' },
    { kind: 'file', file: '_kettu/viewer/private.html' },
    { kind: 'slide', number: 0 },
    { kind: 'diagram', page: null },
    { kind: 'legacy', group: -1, index: 1 },
  ])
    expect(() => parsePresentation({ ...request, sheets: [{ ...frame, target }] })).toThrow()
})
