/** Where to go after login: only a path of this site, never another origin or the login page itself. */
export function safeNext(value: string | null): string {
  if (value === null || !value.startsWith('/')) return '/';
  if (value.startsWith('//') || value.includes('\\')) return '/';
  if (value === '/login' || value.startsWith('/login?')) return '/';
  return value;
}

/** `/login?next=<path>` for the page the player is on. */
export function loginUrl(path: string): string {
  return `/login?next=${encodeURIComponent(path)}`;
}
