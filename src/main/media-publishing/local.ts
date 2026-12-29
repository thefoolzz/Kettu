import type { MediaDelivery, MediaPlatform } from '@shared/media-publishing'
import { WebDeliveryDriver } from './web-driver'
import { accountAdapters } from './platforms'
import type { MediaProvider } from './service'
import type { Binding } from './store'
import { CreatorWindow, privateSession } from './window'

export class LocalMediaProvider implements MediaProvider<'local'> {
  readonly executor = 'local'
  private readonly dashboards = new Map<string, CreatorWindow>()
  readonly drivers = [new WebDeliveryDriver()]

  async login(platform: MediaPlatform, profile: string) {
    const window = new CreatorWindow(accountAdapters[platform], profile, () => {})
    try {
      return await window.login()
    } finally {
      window.close()
    }
  }

  async forget(profile: string) {
    this.dashboards.get(profile)?.close()
    for (const driver of this.drivers) driver.closeProfile(profile)
    const partition = privateSession(profile)
    await partition.closeAllConnections()
    await partition.clearStorageData()
    await partition.clearCache()
  }

  async open(account: Binding, row?: MediaDelivery) {
    const existing = this.dashboards.get(account.profile)
    if (existing?.show()) {
      if (!row) return this.checkDashboard(existing, account)
      return
    }
    const adapter = accountAdapters[account.platform]
    const window = new CreatorWindow(adapter, account.profile, () => {
      this.dashboards.delete(account.profile)
    })
    this.dashboards.set(account.profile, window)
    window.show()
    if (row) {
      void window.load(adapter.history).catch(() => window.close())
      return
    }
    try {
      await window.load()
    } catch {
      window.close()
      return
    }
    return this.checkDashboard(window, account)
  }

  private async checkDashboard(window: CreatorWindow, account: Binding) {
    const user = await window.dashboardIdentity()
    if (user === 'expired' || (user && user.identity !== account.identity)) {
      window.close()
      return 'expired' as const
    }
    return user ?? undefined
  }
}
