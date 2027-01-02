export const passwordLimits = { memberMin: 8, staffMin: 10, max: 256 } as const

// Wallets, model rates and provider costs use microyuan. Checkout prices use cents.
// Keep the existing grant and subscription increments when editing older plans.
export const ALLOWANCE_STEP = 13_000
export const textProtocols = ['messages', 'chat', 'responses'] as const
export type Protocol = (typeof textProtocols)[number]
export const modelProtocols = [
  ...textProtocols,
  'image',
  'speech',
  'transcription',
  'video',
] as const
export type ModelProtocol = (typeof modelProtocols)[number]
export type MediaProtocol = Exclude<ModelProtocol, Protocol>
export function isTextModel(protocol: ModelProtocol): protocol is Protocol {
  return textProtocols.some((kind) => kind === protocol)
}
export const mediaLimits = { image: 8, speech: 32000, transcription: 3600, video: 120 }
export const mediaUnits = {
  image: 'imagesUnit',
  speech: 'charactersUnit',
  transcription: 'audioSeconds',
  video: 'videoSeconds',
} as const
export type Product = 'monthly' | 'pack'
export type StaffRole = 'owner' | 'support' | 'finance' | 'operator' | 'auditor'
export type OrderState = 'pending' | 'paid' | 'fulfilled' | 'refunded' | 'cancelled'
export type RequestState = 'reserved' | 'settled' | 'released' | 'uncertain' | 'reversed'
export type Operation =
  | 'extend'
  | 'grant'
  | 'refund'
  | 'reverse'
  | 'release'
  | 'price'
  | 'product'
  | 'publishModel'
  | 'changeChannel'
export interface ProductVersion {
  sku: Product
  version: number
  cents: number
  points: number
  enabled: number
}
export interface ModelPreview {
  id: string
  name: string
  contextWindow: number | null
  unavailable?: 'provider'
}

export const MAX_RATE_MULTIPLIER = 100
export interface Rate {
  multiplier?: number
  model: string
  protocol: ModelProtocol
  version: number
  input: number
  output: number
  cached: number
  write: number
  costIn: number
  costOut: number
  costCached: number
  costWrite: number
  contextWindow?: number | null
  maxOutput: number
  budget: number
  premium: number
  enabled: number
  simulated: number
}
export type Procurement = Pick<Rate, 'costIn' | 'costOut' | 'costCached' | 'costWrite'>
export interface ModelRoute extends Procurement {
  imageCapabilities?: import('./generated-image').ImageCapabilities
  connected?: boolean
  channel: string
  upstream: string
}
export interface CatalogRate extends Rate {
  name?: string
  routes?: ModelRoute[]
}
export interface Upstream {
  id: string
  provider: string
  name: string
  protocols: ModelProtocol[]
  budget: number
  parallel: number
  version: number
  enabled: number
}
export interface ChannelStatus extends Upstream {
  baseUrl?: string | null
  used: number
  active: number
  calls: number
}
export interface MediaUsage {
  protocol: MediaProtocol
  quantity: number
  due: number | null
}
export interface Dispatch {
  channel: string
  upstream: string
  priority: number
  skipped: string
}
export interface Wallet {
  memberUntil: number
  cycleEnd: number
  monthly: number
  pack: number
  packAvailable: number
  spendPack: boolean
  bonus: number
  held: number
  available: number
}
export interface Member extends Wallet {
  id: string
  email: string
  locked: number
  created: number
}
export interface PaymentOrder {
  id: string
  user: string
  sku: Product
  version: number
  cents: number
  points: number
  state: OrderState
  transactionId: string | null
  created: number
  paid: number | null
  refunded: number | null
}
export interface CreditEntry {
  id: string
  user: string
  batch: string
  source: string
  ref: string
  event: 'issue' | 'hold' | 'spend' | 'release' | 'expire' | 'refund' | 'restore'
  delta: number
  reserved: number
  balance: number
  at: number
}
export interface Generation {
  id: string
  user: string
  model: string
  task: string
  version: number
  state: RequestState
  reserved: number
  charged: number
  input: number
  output: number
  cached: number
  writes: number
  reason: string
  at: number
  finished: number | null
  media?: MediaUsage
}
export interface MeteredGeneration extends Generation {
  dispatch?: Dispatch
  cost: number
  firstByte: number | null
}
export interface Review {
  id: string
  kind: Operation
  target: string
  payload: string
  reason: string
  maker: string
  reviewer: string | null
  feedback: string | null
  state: 'pending' | 'approved' | 'rejected'
  at: number
}
export interface AuditEvent {
  id: string
  actor: string
  action: string
  target: string
  detail: string
  at: number
}
export interface SessionView {
  id: string
  user: string
  device: string
  expires: number
  created: number
}
export interface Period {
  id: string
  user: string
  starts: number
  ends: number
  points: number
  issued: number
}
export interface Batch {
  id: string
  user: string
  kind: Product | 'bonus'
  source: string
  initial: number
  remaining: number
  held: number
  expires: number | null
}
export interface UserSnapshot {
  member: Member
  models: (Omit<Rate, keyof Procurement | 'budget'> & { name?: string; ready: boolean })[]
  products: ProductVersion[]
  orders: PaymentOrder[]
  entries: CreditEntry[]
  requests: Generation[]
  sessions: SessionView[]
  batches: Batch[]
  periods: Period[]
  notice: string
  testPayments: boolean
  asOf: number
}
export interface ChannelHealth {
  model: string
  requests: number
  successful: number
  failed: number
  uncertain: number
  cost: number
  costLimit: number
}
export interface Reconciliation {
  batchDrift: number
  holdDrift: number
  requestDrift: number
  orderDrift: number
  periodDrift: number
  pendingDelivery: number
  differences: number
}
export interface Report {
  users: number
  members: number
  pending: number
  unpaidCredits: number
  uncertain: number
  requests: number
  income: number
  refunds: number
  active: number
  at: number
}
export interface StaffData {
  videoAssets?: import('./video/catalog').VideoListing[]
  canConnect?: boolean
  actor: string
  role: StaffRole
  report: Report | Pick<Report, 'at' | 'pending'>
  health: ChannelHealth[]
  reconciliation: Reconciliation | null
  notice: string
  paymentsPaused: boolean
  testPayments: boolean
  users: Member[]
  orders: PaymentOrder[]
  requests: MeteredGeneration[]
  entries: CreditEntry[]
  sessions: SessionView[]
  periods: Period[]
  batches: Batch[]
  reviews: Review[]
  catalogReviews: {
    id: string
    kind: 'publishModel' | 'changeChannel' | 'price'
    target: string
    name: string | null
  }[]
  events: AuditEvent[]
  channels: ChannelStatus[]
  models: CatalogRate[]
  products: ProductVersion[]
  history: CatalogRate[]
  accounts: { id: string; role: StaffRole; enabled: number; temporary: number }[]
  more: boolean
}
