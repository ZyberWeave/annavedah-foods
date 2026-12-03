'use client'

import { createContext, useContext, useState, useEffect, useRef, useCallback, type ReactNode } from 'react'
import { products as staticProducts, type Product } from '@/lib/content'
import { validateCoupon } from '@/lib/coupons'
import { useProductsData } from '@/components/products-context'
import { toast } from 'sonner'

export const CART_LIMIT = 10
const AUTH_CHANGED_EVENT = 'auth-changed'
const GUEST_CART_KEY = 'annavedah_cart'

type CartItem = {
  product: Product
  qty: number
  selectedPack?: { size: string; price: number }
}

export type AppliedCoupon = {
  code: string
  description: string
  discount: number
  type: 'percentage' | 'flat'
  value: number
}

type CartContextValue = {
  items: CartItem[]
  isReady: boolean
  add: (id: number, pack?: { size: string; price: number }, qty?: number, opts?: { silent?: boolean }) => void
  remove: (id: number, size?: string) => void
  updateQty: (id: number, size: string | undefined, qty: number) => void
  changePack: (id: number, currentSize: string | undefined, newPack: { size: string; price: number }) => void
  clearCart: () => void
  total: number
  count: number
  isOpen: boolean
  openCart: () => void
  closeCart: () => void
  appliedCoupon: AppliedCoupon | null
  applyCoupon: (code: string) => Promise<{ success: boolean; error?: string }>
  removeCoupon: () => void
  isFull: boolean
}

const CartContext = createContext<CartContextValue | null>(null)

/** Unique line-item count (different product+size combos) */
function uniqueItemCount(items: CartItem[]): number {
  return items.length
}

/**
 * Merge two cart arrays.
 * Server items take priority for duplicates (same product id + pack size).
 * Result is capped at CART_LIMIT unique line items.
 */
function mergeCartItems(serverItems: CartItem[], localItems: CartItem[]): CartItem[] {
  const merged = [...serverItems]
  const existsKey = (item: CartItem) => `${item.product.id}__${item.selectedPack?.size ?? ''}`

  const serverKeys = new Set(serverItems.map(existsKey))

  for (const localItem of localItems) {
    if (merged.length >= CART_LIMIT) break
    const key = existsKey(localItem)
    if (!serverKeys.has(key)) {
      merged.push(localItem)
      serverKeys.add(key)
    }
  }

  return merged.slice(0, CART_LIMIT)
}

function hydrateCartItems(items: CartItem[], productMap: Map<number, Product>): CartItem[] {
  const hydrated: CartItem[] = []

  for (const item of items) {
    if (!item?.product) continue
    const product =
      productMap.get(item.product.id) ||
      staticProducts.find(
        (p) =>
          p.id === item.product.id ||
          (item.product?.slug && p.slug === item.product.slug),
      )
    if (!product) continue

    const matchedPack = item.selectedPack?.size
      ? product.packPrices.find((pack) => pack.size === item.selectedPack?.size)
      : undefined

    const fallbackPack = product.packPrices[0]
    const selectedPack = matchedPack
      ? { size: matchedPack.size, price: matchedPack.price }
      : fallbackPack
        ? { size: fallbackPack.size, price: fallbackPack.price }
        : undefined

    if (product.price <= 0 && !selectedPack) continue

    hydrated.push({
      product,
      qty: Math.max(1, Number(item.qty) || 1),
      selectedPack,
    })
  }

  return hydrated
}

function getCartSignature(items: CartItem[]): string {
  return JSON.stringify(
    items
      .map((item) => ({
        id: item.product.id,
        size: item.selectedPack?.size ?? '',
        qty: item.qty,
      }))
      .sort((a, b) => {
        if (a.id !== b.id) return a.id - b.id
        return a.size.localeCompare(b.size)
      }),
  )
}

