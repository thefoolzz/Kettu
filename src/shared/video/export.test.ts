import { describe, expect, it } from 'vitest'
import { emptyVideo } from '../video'
import { isPreviewTarget } from '../video-api'
import { exportSettings } from './export'

describe('video IPC', () => {
  it('limits proxy work to the saved asset and internal cache actions', () => {
    const target = { version: 3, asset: 'lake_1' }
    for (const proxy of ['half', 'quarter', 'clear', undefined])
      expect(isPreviewTarget({ ...target, proxy })).toBe(true)
    for (const patch of [
      { version: 0 },
      { version: 1.5 },
      { asset: '../movie' },
      { asset: '' },
      { proxy: 'remove' },
      { proxy: true },
      { proxy: 'clear', path: '/tmp/cache' },
    ]) {
      expect(isPreviewTarget({ ...target, ...patch })).toBe(false)
    }
  })
  const project = {
    ...emptyVideo(),
    clips: [{ id: 'a', shot: 'x', track: 'main' as const, start: 0, duration: 90 }],
  }
  const range = { format: 'mp4', resolution: 1080, fps: 60, quality: 'standard', from: 30, to: 90 }
  it('bounds local rendering to known formats and frames of a saved project', () => {
    expect(exportSettings(project, 'high')).toMatchObject({
      quality: 'high',
      format: 'mp4',
      from: 0,
      to: 90,
      fps: 30,
    })
    expect(exportSettings(project, range)).toEqual(range)
    for (const fps of [50, 90, 120]) {
      expect(exportSettings(project, { ...range, fps })).toEqual({ ...range, fps })
    }
    expect(exportSettings(project, { ...range, format: 'webm', bitrate: 12000 })).toMatchObject({
      format: 'webm',
      bitrate: 12000,
    })
    expect(
      exportSettings(project, { format: 'png', frame: 89, resolution: 2160, transparent: true }),
    ).toMatchObject({ frame: 89 })
    for (const patch of [
      { format: 'mp4.exe' },
      { resolution: 48000 },
      { fps: 31 },
      { fps: '60' },
      { quality: 'super' },
      { from: -1 },
      { from: 45.5 },
      { to: 91 },
      { from: 30, to: 30 },
      { to: 1 },
      { to: NaN },
      { from: Infinity },
      { bitrate: '2M' },
      { bitrate: 0 },
      { bitrate: 500000 },
      { output: '/tmp/unsafe.mp4' },
      { codec: 'h265' },
      { transparent: true },
      { frame: 0 },
      { ffmpegOverride: [] },
    ])
      expect(() => exportSettings(project, { ...range, ...patch })).toThrow()
    for (const settings of [
      null,
      [],
      false,
      '',
      {},
      undefined,
      { format: 'png', frame: 90, resolution: 720 },
      { format: 'png', frame: 0, resolution: 720, transparent: 1 },
    ])
      expect(() => exportSettings(project, settings)).toThrow()
    expect(() => exportSettings(emptyVideo(), 'standard')).toThrow()
  })
})
