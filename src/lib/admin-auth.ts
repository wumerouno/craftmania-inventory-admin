import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

import { AdminRole } from '@prisma/client';
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';

import { db } from '@/lib/db';

const COOKIE_NAME = 'craftmania_admin_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const PASSWORD_HASH_PREFIX = 'scrypt';
const scryptAsync = promisify(scrypt);

const roleRank: Record<AdminRole, number> = {
  [AdminRole.VIEWER]: 0,
  [AdminRole.STAFF]: 1,
  [AdminRole.MANAGER]: 2,
  [AdminRole.OWNER]: 3,
};

type AdminSessionPayload = {
  adminId: string;
  expiresAt: number;
};

export type CurrentAdminUser = {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
};

export function isAdminAuthConfigured() {
  return Boolean(getSessionSecret());
}

export async function hasAnyAdminUsers() {
  return (await db.adminUser.count()) > 0;
}

export async function getCurrentAdminUser() {
  const cookieStore = await cookies();
  return getAdminFromSessionToken(cookieStore.get(COOKIE_NAME)?.value);
}

export async function isAdminAuthenticated() {
  return Boolean(await getCurrentAdminUser());
}

export async function requireAdmin(requiredRole: AdminRole = AdminRole.STAFF) {
  const admin = await getCurrentAdminUser();

  if (!admin || !roleMeets(admin.role, requiredRole)) {
    throw new Error('Unauthorized');
  }

  return admin;
}

export async function createAdminSession(email: string, password: string) {
  if (!getSessionSecret()) {
    throw new Error('Admin auth is not configured.');
  }

  const normalizedEmail = normalizeEmail(email);
  const admin = await db.adminUser.findUnique({
    where: { email: normalizedEmail },
  });

  if (!admin || !admin.active || !(await verifyPassword(password, admin.passwordHash))) {
    throw new Error('Invalid email or password.');
  }

  await db.adminUser.update({
    where: { id: admin.id },
    data: { lastLoginAt: new Date() },
  });

  const cookieStore = await cookies();
  const token = signSessionToken({
    adminId: admin.id,
    expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000,
  });

  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearAdminSession() {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
}

export async function createFirstAdminUser(input: {
  name: string;
  email: string;
  password: string;
  setupToken: string;
}) {
  const configuredToken = process.env.ADMIN_SETUP_TOKEN;

  if (!configuredToken) {
    throw new Error('ADMIN_SETUP_TOKEN must be set before creating the first admin user.');
  }

  if (!safeEqual(input.setupToken, configuredToken)) {
    throw new Error('Invalid setup token.');
  }

  if (await hasAnyAdminUsers()) {
    throw new Error('Admin users already exist.');
  }

  return db.adminUser.create({
    data: {
      name: input.name.trim(),
      email: normalizeEmail(input.email),
      passwordHash: await hashPassword(input.password),
      role: AdminRole.OWNER,
    },
  });
}

export async function listAdminUsers() {
  await requireAdmin(AdminRole.OWNER);

  return db.adminUser.findMany({
    orderBy: [{ active: 'desc' }, { role: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      active: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });
}

export async function createAdminUser(input: {
  name: string;
  email: string;
  password: string;
  role: AdminRole;
}) {
  await requireAdmin(AdminRole.OWNER);

  return db.adminUser.create({
    data: {
      name: input.name.trim(),
      email: normalizeEmail(input.email),
      passwordHash: await hashPassword(input.password),
      role: input.role,
    },
  });
}

export async function updateAdminUserRole(adminUserId: string, role: AdminRole) {
  const currentAdmin = await requireAdmin(AdminRole.OWNER);

  if (currentAdmin.id === adminUserId && role !== AdminRole.OWNER) {
    const ownerCount = await db.adminUser.count({
      where: { role: AdminRole.OWNER, active: true },
    });

    if (ownerCount <= 1) {
      throw new Error('At least one active owner is required.');
    }
  }

  return db.adminUser.update({
    where: { id: adminUserId },
    data: { role },
  });
}

export async function setAdminUserActive(adminUserId: string, active: boolean) {
  const currentAdmin = await requireAdmin(AdminRole.OWNER);

  if (currentAdmin.id === adminUserId && !active) {
    throw new Error('You cannot deactivate your own admin account.');
  }

  const target = await db.adminUser.findUnique({
    where: { id: adminUserId },
    select: { role: true, active: true },
  });

  if (!target) {
    throw new Error('Admin user not found.');
  }

  if (target.role === AdminRole.OWNER && target.active && !active) {
    const ownerCount = await db.adminUser.count({
      where: { role: AdminRole.OWNER, active: true },
    });

    if (ownerCount <= 1) {
      throw new Error('At least one active owner is required.');
    }
  }

  return db.adminUser.update({
    where: { id: adminUserId },
    data: { active },
  });
}

export async function resetAdminUserPassword(adminUserId: string, password: string) {
  await requireAdmin(AdminRole.OWNER);

  return db.adminUser.update({
    where: { id: adminUserId },
    data: { passwordHash: await hashPassword(password) },
  });
}

export async function isInventoryApiAuthorized(request: NextRequest) {
  const configuredKey = process.env.INVENTORY_API_KEY;
  const bearer = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');

  if (configuredKey && bearer && safeEqual(bearer, configuredKey)) {
    return true;
  }

  const admin = await getAdminFromSessionToken(request.cookies.get(COOKIE_NAME)?.value);
  return Boolean(admin && roleMeets(admin.role, AdminRole.STAFF));
}

export function getAdminRoleOptions() {
  return [AdminRole.OWNER, AdminRole.MANAGER, AdminRole.STAFF, AdminRole.VIEWER];
}

export function roleMeets(actual: AdminRole, required: AdminRole) {
  return roleRank[actual] >= roleRank[required];
}

async function getAdminFromSessionToken(token?: string) {
  const payload = verifySessionToken(token);

  if (!payload) {
    return null;
  }

  const admin = await db.adminUser.findUnique({
    where: { id: payload.adminId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      active: true,
    },
  });

  if (!admin?.active) {
    return null;
  }

  return {
    id: admin.id,
    email: admin.email,
    name: admin.name,
    role: admin.role,
  } satisfies CurrentAdminUser;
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

function signSessionToken(payload: AdminSessionPayload) {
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
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AdminSessionPayload;

    if (!payload.adminId || !Number.isFinite(payload.expiresAt) || payload.expiresAt < Date.now()) {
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
  return process.env.ADMIN_SESSION_SECRET || process.env.PAYLOAD_SECRET || '';
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);

  if (left.length !== right.length) {
    return false;
  }

  return timingSafeEqual(left, right);
}