function readLocalCart(key: string, productMap: Map<number, Product>): CartItem[] | null {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null')
    return Array.isArray(stored) ? hydrateCartItems(stored, productMap).slice(0, CART_LIMIT) : null
  } catch {
    return null
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { productMap } = useProductsData()
  const [items, setItems] = useState<CartItem[]>([])
  const [isReady, setIsReady] = useState(false)
  const [cartRevision, setCartRevision] = useState(0)
  const [isOpen, setIsOpen] = useState(false)
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null)
  const itemsRef = useRef<CartItem[]>([])
  const productMapRef = useRef(productMap)
  const accountRef = useRef<{ id: number; key: string; savedSignature: string; invalidated: boolean } | null>(null)
  const saveInFlight = useRef<Promise<boolean> | null>(null)
  const syncInFlight = useRef(false)
  const sessionVersion = useRef(0)

  useEffect(() => {
    itemsRef.current = items
  }, [items])

  useEffect(() => {
    productMapRef.current = productMap
  }, [productMap])

  const persistServerCart = useCallback(async (nextItems: CartItem[]) => {
    const account = accountRef.current
    if (!account || account.invalidated) return false
    while (saveInFlight.current) {
      await saveInFlight.current
    }
    if (accountRef.current !== account || account.invalidated) return false

    const signature = getCartSignature(nextItems)
    if (signature === account.savedSignature) return true

    const request = fetch('/api/cart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: nextItems, userId: account.id }),
      cache: 'no-store',
    }).then((response) => {
      if (response.status === 401 || response.status === 409) account.invalidated = true
      if (response.ok) {
        account.savedSignature = signature
        if (getCartSignature(itemsRef.current) === signature) localStorage.removeItem(account.key)
      }
      return response.ok
    }).catch(() => false)

    saveInFlight.current = request
    try {
      return await request
    } finally {
      saveInFlight.current = null
    }
  }, [])

  const replaceCart = useCallback((nextItems: CartItem[]) => {
    itemsRef.current = nextItems
    setItems(nextItems)
  }, [])

  const syncAccountCart = useCallback(async function syncAccountCart() {
    if (syncInFlight.current) return
    syncInFlight.current = true
    const version = sessionVersion.current

    try {
      await saveInFlight.current
      const cartRes = await fetch('/api/cart', { cache: 'no-store' })
      if (!cartRes.ok) return

      const { cart, userId } = await cartRes.json()
      if (version !== sessionVersion.current) return

      const previousAccount = accountRef.current
      const products = productMapRef.current
      if (typeof userId !== 'number') {
        accountRef.current = null
        if (previousAccount) {
          replaceCart(readLocalCart(GUEST_CART_KEY, products) ?? [])
          setAppliedCoupon(null)
        }
        return
      }

      const serverItems = Array.isArray(cart)
        ? hydrateCartItems(cart, products).slice(0, CART_LIMIT)
        : []
      const serverSignature = getCartSignature(serverItems)
      const key = `${GUEST_CART_KEY}:${userId}`
      const sameAccount = previousAccount?.id === userId
      const currentItems = itemsRef.current
      const guestItems = previousAccount ? [] : currentItems
      const pendingItems = sameAccount
        ? (getCartSignature(currentItems) !== previousAccount.savedSignature ? currentItems : null)
        : readLocalCart(key, products)
      const nextItems = mergeCartItems(pendingItems ?? serverItems, guestItems)
      const nextSignature = getCartSignature(nextItems)

      accountRef.current = { id: userId, key, savedSignature: serverSignature, invalidated: false }
      if (!sameAccount && previousAccount) setAppliedCoupon(null)
      if (nextSignature !== getCartSignature(currentItems)) replaceCart(nextItems)
      if (nextSignature !== serverSignature) {
        localStorage.setItem(key, JSON.stringify(nextItems))
      } else {
        localStorage.removeItem(key)
      }
      if (!previousAccount) localStorage.removeItem(GUEST_CART_KEY)

      const saved = await persistServerCart(nextItems)
      if (saved && guestItems.length > 0 && serverItems.length > 0 && nextSignature !== serverSignature) {
        toast.info('Cart synced', {
          description: 'Your account cart was combined with this device cart.',
        })
      }
    } catch {
      // Keep the device cart usable while account sync is unavailable.
    } finally {
      syncInFlight.current = false
      if (version !== sessionVersion.current) {
        void syncAccountCart()
      } else {
        setIsReady(true)
        setCartRevision(revision => revision + 1)
      }
    }
  }, [persistServerCart, replaceCart])

  useEffect(() => {
    const localItems = readLocalCart(GUEST_CART_KEY, productMapRef.current)
    if (localItems) replaceCart(localItems)
    void syncAccountCart()
  }, [replaceCart, syncAccountCart])

  useEffect(() => {
    const handleAuthChanged = () => {
      sessionVersion.current += 1
      if (accountRef.current) accountRef.current.invalidated = true
      void syncAccountCart()
    }

    const handleFocus = () => {
      void syncAccountCart()
    }

    window.addEventListener(AUTH_CHANGED_EVENT, handleAuthChanged)
    window.addEventListener('focus', handleFocus)

    return () => {
      window.removeEventListener(AUTH_CHANGED_EVENT, handleAuthChanged)
      window.removeEventListener('focus', handleFocus)
    }
  }, [syncAccountCart])

  useEffect(() => {
    setItems((prev) => hydrateCartItems(prev, productMap))
  }, [productMap])

  useEffect(() => {
    if (itemsRef.current !== items) return
    const account = accountRef.current
    if (!account) {
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items))
      return
    }

    if (getCartSignature(items) === account.savedSignature && !saveInFlight.current) {
      localStorage.removeItem(account.key)
    } else {
      localStorage.setItem(account.key, JSON.stringify(items))
    }

    const timer = setTimeout(() => {
      if (syncInFlight.current || accountRef.current !== account || account.invalidated) return
      void persistServerCart(items).then(() => {
        if (account.invalidated && accountRef.current === account) void syncAccountCart()
      })
    }, 1000)

    return () => clearTimeout(timer)
  }, [cartRevision, items, persistServerCart, syncAccountCart])

  const openCart = useCallback(() => setIsOpen(true), [])
  const closeCart = useCallback(() => setIsOpen(false), [])

  const add = useCallback((id: number, pack?: { size: string; price: number }, qty: number = 1, opts?: { silent?: boolean }) => {
    setItems((prev) => {
      const existing = prev.find((item) => item.product.id === id && item.selectedPack?.size === pack?.size)
      if (existing) {
        return prev.map((item) =>
          item.product.id === id && item.selectedPack?.size === pack?.size
            ? { ...item, qty: item.qty + qty }
            : item,
        )
      }

      if (uniqueItemCount(prev) >= CART_LIMIT) {
        toast.warning('Cart is full', {
          description: `You can have up to ${CART_LIMIT} different items in your cart. Remove an item to add more.`,
        })
        return prev
      }

      const product =
        productMap.get(id) ||
        staticProducts.find((p) => p.id === id)
      if (!product || product.price <= 0) return prev
      return [...prev, { product, qty, selectedPack: pack }]
    })

    if (!opts?.silent) {
      setIsOpen(true)
    }
  }, [productMap])

  const remove = useCallback((id: number, size?: string) => {
    setItems((prev) => prev.filter((item) => !(item.product.id === id && item.selectedPack?.size === size)))
  }, [])

  const changePack = useCallback((id: number, currentSize: string | undefined, newPack: { size: string; price: number }) => {
    setItems((prev) => {
      const target = prev.find((item) => item.product.id === id && item.selectedPack?.size === currentSize)
      if (!target) return prev
      if (newPack.size === currentSize) return prev

      const existingNewSize = prev.find((item) => item.product.id === id && item.selectedPack?.size === newPack.size)
      if (existingNewSize) {
        return prev
          .filter((item) => !(item.product.id === id && item.selectedPack?.size === currentSize))
          .map((item) =>
            item.product.id === id && item.selectedPack?.size === newPack.size
              ? { ...item, qty: item.qty + target.qty }
              : item,
          )
      }

      return prev.map((item) =>
        item.product.id === id && item.selectedPack?.size === currentSize
          ? { ...item, selectedPack: newPack }
          : item,
      )
    })
  }, [])

  const updateQty = useCallback((id: number, size: string | undefined, qty: number) => {
    if (qty <= 0) {
      setItems((prev) => prev.filter((item) => !(item.product.id === id && item.selectedPack?.size === size)))
      return
    }

    setItems((prev) =>
      prev.map((item) =>
        item.product.id === id && item.selectedPack?.size === size ? { ...item, qty } : item,
      ),
    )
  }, [])

  const clearCart = useCallback(() => {
    replaceCart([])
    setAppliedCoupon(null)
    if (!syncInFlight.current) void persistServerCart([])
  }, [persistServerCart, replaceCart])

  const total = items.reduce((sum, item) => sum + (item.selectedPack ? item.selectedPack.price : item.product.price) * item.qty, 0)
  const count = items.reduce((sum, item) => sum + item.qty, 0)

  useEffect(() => {
    if (appliedCoupon) {
      const result = validateCoupon(appliedCoupon.code, total)
      if (!result.valid) {
        setAppliedCoupon(null)
      } else {
        setAppliedCoupon((prev) => prev ? { ...prev, discount: result.discount } : null)
      }
    }
  }, [total, appliedCoupon?.code])

  const applyCoupon = useCallback(async (code: string): Promise<{ success: boolean; error?: string }> => {
    // Server-side validation — checks first-order eligibility against the
    // logged-in user, so the UI never shows an applied coupon that the
    // payment route will later reject.
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, cartTotal: total }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.valid) {
        return { success: false, error: data?.error || 'Invalid coupon' }
      }
      setAppliedCoupon({
        code: data.code,
        description: data.description,
        discount: data.discount,
        type: data.type,
        value: data.value,
      })
      return { success: true }
    } catch {
      return { success: false, error: 'Could not validate coupon. Please try again.' }
    }
  }, [total])

  const removeCoupon = useCallback(() => {
    setAppliedCoupon(null)
  }, [])

  return (
    <CartContext.Provider value={{ items, isReady, add, remove, updateQty, changePack, clearCart, total, count, isOpen, openCart, closeCart, appliedCoupon, applyCoupon, removeCoupon, isFull: uniqueItemCount(items) >= CART_LIMIT }}>
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used within CartProvider')
  return ctx
}
