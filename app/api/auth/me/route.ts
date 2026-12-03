import { NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { db } from '@/lib/db';
import { users } from '@/lib/schema';
import { eq } from 'drizzle-orm';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  try {
    const session = await verifySession({ throwOnError: true });
    if (!session) return NextResponse.json({ user: null }, { headers });

    const [user] = await db.select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      avatarUrl: users.avatarUrl,
      phone: users.phone,
      savedAddress: users.savedAddress,
      createdAt: users.createdAt,
    }).from(users).where(eq(users.id, session.userId)).limit(1);
    return NextResponse.json({ user: user ?? null }, { headers });
  } catch (error) {
    console.error('[auth/me]', error);
    return NextResponse.json({ error: 'Unable to verify your session' }, { status: 503, headers });
  }
}
