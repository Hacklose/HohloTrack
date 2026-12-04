// Web token persistence. localStorage-backed, keyed "companion.web_token".

const KEY = 'companion.web_token';

export function saveWebToken(t: string): void {
  localStorage.setItem(KEY, t);
}

export function loadWebToken(): string | null {
  return localStorage.getItem(KEY);
}

export function clearWebToken(): void {
  localStorage.removeItem(KEY);
}
