// Channel split configuration matching mainWebsite:
// - Developer / builder outreach: Cal.com (`svanai/30min`) + contact@svanai.com
// - Buyer tour sharing & unit plan inquiries: WhatsApp (`wa.me`)

export const CAL_COM_LINK = 'svanai/30min';
export const CONTACT_EMAIL = 'contact@svanai.com';

export function calComEmbedUrl(calLink = CAL_COM_LINK, theme = 'light') {
  const clean = String(calLink || '').replace(/^https?:\/\/(www\.)?cal\.com\/+/i, '').replace(/^\/+|\/+$/g, '');
  if (!clean) return null;
  const params = new URLSearchParams({ embed: 'true', theme });
  return `https://cal.com/${clean}?${params.toString()}`;
}

export function calComDirectUrl(calLink = CAL_COM_LINK) {
  const clean = String(calLink || '').replace(/^https?:\/\/(www\.)?cal\.com\/+/i, '').replace(/^\/+|\/+$/g, '');
  return clean ? `https://cal.com/${clean}` : `mailto:${CONTACT_EMAIL}`;
}

export function mailtoHref(subject = '3D walkthrough for our project') {
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`;
}

export function whatsappUrl(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
