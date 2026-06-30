type WhatsAppMessageResult =
  | { sent: true; providerMessageId?: string }
  | { sent: false; skipped: true; reason: string }
  | { sent: false; skipped?: false; reason: string };

export function isWhatsAppConfigured() {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN &&
      process.env.WHATSAPP_PHONE_NUMBER_ID &&
      process.env.WHATSAPP_ADMIN_PHONE_NUMBER,
  );
}

export async function sendAdminWhatsAppText(message: string): Promise<WhatsAppMessageResult> {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const recipient = process.env.WHATSAPP_ADMIN_PHONE_NUMBER;
  const graphVersion = process.env.WHATSAPP_GRAPH_API_VERSION || 'v25.0';

  if (!accessToken || !phoneNumberId || !recipient) {
    return {
      sent: false,
      skipped: true,
      reason: 'WhatsApp env vars are not configured.',
    };
  }

  const response = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: recipient,
      type: 'text',
      text: {
        preview_url: false,
        body: message,
      },
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | { messages?: Array<{ id?: string }>; error?: { message?: string } }
    | null;

  if (!response.ok) {
    return {
      sent: false,
      reason: payload?.error?.message || `WhatsApp request failed with ${response.status}.`,
    };
  }

  return {
    sent: true,
    providerMessageId: payload?.messages?.[0]?.id,
  };
}
