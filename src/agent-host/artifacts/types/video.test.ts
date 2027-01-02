import { mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { changesLockedTrack, emptyVideo, parseVideo, type VideoProject } from '@shared/video'
import { videoProvider } from '../video-provider'
import { VideoLibrary } from '@shared/video-library'
import { ArtifactTypes } from './registry'

const main = {
  id: 'cut',
  shot: 'view',
  track: 'main' as const,
  start: 0,
  duration: 30,
  asset: 'lake',
}
const image = { id: 'lake', kind: 'image' as const, name: 'lake.png', path: 'images/lake.png' }
const video: VideoProject = { ...emptyVideo(), assets: [image], clips: [main] }

describe('video artifact guards', () => {
  it('limits built-in audio to catalog ids and bounds music automation', () => {
    const music = {
      id: 'bed',
      track: 'music',
      start: 0,
      duration: 600,
      sound: 'glass-relay',
      loop: true,
      duck: 25,
      recovery: 14,
      gain: 3,
      volumeOrigin: -60,
      volumePoints: [
        { frame: 0, volume: 65 },
        { frame: 30, volume: 40 },
      ],
    }
    const read = (fields: unknown) =>
      parseVideo(JSON.stringify({ ...video, clips: [main, { ...music, ...(fields as object) }] }))
    expect(read({}).clips[1]).toMatchObject(music)
    expect(
      read({
        track: 'sfx',
        sound: 'pop',
        duration: 8,
        loop: false,
        duck: undefined,
        recovery: undefined,
      }).clips[1].sound,
    ).toBe('pop')
    for (const fields of [
      { sound: '../../file' },
      { sound: 'pop' },
      { track: 'main' },
      { loop: false },
      { duck: 105 },
      { gain: -100 },
      { gain: 24 },
      { volumeOrigin: -5184001 },
      { recovery: -1 },
      { asset: 'lake' },
      { volumePoints: [{ frame: 0, volume: 120 }] },
      { volumePoints: [{ frame: 0, volume: 20, script: 1 }] },
      {
        volumePoints: [
          { frame: 2, volume: 40 },
          { frame: 1, volume: 0 },
        ],
      },
    ])
      expect(() => read(fields)).toThrow()
  })

  it('accepts ordered timeline markers and opaque clip groups only', () => {
    const read = (markers: unknown, group: unknown) =>
      parseVideo(JSON.stringify({ ...video, markers, clips: [{ ...main, group }] }))
    expect(read([3, 19], 'set-1').clips[0].group).toBe('set-1')
    for (const markers of [[-1], [1.5], [3, 3], [5, 1], ['3'], [5184001]])
      expect(() => read(markers, 'set-1')).toThrow()
    expect(() => read([], '../other')).toThrow()
  })

  it('checks persisted template scenes and their provenance without executing project content', () => {
    const scene = {
      kind: 'line',
      title: 'Reach',
      palette: 'ocean',
      rows: [{ label: 'Day', value: 12 }],
    }
    const template = { id: 'report', version: 1, slot: 1 }
    const read = (fields: object) =>
      parseVideo(
        JSON.stringify({
          ...video,
          clips: [{ ...main, asset: undefined, scene, template, ...fields }],
        }),
      )
    expect(read({}).clips[0].scene).toEqual(scene)
    expect(read({ template: { ...template, instance: 'run1' } }).clips[0].template?.instance).toBe(
      'run1',
    )
    expect(() => read({ template: { ...template, instance: '../other' } })).toThrow()
    expect(() => read({ scene: { ...scene, rows: [] } })).toThrow()
    expect(() => read({ scene: { ...scene, backdrop: 'url(x)' } })).toThrow()
    expect(() => read({ template: { ...template, script: 'x' } })).toThrow()
    expect(() => read({ template: { ...template, slot: -1 } })).toThrow()
  })
  it('accepts bounded visual layers, text styling and cubic curves without renderer code', () => {
    const read = (fields: object) =>
      parseVideo(JSON.stringify({ ...video, clips: [{ ...main, ...fields }] }))
    const enter = { kind: 'pop', frames: 10, strength: 60 }
    const effect = {
      kind: 'flare',
      from: 5,
      duration: 18,
      strength: 75,
      points: [{ frame: 5, strength: 20 }],
    }
    const point = { frame: 0, scale: 100, ease: [0.2, 0, 0.85, 1] }
    const data = {
      enter,
      cycle: { kind: 'sway' },
      exit: { kind: 'fade' },
      effects: [effect],
      grade: { shadows: 10, grain: 3 },
      keyframes: [point],
    }
    expect(read(data).clips[0]).toMatchObject(data)
    const text = {
      track: 'subtitle',
      shot: undefined,
      asset: undefined,
      text: 'On screen',
      translation: 'Title',
      reveal: 'karaoke',
      highlight: 'screen',
      accent: 'mint',
    }
    expect(read(text).clips[0]).toMatchObject({ translation: 'Title', reveal: 'karaoke' })
    for (const fields of [
      { enter: { ...enter, kind: 'unknown' } },
      { cycle: enter },
      { exit: { kind: 'fade', frames: 0 } },
      { enter: { ...enter, css: 'url(x)' } },
      { effects: [{ ...effect, kind: 'url(x)' }] },
      { effects: [{ ...effect, from: 1.1 }] },
      { effects: [{ ...effect, points: [{ frame: 2, strength: 101 }] }] },
      { effects: [{ ...effect, points: [...effect.points, ...effect.points] }] },
      { effects: Array(13).fill(effect) },
      { grade: { exposure: 101 } },
      { grade: { lut: 'file' } },
      { grade: { grain: -3 } },
      { translation: 'wrong track' },
      { ...text, accent: 'url(x)' },
      { ...text, reveal: 'html' },
      { keyframes: [{ ...point, ease: [-1, 0, 1, 0] }] },
      { keyframes: [{ ...point, ease: [0, 0.5, 1] }] },
    ])
      expect(() => read(fields)).toThrow()
  })

  it('bounds stored motion data and rejects executable or unordered animation fields', () => {
    const read = (fields: unknown) =>
      parseVideo(JSON.stringify({ ...video, clips: [{ ...main, ...(fields as object) }] }))
    const point = { frame: 0, scale: 110, ease: 'smooth' }
    expect(
      read({ keyframes: [point], transition: 'wipe', transitionFrames: 12 }).clips[0].keyframes,
    ).toEqual([point])
    const transition = {
      transition: 'whip',
      transitionDirection: 'down',
      transitionIntensity: 60,
      transitionEase: 'easeOut',
    }
    expect(read(transition).clips[0]).toMatchObject(transition)
    for (const fields of [
      { keyframes: [point, point] },
      { keyframes: [{ ...point, scale: 501 }] },
      { keyframes: [{ ...point, script: 'code' }] },
      { transition: 'unknown' },
      { transitionFrames: 0 },
      { transitionDirection: 'url(x)' },
      { transitionIntensity: 101 },
      { transitionEase: 'hold' },
      { track: 'overlay', transitionDirection: 'up' },
      { keyframeOrigin: 0.5 },
      { keyframes: Array.from({ length: 129 }, (_, frame) => ({ frame, scale: 110 })) },
      { motionWindow: { offset: 10, duration: 0 } },
      { motionWindow: { offset: 0, duration: 3, script: 'code' } },
      { fadeOutOffset: -1 },
    ])
      expect(() => read(fields)).toThrow()
  })

  it('checks the path, kind and signature of a short media file supplied with a video', () => {
    const types = new ArtifactTypes()
    const wav = Buffer.from('524946462400000057415645666d7420', 'hex')
    const mp4 = Buffer.from('000000186674797069736f6d00000200', 'hex')
    function check(path: string, kind: 'audio' | 'video', bytes: Buffer, frames = 30) {
      const track = kind === 'audio' ? 'voice' : 'main'
      types.check(
        { name: 'video', format: 1 },
        {
          paths: new Set(['video.json', path]),
          entry: JSON.stringify({
            ...video,
            clips: [{ ...main, track, shot: track === 'main' ? main.shot : undefined }],
            assets: [{ ...image, path, kind, frames, name: path }],
          }),
          changed: new Map([[path, bytes]]),
        },
      )
    }
    check('media/voice.wav', 'audio', wav)
    check('media/scene.mp4', 'video', mp4)
    expect(() => check('media/voice.wav', 'audio', mp4)).toThrow()
    expect(() => check('media/scene.mp4', 'video', wav)).toThrow()
    expect(() => check('media/scene.mp4', 'audio', mp4)).toThrow()
    expect(() => check('media/voice.wav', 'audio', wav, 29)).toThrow()
    for (const path of ['voice.wav', 'media/../voice.wav', 'images/voice.wav', 'media/voice.html'])
      expect(() => check(path, 'audio', wav)).toThrow()
    expect(() =>
      types.check(
        { name: 'document', format: 1 },
        {
          paths: new Set(['document.md', 'media/voice.wav']),
          entry: 'Document',
          changed: new Map([['media/voice.wav', wav]]),
        },
      ),
    ).toThrow()
  })
  it('offers only configured media destinations with a confirmed connection', () => {
    const configured = {
      id: 'test',
      name: 'Example',
      updatedAt: 10,
      kind: 'custom' as const,
      endpoints: { chat: 'https://api.example.test/v1' },
      authKind: 'bearer' as const,
      key: { set: true, last4: 'abcd' },
    }
    expect(videoProvider(configured)).toEqual({
      id: 'test',
      name: 'Example',
      origin: 'https://api.example.test',
      local: false,
      updatedAt: 10,
    })
    expect(videoProvider({ ...configured, disabled: true })).toBeNull()
    expect(
      videoProvider({ ...configured, key: { ...configured.key, unconfirmed: true } }),
    ).toBeNull()
    for (const chat of [
      'http://external.test/v1',
      'https://user@example.test/v1',
      'file:///local',
      'https://api.example.test/?access=1',
    ]) {
      expect(videoProvider({ ...configured, endpoints: { chat } })).toBeNull()
    }
    expect(
      videoProvider({
        ...configured,
        authKind: 'none',
        endpoints: { chat: 'http://127.0.0.1:7000/v1' },
      })?.local,
    ).toBe(true)
  })

  it('admits only bounded frame intervals, data fields and authorized source forms', () => {
    const read = (fields: Record<string, unknown>) =>
      parseVideo(JSON.stringify({ ...video, ...fields }))
    expect(read({})).toEqual(video)
    for (const path of [
      '../lake.png',
      '/a/b.png',
      'https://example.com/a.jpg',
      'images/../a.jpg',
      'images/film.svg',
    ])
      expect(() => read({ assets: [{ ...image, path }] })).toThrow()
    for (const fields of [
      { start: -1 },
      { duration: 0 },
      { start: 1.5 },
      { duration: 30 * 86400 + 1 },
      { url: 'file:///video' },
      { motion: 'script' },
      { id: '__proto__' },
      { asset: 'unknown' },
    ])
      expect(() => read({ clips: [{ ...main, ...fields }] })).toThrow()
    expect(() => read({ clips: [main, main] })).toThrow()
    expect(() =>
      read({
        clips: [{ ...main, trim: 1 }],
        assets: [{ ...image, path: undefined, kind: 'video', key: 'a'.repeat(32), frames: 30 }],
      }),
    ).toThrow()
  })
  it('stores only supported scene parameters and bounded source intervals', () => {
    const scene = {
      kind: 'bars',
      title: 'Counts',
      rows: [{ label: 'May', value: 50 }],
      palette: 'ocean',
    }
    const visual = { ...main, asset: undefined, scene }
    const read = (clip: unknown) => parseVideo(JSON.stringify({ ...video, clips: [clip] }))
    expect(read(visual).clips[0].scene).toEqual(scene)
    const illustrated = { ...scene, layout: 'split', photo: 'ridge' }
    expect(read({ ...visual, scene: illustrated }).clips[0].scene).toEqual(illustrated)
    const collage = {
      kind: 'kinetic',
      title: 'Travel',
      subtitle: 'By rail',
      palette: 'ember',
      layout: 'photoTear',
      photo: 'ridge',
      extraPhotos: ['lake', 'pines'],
    }
    expect(read({ ...visual, scene: collage }).clips[0].scene).toEqual(collage)
    for (const extraPhotos of [
      'lake',
      ['../lake'],
      ['lake', 'https://example.com/a'],
      ['sea', 'ridge', 'lake'],
    ])
      expect(() => read({ ...visual, scene: { ...collage, extraPhotos } })).toThrow()
    for (const change of [
      { kind: 'code' },
      { html: '<script>' },
      { palette: 'url(file:)' },
      { layout: '__proto__' },
      { photo: 'https://example.com/photo.webp' },
      { photo: '../lake' },
      { rows: [] },
      { rows: Array(9).fill(scene.rows[0]) },
      { rows: [{ label: 'A', value: -5 }] },
      { rows: [{ label: 'A', value: 5, url: 'x' }] },
      { title: 'x'.repeat(201) },
    ])
      expect(() => read({ ...visual, scene: { ...scene, ...change } })).toThrow()
    expect(() => read({ ...main, scene })).toThrow()
    expect(() => read({ ...main, sourceDuration: 15 })).toThrow()
    expect(() => read({ ...visual, track: 'title', shot: undefined })).toThrow()
    const timed = (sourceDuration: number) =>
      parseVideo(
        JSON.stringify({
          ...video,
          assets: [{ ...image, kind: 'video', path: 'media/lake.mp4', frames: 180 }],
          clips: [{ ...main, trim: 40, sourceDuration }],
        }),
      )
    expect(timed(55).clips[0].sourceDuration).toBe(55)
    for (const frames of [0, 7, 32.5, 121, 141]) expect(() => timed(frames)).toThrow()
  })

  it('requires a separate unlock before changing a track or the source of a locked shot', () => {
    const title = {
      id: 'caption',
      shot: 'view',
      track: 'title' as const,
      start: 0,
      duration: 30,
      text: 'First',
    }
    const prior = { ...video, clips: [main, title] }
    const locked: VideoProject = { ...prior, locked: ['main'] }
    expect(changesLockedTrack(locked, prior)).toBe(false)
    expect(
      changesLockedTrack(locked, { ...prior, clips: [main, { ...title, text: 'Second' }] }),
    ).toBe(false)
    expect(
      changesLockedTrack(locked, { ...prior, clips: [{ ...main, duration: 10 }, title] }),
    ).toBe(true)
    expect(
      changesLockedTrack(locked, { ...prior, assets: [{ ...image, path: 'images/sea.png' }] }),
    ).toBe(true)
    const shot = { ...prior, lockedShots: ['view'] }
    expect(changesLockedTrack(shot, { ...prior, clips: [main] })).toBe(true)
    expect(
      changesLockedTrack(shot, { ...prior, clips: [main, title, { ...title, id: 'more' }] }),
    ).toBe(true)
    expect(changesLockedTrack(shot, prior)).toBe(false)
  })
  it('persists track visibility and mirror edits while respecting track and shot locks', () => {
    const next = { ...video, hidden: ['voice', 'title'], clips: [{ ...main, flipX: true }] }
    expect(parseVideo(JSON.stringify(next))).toEqual(next)
    for (const hidden of [['voice', 'voice'], ['other'], 'music', [false]]) {
      expect(() => parseVideo(JSON.stringify({ ...video, hidden }))).toThrow()
    }
    expect(() =>
      parseVideo(JSON.stringify({ ...video, clips: [{ ...main, flipX: 'false' }] })),
    ).toThrow()
    const title = {
      id: 'label',
      track: 'title',
      start: 0,
      duration: 30,
      text: 'Label',
      flipX: true,
    }
    expect(() => parseVideo(JSON.stringify({ ...video, clips: [title] }))).toThrow()
    const hiddenMain: VideoProject = { ...video, hidden: ['main'] }
    expect(changesLockedTrack({ ...video, locked: ['main'] }, hiddenMain)).toBe(true)
    expect(changesLockedTrack({ ...video, lockedShots: ['view'] }, hiddenMain)).toBe(true)
    expect(changesLockedTrack({ ...video, locked: ['voice'] }, hiddenMain)).toBe(false)
  })
  it('keeps a managed original across moves, scopes access and retains its receipt on reimport', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'kettu-reel-')))
    const first = 'art_' + '0'.repeat(26),
      second = 'art_' + '1'.repeat(26)
    const bin = new VideoLibrary(root, 'alice')
    try {
      const path = join(root, 'lake.png'),
        moved = join(root, 'lake-2.png')
      await writeFile(path, 'not a picture')
      await expect(bin.importFile(first, path)).rejects.toThrow()
      await writeFile(path, Buffer.from('89504e470d0a1a0a0000', 'hex'))
      const item = await bin.importFile(first, path, 'receipt')
      await rename(path, moved)
      expect((await bin.resolve(first, item.key)).file).toBe(item.file)
      await expect(bin.resolve(second, item.key)).rejects.toThrow()
      await expect(new VideoLibrary(root, 'bob').reuse(first, item.key)).rejects.toThrow()
      await expect(bin.reuse(second, '../lake.png')).rejects.toThrow()
      expect((await bin.reuse(second, item.key)).file).toBe(item.file)
      await rename(item.file, join(root, 'missing-media'))
      const other = join(root, 'other.png')
      await writeFile(other, Buffer.from('89504e470d0a1a0a1111', 'hex'))
      await expect(bin.resolve(first, item.key)).rejects.toThrow()
      await expect(bin.relink(first, item.key, other)).rejects.toThrow()
      await expect(bin.resolve(first, item.key)).rejects.toThrow()
      await expect(bin.relink(first, item.key, moved)).resolves.toMatchObject({ key: item.key })
      await expect(bin.resolve(second, item.key)).resolves.toMatchObject({ key: item.key })
      const again = await bin.importFile(first, moved)
      expect(again.key).toBe(item.key)
      expect(again.receipt).toBe('receipt')
      expect(await bin.list()).toEqual([
        { key: item.key, name: 'lake.png', kind: 'image', receipt: 'receipt' },
      ])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
