import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { productReviews, orders, users } from '@/lib/schema';
import { eq, and, desc, sql, inArray } from 'drizzle-orm';
import { verifySession } from '@/lib/auth';
import { rateLimitOr429 } from '@/lib/rate-limit';
import { PAID_ORDER_STATUSES } from '@/lib/order-status';
import { getProductBySlug } from '@/lib/products';
import { validateName, validateNameCharacters } from '@/lib/validations';

function normalizeProductName(value: string) {
  return value.trim().toLocaleLowerCase('en-IN').replace(/\s+/g, ' ');
}

function orderItemMatchesProduct(
  item: unknown,
  productSlug: string,
  legacyProductNames: Set<string>,
) {
  if (!item || typeof item !== 'object') return false;

  if ('slug' in item && typeof item.slug === 'string' && item.slug.trim()) {
    return item.slug === productSlug;
  }

  // Orders created before slugs were persisted only contain a display name,
  // optionally followed by the selected pack size in parentheses.
  if (!('name' in item) || typeof item.name !== 'string') return false;
  const itemName = normalizeProductName(item.name);
  return [...legacyProductNames].some(
    (productName) => itemName === productName || itemName.startsWith(`${productName} (`),
  );
}

// Public GET — approved reviews for a product
export async function GET(request: NextRequest) {
  const noStoreHeaders = { 'Cache-Control': 'no-store, max-age=0' };
  try {
    const slug = request.nextUrl.searchParams.get('slug');
    if (!slug) {
      return NextResponse.json({ reviews: [], stats: { count: 0, avg: 0, r5: 0, r4: 0, r3: 0, r2: 0, r1: 0 } }, { headers: noStoreHeaders });
    }

    const rows = await db
      .select()
      .from(productReviews)
      .where(and(eq(productReviews.productSlug, slug), eq(productReviews.status, 'approved')))
      .orderBy(desc(productReviews.createdAt));

    // Also fetch aggregate stats
    const statsResult = await db
      .select({
        count: sql<number>`count(*)::int`,
        avg: sql<number>`coalesce(round(avg(${productReviews.rating})::numeric, 1), 0)::float`,
        r5: sql<number>`count(*) filter (where ${productReviews.rating} = 5)::int`,
        r4: sql<number>`count(*) filter (where ${productReviews.rating} = 4)::int`,
        r3: sql<number>`count(*) filter (where ${productReviews.rating} = 3)::int`,
        r2: sql<number>`count(*) filter (where ${productReviews.rating} = 2)::int`,
        r1: sql<number>`count(*) filter (where ${productReviews.rating} = 1)::int`,
      })
      .from(productReviews)
      .where(and(eq(productReviews.productSlug, slug), eq(productReviews.status, 'approved')));

    const stats = statsResult[0] ?? { count: 0, avg: 0, r5: 0, r4: 0, r3: 0, r2: 0, r1: 0 };

    return NextResponse.json({ reviews: rows, stats }, { headers: noStoreHeaders });
  } catch (err) {
    console.error('Error fetching reviews:', err);
    return NextResponse.json(
      { reviews: [], stats: { count: 0, avg: 0, r5: 0, r4: 0, r3: 0, r2: 0, r1: 0 } },
      { headers: noStoreHeaders },
    );
  }
}

// Public POST — submit a new review (requires login)
export async function POST(request: NextRequest) {
  try {
    const session = await verifySession();
    if (!session) {
      return NextResponse.json({ error: 'Please log in to submit a review' }, { status: 401 });
    }

    // Throttle: reviews are auto-approved and instantly public, so cap how fast
    // a single account can post to prevent review flooding.
    const block = await rateLimitOr429(`review:user:${session.userId}`, 5, 600);
    if (block) return block;

    const body = await request.json();
    const { productSlug, name, location, rating, title, reviewBody } = body;

    // Validation
    if (!productSlug || typeof productSlug !== 'string' || !title?.trim() || !reviewBody?.trim()) {
      return NextResponse.json({ error: 'All fields are required' }, { status: 400 });
    }
    if (name !== undefined) {
      if (typeof name !== 'string') {
        return NextResponse.json({ error: 'Name must be text' }, { status: 400 });
      }
      const nameResult = validateName(name);
      if (!nameResult.valid) {
        return NextResponse.json({ error: nameResult.message }, { status: 400 });
      }
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json({ error: 'Rating must be a whole number between 1 and 5' }, { status: 400 });
    }
    const trimmedTitle = String(title).trim();
    const trimmedBody = String(reviewBody).trim();
    if (trimmedBody.length < 20 || trimmedBody.length > 5000) {
      return NextResponse.json({ error: 'Review must be between 20 and 5000 characters' }, { status: 400 });
    }
    if (trimmedTitle.length > 150) {
      return NextResponse.json({ error: 'Title must be under 150 characters' }, { status: 400 });
    }
    const trimmedLocation = String(location ?? '').trim().slice(0, 100);

    const product = await getProductBySlug(productSlug);
    if (!product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }
    const legacyProductNames = new Set(
      [product.name, product.localName, product.nameHindi]
        .filter((name): name is string => Boolean(name?.trim()))
        .map(normalizeProductName),
    );

    // Reviews are purchase-gated. A prepaid order is eligible once payment is
    // captured; COD is eligible only after delivery so an unfulfilled COD order
    // cannot be used as proof of purchase.
    let hasVerifiedPurchase = false;
    try {
      const userOrders = await db
        .select({ items: orders.items, paymentId: orders.paymentId, status: orders.status })
        .from(orders)
        .where(and(eq(orders.userId, session.userId), inArray(orders.status, [...PAID_ORDER_STATUSES])));

      for (const order of userOrders) {
        try {
          const items = JSON.parse(order.items);
          const containsProduct = Array.isArray(items) && items.some((item: unknown) =>
            orderItemMatchesProduct(item, productSlug, legacyProductNames)
          );
          if (!containsProduct) continue;

          const isPrepaidPurchase = Boolean(order.paymentId && order.paymentId !== 'COD');
          const isDeliveredCodPurchase = order.paymentId === 'COD' && order.status === 'delivered';
          if (isPrepaidPurchase || isDeliveredCodPurchase) {
            hasVerifiedPurchase = true;
            break;
          }
        } catch {}
      }
    } catch {}

    if (!hasVerifiedPurchase) {
      return NextResponse.json(
        { error: 'Only customers who purchased this product can submit a review.' },
        { status: 403 },
      );
    }

    // Display name comes from the authenticated account, not the request body,
    // so a reviewer can't impersonate another customer or the brand.
    const [reviewer] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (!reviewer) {
      return NextResponse.json({ error: 'Account not found' }, { status: 401 });
    }
    const accountNameResult = validateNameCharacters(reviewer.name, 'Account name');
    if (!accountNameResult.valid) {
      return NextResponse.json(
        { error: `${accountNameResult.message}. Please update your profile before submitting a review.` },
        { status: 400 },
      );
    }

    const [review] = await db.insert(productReviews).values({
      productSlug,
      userId: session.userId,
      name: reviewer.name,
      location: trimmedLocation,
      rating,
      title: trimmedTitle,
      body: trimmedBody,
      status: 'approved',
      verified: true,
      helpful: 0,
    }).returning();

    return NextResponse.json({ success: true, review });
  } catch (err) {
    console.error('Error submitting review:', err);
    return NextResponse.json({ error: 'Failed to submit review' }, { status: 500 });
  }
}
