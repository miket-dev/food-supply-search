// Links built from scraped values. Scraped text is untrusted: a "website" can be "javascript:…".
// Only http(s) links are produced; anything else is shown as plain text by the caller.

/** An absolute http(s) URL for a scraped website or page URL, or null. */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  let text = value.trim();
  if (!text || /\s/.test(text)) return null;
  // "www.example.ru" or "example.ru/path": a bare domain, as marketplaces show websites.
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
    if (text.startsWith("//") || text.startsWith("/")) return null;
    if (!/^[\p{L}0-9-]+(\.[\p{L}0-9-]+)+(:\d+)?([/?#].*)?$/u.test(text)) return null;
    text = `https://${text}`;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  return url.href;
}

/** A host name to show for a link: "www.example.ru/path" → "example.ru". */
export function displayHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** tel: link from a phone as shown ("+7 (968) 597-4455", "8-4656-2-60-41"), or null. */
export function telHref(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "");
  const plain = digits.replace(/\+/g, "");
  if (plain.length < 6 || plain.length > 15) return null;
  return `tel:${digits.startsWith("+") ? "+" : ""}${plain}`;
}

/** mailto: link for a plausible email address, or null. */
export function mailtoHref(email: string): string | null {
  const text = email.trim();
  if (!/^[^\s@<>"'()]+@[^\s@<>"'()]+\.[^\s@<>"'()]+$/.test(text)) return null;
  return `mailto:${text}`;
}
