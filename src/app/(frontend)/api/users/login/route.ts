import { NextResponse } from 'next/server';
import { z } from 'zod';

import { createCustomerSession } from '@/lib/customer-auth';

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const parsed = loginSchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 400 });
    }

    const customer = await createCustomerSession(parsed.data.email, parsed.data.password);

    return NextResponse.json({ success: true, user: customer });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid email or password.' },
      { status: 401 },
    );
  }
}
