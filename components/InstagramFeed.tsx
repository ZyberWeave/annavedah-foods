'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import Script from 'next/script'
import { Instagram, ChevronLeft, ChevronRight } from 'lucide-react'
import { normalizeInstagramPermalink } from '@/lib/instagram'

declare global {
  interface Window {
    instgrm?: { Embeds: { process: () => void } }
  }
}

interface ReelData {
  id: number
  permalink: string
  caption: string | null
}

// Fallback reels if DB is empty
const FALLBACK_REELS: ReelData[] = [
  { id: 1, permalink: 'https://www.instagram.com/reel/DXmEU_TAIpF/', caption: 'A post shared by Annavedah Foods | Healthy Living (@annavedah.foods)' },
  { id: 2, permalink: 'https://www.instagram.com/reel/DXZMShpgsed/', caption: 'A post shared by Annavedah Foods | Healthy Living (@annavedah.foods)' },
  { id: 3, permalink: 'https://www.instagram.com/reel/DXy8Rfgh65K/', caption: 'A post shared by Annavedah Foods | Healthy Living (@annavedah.foods)' },
  { id: 4, permalink: 'https://www.instagram.com/reel/DXwom2qoOeV/', caption: 'A post shared by 𝐀 𝐍 𝐆 𝐀 𝐑 𝐈 𝐊 𝐀 🌺 (@heyitsangarika.17)' },
  { id: 5, permalink: 'https://www.instagram.com/reel/DXBS8PoiFz2/', caption: 'A post shared by Annavedah Foods | Healthy Living (@annavedah.foods)' },
  { id: 6, permalink: 'https://www.instagram.com/reel/DWykxKcDQr2/', caption: 'A post shared by Annavedah Foods | Healthy Living (@annavedah.foods)' },
]

function processInstagramEmbeds() {
  window.instgrm?.Embeds.process()
}

