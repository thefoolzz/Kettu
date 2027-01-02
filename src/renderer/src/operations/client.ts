import { createContext } from 'react'
import { passwordLimits, type ModelProtocol } from '@shared/operations'

export const memberPage = /^\/(?:zh-CN\/)?(?:signin|account)\//.test(location.pathname)
export const passwordMinimum = memberPage ? passwordLimits.memberMin : passwordLimits.staffMin

export const DiscoverModels = createContext<
  ((channel: string, protocol: ModelProtocol) => Promise<{ models: string[] }>) | null
>(null)

export async function api<T>(path: string, token: string, body?: object): Promise<T> {
  const multipart = body instanceof FormData
  const response = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(body && !multipart ? { 'content-type': 'application/json' } : {}),
    },
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(190000),
    body: multipart ? body : body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw new Error('offline')
  })
  if (!response.ok) {
    const { error } = await response.json()
    throw new Error(typeof error === 'string' ? error : 'internal')
  }
  return response.json()
}

export function confirmedPassword(form: FormData) {
  const value = form.get('newPassword')
  if (typeof value !== 'string' || value !== form.get('confirmPassword'))
    throw new Error('passwordMismatch')
  return value
}
