/** localStorage that degrades to nothing when the browser blocks it. */
export function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: the game still works, it just won't remember.
  }
}

let fallback: string | null = null;

/** This browser's secret. It is what gives you your seat back after a refresh. */
export function seatToken(): string {
  const known = load("poker.token") ?? fallback;
  if (known) return known;
  fallback = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  save("poker.token", fallback);
  return fallback;
}
