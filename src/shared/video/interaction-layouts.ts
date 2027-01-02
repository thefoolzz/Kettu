export const interactionLayouts = {
  uiBoard: { tone: 'paper', seconds: 1.9 },
  uiFlight: { tone: 'night', seconds: 1.95 },
  uiCheckout: { tone: 'paper', seconds: 1.7 },
  uiMixer: { tone: 'night', seconds: 1.55 },
  uiPeers: { tone: 'poster', seconds: 1.8 },
  uiTicket: { tone: 'paper', seconds: 1.85 },
  uiSearch: { tone: 'poster', seconds: 1.65 },
  uiCamera: { tone: 'night', seconds: 1.75 },
  uiMail: { tone: 'poster', seconds: 1.6 },
  uiTimer: { tone: 'night', seconds: 1.9 },
  uiSlides: { tone: 'paper', seconds: 1.8 },
  uiNodes: { tone: 'night', seconds: 1.8 },
  uiCalendar: { tone: 'paper', seconds: 1.85 },
  uiSplit: { tone: 'night', seconds: 1.65 },
  uiBank: { tone: 'night', seconds: 1.85 },
  uiFiles: { tone: 'poster', seconds: 1.75 },
  uiChat: { tone: 'paper', seconds: 1.65 },
  uiCode: { tone: 'night', seconds: 1.5 },
  uiCrop: { tone: 'night', seconds: 1.8 },
  uiRadio: { tone: 'poster', seconds: 1.6 },
  uiSwitch: { tone: 'poster', seconds: 1.6 },
  uiSign: { tone: 'paper', seconds: 1.9 },
  uiTheme: { tone: 'paper', seconds: 1.75 },
  uiDock: { tone: 'poster', seconds: 1.75 },
} as const

// Sampled from the bundled stills, so the picker needs no canvas access during export.
export const stillSwatches = {
  lake: ['#0a0c0c', '#2e453e', '#777a7a', '#a7b6c8', '#f1e8d9', '#d98d49'],
  ridge: ['#2e2e25', '#49492d', '#65714f', '#7790ad', '#eef4ea', '#f4b05d'],
  leaves: ['#010901', '#013301', '#0b3f10', '#167b07', '#2c9d0d', '#adcd8d'],
  linen: ['#34070b', '#9e4328', '#565b5f', '#b5b7c2', '#c9d1e8', '#f1ebd8'],
} as const
