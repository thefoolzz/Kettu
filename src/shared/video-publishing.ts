export const VIDEO_PLATFORMS = ['kuaishou', 'bilibili', 'wechat_channels'] as const
export type VideoPlatform = (typeof VIDEO_PLATFORMS)[number]

// Reserved for a future content adapter. These types grant no publishing capability.
export function isVideoPlatform(value: unknown): value is VideoPlatform {
  return VIDEO_PLATFORMS.some((platform) => platform === value)
}

export interface VideoTarget {
  platform: VideoPlatform
  accountId: string
  action: 'fill_editor' | 'publish'
}

export interface VideoText {
  title: string
  caption: string
  tags: string[]
}
