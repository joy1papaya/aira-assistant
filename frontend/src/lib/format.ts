/** Short local clock label (HH:MM:SS) for an ISO timestamp. */
export function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** First 8 characters of a request id, for a small label in the test chat. */
export function shortId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id;
}
