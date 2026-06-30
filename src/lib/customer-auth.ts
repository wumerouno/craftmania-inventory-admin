import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

import { cookies } from 'next/headers';

import { db } from '@/lib/db';

const COOKIE_NAME = 'craftmania_customer_session';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const PASSWORD_HASH_PREFIX = 'scrypt';
const scryptAsync = promisify(scrypt);

type CustomerSessionPayload = {
  customerId: string;
  expiresAt: number;
};

export type CurrentCustomer = {
  id: string;
  email: string;
  name: string;
};

export function isCustomerAuthConfigured() {
  return Boolean(getSessionSecret());
}

export async function getCurrentCustomer() {
  const cookieStore = await cookies();
  return getCustomerFromSessionToken(cookieStore.get(COOKIE_NAME)?.value);
}

export async function createCustomerAccount(input: {
  name: string;
  email: string;
  password: string;
  phone?: string | null;
}) {
  if (!getSessionSecret()) {
    throw new Error('Customer auth is not configured.');
  }

  const email = normalizeEmail(input.email);
  const existingCustomer = await db.storefrontCustomer.findUnique({
    where: { email },
    select: { id: true },
  });

  if (existingCustomer) {
    throw new Error('An account already exists for this email address.');
  }

  return db.storefrontCustomer.create({
    data: {
      email,
      name: input.name.trim(),
      phone: input.phone?.trim() || null,
      passwordHash: await hashPassword(input.password),
    },
    select: {
      id: true,
      email: true,
      name: true,
    },
  });
}

export async function createCustomerSession(email: string, password: string) {
  if (!getSessionSecret()) {
    throw new Error('Customer auth is not configured.');
  }

  const customer = await db.storefrontCustomer.findUnique({
    where: { email: normalizeEmail(email) },
  });

  if (!customer || !customer.active || !(await verifyPassword(password, customer.passwordHash))) {
    throw new Error('Invalid email or password.');
  }

  await db.storefrontCustomer.update({
    where: { id: customer.id },
    data: { lastLoginAt: new Date() },
  });

  const cookieStore = await cookies();
  const token = signSessionToken({
    customerId: customer.id,
    expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000,
  });

  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });

  return {
    id: customer.id,
    email: customer.email,
    name: customer.name,
  } satisfies CurrentCustomer;
}

export async function clearCustomerSession() {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
}

async function getCustomerFromSessionToken(token?: string) {
  const payload = verifySessionToken(token);

  if (!payload) {
    return null;
  }

  const customer = await db.storefrontCustomer.findUnique({
    where: { id: payload.customerId },
    select: {
      id: true,
      email: true,
      name: true,
      active: true,
    },
  });

  if (!customer?.active) {
    return null;
  }

  return {
    id: customer.id,
    email: customer.email,
    name: customer.name,
  } satisfies CurrentCustomer;
}

async function hashPassword(password: string) {
  validatePassword(password);
  const salt = randomBytes(16).toString('hex');
  const key = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${PASSWORD_HASH_PREFIX}:${salt}:${key.toString('hex')}`;
}

async function verifyPassword(password: string, passwordHash: string) {
  const [prefix, salt, storedKey] = passwordHash.split(':');

  if (prefix !== PASSWORD_HASH_PREFIX || !salt || !storedKey) {
    return false;
  }

  const key = (await scryptAsync(password, salt, 64)) as Buffer;
  return safeEqual(key.toString('hex'), storedKey);
}

function validatePassword(password: string) {
  if (password.length < 10) {
    throw new Error('Password must be at least 10 characters.');
  }
}

function signSessionToken(payload: CustomerSessionPayload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', getSessionSecret()).update(body).digest('hex');
  return `${body}.${signature}`;
}

function verifySessionToken(token?: string) {
  const secret = getSessionSecret();

  if (!secret || !token) {
    return null;
  }

  const [body, signature] = token.split('.');

  if (!body || !signature) {
    return null;
  }

  const expected = createHmac('sha256', secret).update(body).digest('hex');

  if (!safeEqual(signature, expected)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as CustomerSessionPayload;

    if (!payload.customerId || !Number.isFinite(payload.expiresAt) || payload.expiresAt < Date.now()) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function getSessionSecret() {
  return process.env.CUSTOMER_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET || '';
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);

  if (left.length !== right.length) {
    return false;
  }

  return timingSafeEqual(left, right);
}
