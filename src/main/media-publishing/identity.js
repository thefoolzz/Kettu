// Return only a public profile. Authentication stays in the creator site's own browser partition.
async function readCreator(origin, getIdentity) {
  if (location.origin !== origin) return null
  return getIdentity(async (path, parse) => {
    const response = await fetch(path, {
      cache: 'no-store',
      mode: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    if (response.status === 401) return 'expired'
    return response.ok ? parse(await response.json()) : null
  })
}
