async function profile() {
  // The creator center loads its signed-in header from a separate Bilibili origin.
  const response = await fetch('https://api.bilibili.com/x/web-interface/nav', {
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) return null
  const { code, data } = await response.json()
  if (code === -101 || data?.isLogin === false) return 'expired'
  if (code !== 0 || data?.isLogin !== true || !Number.isSafeInteger(data.mid) || data.mid <= 0)
    return null
  return { identity: 'mid.' + data.mid, name: data.uname, avatarUrl: data.face }
}
