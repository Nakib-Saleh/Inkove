// Which addresses a link may have. Links can come from another device or a backup, so this is checked again when one is followed.
/** A website or an email address as a full address, or null when it is neither or something that must not be opened. */
export function webAddress(text: string): string | null {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  const full = /^(https?:\/\/|mailto:)/i.test(t) ? t : /^[^@/:]+@[^@/:]+\.[a-z]{2,}$/i.test(t) ? `mailto:${t}` : /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(:\d+)?([/?#].*)?$/u.test(t) ? `https://${t}` : null;
  try {
    const url = new URL(full ?? '');
    return /^(https?|mailto):$/.test(url.protocol) && (url.host || url.pathname.includes('@')) ? url.href : null;
  } catch { return null; }
}
