export function normalizeInstagramPermalink(value: unknown): string | null {
  if (typeof value !== 'string') return null

  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.port || !['instagram.com', 'www.instagram.com'].includes(url.hostname)) {
      return null
    }
    const match = /^\/(p|reels?|tv)\/([A-Za-z0-9_-]+)(?:\/embed(?:\/captioned)?)?\/?$/.exec(url.pathname)
    if (!match) return null

    const [, type, shortcode] = match
    return `https://www.instagram.com/${type === 'reels' ? 'reel' : type}/${shortcode}/`
  } catch {
    return null
  }
}
