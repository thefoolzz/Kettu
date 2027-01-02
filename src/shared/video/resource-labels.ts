import en from '../locales/en/video-resources.json'
import zh from '../locales/zh-CN/video-resources.json'

/** Scene and sound ids have the same display names in the chat, editor and tool catalog. */
export function videoLabels(language: string): typeof en {
  return language.startsWith('zh') ? zh : en
}
