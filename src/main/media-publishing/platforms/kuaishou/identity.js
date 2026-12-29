function profile() {
  const card = document.querySelector('.header-info-card')
  if (!card && location.pathname === '/profile' && document.querySelector('a.login'))
    return 'expired'
  const identity = card?.querySelector('.user-kwai-id')?.textContent?.trim()
  const name = card?.querySelector('.user-name')?.textContent?.trim()
  if (!identity || !name) return null
  return { identity, name, avatarUrl: card.querySelector('img.user-image')?.src }
}