function InstagramEmbedCard({ reel }: { reel: ReelData }) {
  return (
    <div className="instagram-feed-card mx-auto flex w-full min-w-0 max-w-full items-start justify-center overflow-hidden rounded-md bg-white shadow-[0_0_1px_0_rgba(0,0,0,0.5),0_1px_10px_0_rgba(0,0,0,0.15)] md:max-w-[540px]">
      <blockquote
        className="instagram-media"
        data-instgrm-captioned
        data-instgrm-permalink={reel.permalink}
        data-instgrm-version="14"
        style={{
          background: '#FFF',
          border: 0,
          borderRadius: '3px',
          boxShadow: 'none',
          margin: '0 auto',
          maxWidth: '540px',
          minWidth: 0,
          padding: 0,
          width: '100%',
        }}
      >
        <a
          href={reel.permalink}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-44 flex-col items-center justify-center gap-3 px-5 py-6 text-center text-[#8b1a1a] hover:bg-[#faf6f0]"
        >
          <Instagram className="h-7 w-7" aria-hidden="true" />
          <span className="text-sm font-semibold">View post on Instagram</span>
          {reel.caption && <span className="text-sm text-[#6b5347]">{reel.caption}</span>}
        </a>
      </blockquote>
    </div>
  )
}

export default function InstagramFeed() {
  const [reels, setReels] = useState<ReelData[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isPaused, setIsPaused] = useState(false)
  const sliderRef = useRef<HTMLDivElement>(null)
  const autoPlayRef = useRef<NodeJS.Timeout | null>(null)

  // Fetch reels from API, fallback to hardcoded defaults
  useEffect(() => {
    fetch('/api/instagram-reels')
      .then(res => res.json())
      .then((data: { reels?: ReelData[] }) => {
        const validReels = data.reels?.flatMap((reel) => {
          const permalink = normalizeInstagramPermalink(reel.permalink)
          return permalink ? [{ ...reel, permalink }] : []
        })
        setReels(validReels?.length ? validReels : FALLBACK_REELS)
      })
      .catch(() => setReels(FALLBACK_REELS))
  }, [])

  useEffect(() => {
    if (reels.length > 0) processInstagramEmbeds()
  }, [reels])

  // How many visible at once based on breakpoints
  const getVisibleCount = useCallback(() => {
    if (typeof window === 'undefined') return 1
    if (window.innerWidth >= 1024) return 3
    if (window.innerWidth >= 768) return 2
    return 1
  }, [])

  const [visibleCount, setVisibleCount] = useState(1)

  useEffect(() => {
    const handleResize = () => setVisibleCount(getVisibleCount())
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [getVisibleCount])

  const maxIndex = Math.max(0, reels.length - visibleCount)
  const safeCurrentIndex = Math.min(currentIndex, maxIndex)

  // Auto-play slider
  useEffect(() => {
    if (isPaused || reels.length <= visibleCount) return

    autoPlayRef.current = setInterval(() => {
      setCurrentIndex(prev => (prev >= maxIndex ? 0 : prev + 1))
    }, 6000)

    return () => {
      if (autoPlayRef.current) clearInterval(autoPlayRef.current)
    }
  }, [isPaused, maxIndex, reels.length, visibleCount])

  const goTo = (index: number) => {
    setCurrentIndex(Math.max(0, Math.min(index, maxIndex)))
  }

  const prev = () => goTo(safeCurrentIndex - 1)
  const next = () => goTo(safeCurrentIndex >= maxIndex ? 0 : safeCurrentIndex + 1)

  if (reels.length === 0) return null

  return (
    <section className="py-12 md:py-16 bg-[#faf6f0] overflow-hidden">
      <Script src="https://www.instagram.com/embed.js" strategy="afterInteractive" onReady={processInstagramEmbeds} />
      <div className="container mx-auto px-3 sm:px-4">
        <div className="text-center mb-10">
          <p className="text-sm font-semibold uppercase tracking-widest text-[#c9a45c] mb-2 flex items-center justify-center gap-2">
            <Instagram className="w-4 h-4" /> Follow @annavedah.foods
          </p>
          <h2 className="text-3xl md:text-4xl font-bold text-[#2d1b15]">From our community</h2>
          <p className="text-[#6b5347] mt-2 max-w-2xl mx-auto">Real kitchens, real recipes, real wellness journeys with Annavedah.</p>
        </div>

        {/* Auto-sliding Carousel */}
        <div
          className="relative max-w-7xl mx-auto overflow-hidden"
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
        >
          {/* Navigation Arrows */}
          {reels.length > visibleCount && (
            <>
              <button
                onClick={prev}
                className="absolute left-1 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white border-2 border-[#e8ddd0] hover:border-[#c9a45c] shadow-lg flex items-center justify-center transition-all hover:scale-110 md:left-0 md:-translate-x-3"
                aria-label="Previous reel"
              >
                <ChevronLeft className="w-5 h-5 text-[#8b1a1a]" />
              </button>
              <button
                onClick={next}
                className="absolute right-1 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white border-2 border-[#e8ddd0] hover:border-[#c9a45c] shadow-lg flex items-center justify-center transition-all hover:scale-110 md:right-0 md:translate-x-3"
                aria-label="Next reel"
              >
                <ChevronRight className="w-5 h-5 text-[#8b1a1a]" />
              </button>
            </>
          )}

          {/* Slider Track */}
          <div className="overflow-hidden rounded-lg mx-4 sm:mx-6" ref={sliderRef}>
            <div
              className="flex min-w-0 items-stretch transition-transform duration-700 ease-in-out"
              style={{
                transform: `translateX(-${safeCurrentIndex * (100 / visibleCount)}%)`,
              }}
            >
              {reels.map((reel) => (
                <div
                  key={`${reel.id}:${reel.permalink}`}
                  className="flex min-w-0 flex-shrink-0 overflow-hidden px-0 sm:px-3"
                  style={{ width: `${100 / visibleCount}%` }}
                >
                  <InstagramEmbedCard reel={reel} />
                </div>
              ))}
            </div>
          </div>

          {/* Dot Indicators */}
          {reels.length > visibleCount && (
            <div className="flex justify-center gap-2 mt-6">
              {Array.from({ length: maxIndex + 1 }).map((_, i) => (
                <button
                  key={i}
                  onClick={() => goTo(i)}
                  className={`h-2 rounded-full transition-all duration-300 ${
                    i === safeCurrentIndex
                      ? 'w-8 bg-[#c9a45c]'
                      : 'w-2 bg-[#e8ddd0] hover:bg-[#c9a45c]/50'
                  }`}
                  aria-label={`Go to slide ${i + 1}`}
                />
              ))}
            </div>
          )}
        </div>

        <div className="text-center mt-8">
          <a
            href="https://www.instagram.com/annavedah.foods?igsh=Zmo5YXA0bzRlbHRm&utm_source=qr"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-6 py-3 border-2 border-[#c9a45c] text-[#8b1a1a] font-bold uppercase tracking-wider text-sm rounded-xl hover:bg-[#c9a45c]/10 transition-colors"
          >
            <Instagram className="w-4 h-4" /> Follow us on Instagram
          </a>
        </div>
      </div>
    </section>
  )
}
