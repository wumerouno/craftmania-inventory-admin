import crypto from 'crypto';

import { type NextRequest, NextResponse } from 'next/server';

type WhatsAppWebhookPayload = {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: {
        metadata?: {
          display_phone_number?: string;
          phone_number_id?: string;
        };
        contacts?: Array<{
          wa_id?: string;
          profile?: {
            name?: string;
          };
        }>;
        messages?: Array<{
          from?: string;
          id?: string;
          timestamp?: string;
          type?: string;
          text?: {
            body?: string;
          };
        }>;
        statuses?: Array<{
          id?: string;
          recipient_id?: string;
          status?: string;
          timestamp?: string;
        }>;
      };
    }>;
  }>;
};

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const verifyToken = getWebhookVerifyToken();
  const mode = request.nextUrl.searchParams.get('hub.mode');
  const token = request.nextUrl.searchParams.get('hub.verify_token')?.trim();
  const challenge = request.nextUrl.searchParams.get('hub.challenge');

  if (!verifyToken) {
    return NextResponse.json({ error: 'WhatsApp webhook verify token is not configured.' }, { status: 500 });
  }

  if (mode === 'subscribe' && token && challenge !== null && safeEqual(token, verifyToken)) {
    return new NextResponse(challenge, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain',
        'Cache-Control': 'no-store',
      },
    });
  }

  console.warn('WhatsApp webhook verification rejected', {
    hasChallenge: challenge !== null,
    hasToken: Boolean(token),
    mode,
    tokenMatches: token ? safeEqual(token, verifyToken) : false,
  });

  return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const appSecret = process.env.WHATSAPP_APP_SECRET;

  if (appSecret && !isValidMetaSignature(rawBody, request.headers.get('x-hub-signature-256'), appSecret)) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
  }

  const payload = parseWebhookPayload(rawBody);

  if (!payload) {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const summary = summarizeWebhookPayload(payload);

  if (summary.messages.length || summary.statuses.length) {
    console.log('WhatsApp webhook received:', JSON.stringify(summary));
  }

  return NextResponse.json({ received: true });
}

function parseWebhookPayload(rawBody: string): WhatsAppWebhookPayload | null {
  try {
    return JSON.parse(rawBody) as WhatsAppWebhookPayload;
  } catch {
    return null;
  }
}

function summarizeWebhookPayload(payload: WhatsAppWebhookPayload) {
  const messages: Array<{
    from?: string;
    id?: string;
    type?: string;
    text?: string;
  }> = [];
  const statuses: Array<{
    id?: string;
    recipient?: string;
    status?: string;
  }> = [];

  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      for (const message of change.value?.messages || []) {
        messages.push({
          from: message.from,
          id: message.id,
          type: message.type,
          text: message.text?.body,
        });
      }

      for (const status of change.value?.statuses || []) {
        statuses.push({
          id: status.id,
          recipient: status.recipient_id,
          status: status.status,
        });
      }
    }
  }

  return { messages, statuses };
}

function isValidMetaSignature(rawBody: string, signatureHeader: string | null, appSecret: string) {
  if (!signatureHeader?.startsWith('sha256=')) {
    return false;
  }

  const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  return safeEqual(signatureHeader, expected);
}

function getWebhookVerifyToken() {
  return (
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ||
    process.env.WHATSAPP_VERIFY_TOKEN ||
    process.env.VERIFY_TOKEN ||
    ''
  ).trim();
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}
