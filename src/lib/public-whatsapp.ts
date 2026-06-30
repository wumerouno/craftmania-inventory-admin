export const publicWhatsAppNumber = '2348037164891';
export const publicWhatsAppDisplayNumber = '+2348037164891';
export const publicWhatsAppBaseUrl = `https://wa.me/${publicWhatsAppNumber}`;

export function buildPublicWhatsAppUrl(message?: string) {
  if (!message) {
    return publicWhatsAppBaseUrl;
  }

  return `${publicWhatsAppBaseUrl}?text=${encodeURIComponent(message)}`;
}
