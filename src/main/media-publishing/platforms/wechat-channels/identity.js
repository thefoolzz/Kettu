function profile() {
  const card = document.querySelector('.finder-card.finder-info')
  if (!card && location.pathname === '/login.html') return 'expired'
  const id = card?.querySelector('.finder-uniq-id')
  const identity = id?.getAttribute('data-clipboard-text') || id?.textContent?.trim()
  const name = card?.querySelector('.finder-nickname')?.textContent?.trim()
  if (!identity || !name) return null
  return { identity, name, avatarUrl: card.querySelector('img.avatar')?.src }
}
