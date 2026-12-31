// Group order is shared by the resource browser and the agent catalog.
export const TRANSITION_GROUPS = {
  basic: ['dissolve', 'dipBlack', 'dipWhite', 'softWipe'],
  zoom: ['zoomIn', 'zoomOut', 'punch', 'pullBack'],
  travel: ['slide', 'pushSlide', 'uncover', 'parallax'],
  focus: ['blur', 'focusPull', 'speedBlur'],
  camera: ['whip', 'spin', 'tilt', 'roll'],
  light: ['flash', 'lightLeak', 'glowSweep', 'expose'],
  digital: ['glitch', 'chroma', 'scan', 'blinds'],
  mask: ['iris', 'wipe', 'diamond', 'splitOpen', 'diagonal'],
} as const
export type TransitionGroup = keyof typeof TRANSITION_GROUPS
export type TransitionKind = (typeof TRANSITION_GROUPS)[TransitionGroup][number]
export const TRANSITIONS = ['none', ...Object.values(TRANSITION_GROUPS).flat()] as const
export const DIRECTIONS = ['left', 'right', 'up', 'down'] as const
export const TRANSITION_EASES = ['smooth', 'linear', 'easeIn', 'easeOut'] as const
export interface TransitionFields {
  transition: TransitionKind | 'none'
  transitionFrames?: number
  transitionDirection?: (typeof DIRECTIONS)[number]
  transitionEase?: (typeof TRANSITION_EASES)[number]
  transitionIntensity?: number
}
export const TRANSITION_KEYS = [
  'transition',
  'transitionFrames',
  'transitionDirection',
  'transitionEase',
  'transitionIntensity',
] as const satisfies readonly (keyof TransitionFields)[]

export function directional(kind: TransitionKind) {
  return [
    'wipe',
    'slide',
    'softWipe',
    'pushSlide',
    'uncover',
    'parallax',
    'speedBlur',
    'whip',
    'tilt',
    'roll',
    'lightLeak',
    'glowSweep',
    'scan',
    'blinds',
    'diagonal',
  ].includes(kind)
}
export function adjustable(kind: TransitionKind) {
  return ![
    'dissolve',
    'slide',
    'pushSlide',
    'uncover',
    'wipe',
    'iris',
    'diamond',
    'splitOpen',
  ].includes(kind)
}
export function defaultDirection(kind: TransitionKind) {
  return kind === 'wipe' || kind === 'softWipe' || kind === 'diagonal' ? 'right' : 'left'
}
export function isTransition(value: unknown): value is TransitionFields['transition'] {
  return TRANSITIONS.some((kind) => kind === value)
}
