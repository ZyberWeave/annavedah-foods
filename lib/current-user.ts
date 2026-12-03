import type { SavedAddress } from './saved-address'

export type CurrentUser = {
  id: number
  name: string
  email: string
  role: string
  avatarUrl: string | null
  phone: string | null
  savedAddress: SavedAddress | null
  createdAt: string
}

let currentRequest: Promise<CurrentUser | null> | undefined

export function getCurrentUser() {
  currentRequest ??= fetch('/api/auth/me', { cache: 'no-store' })
    .then(async (response) => {
      if (!response.ok) throw new Error('Unable to verify your session')
      const { user } = await response.json() as { user: CurrentUser | null }
      return user
    })
    .finally(() => {
      currentRequest = undefined
    })

  return currentRequest
}
