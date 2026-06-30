import { NextResponse } from 'next/server';
import { z } from 'zod';

import { createCustomerAccount } from '@/lib/customer-auth';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name is required.'),
  email: z.string().trim().email('A valid email address is required.'),
  password: z.string().min(10, 'Password must be at least 10 characters.'),
  phone: z.string().trim().optional(),
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const parsed = registerSchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const customer = await createCustomerAccount(parsed.data);

    return NextResponse.json({ success: true, user: customer }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to create account.' },
      { status: 400 },
    );
  }
}
