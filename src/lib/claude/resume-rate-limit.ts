/** Per server process. This is not a shared quota across multiple instances. */
export const RESUME_SUGGESTIONS_PER_HOUR = 10;
const WINDOW_MS = 60 * 60 * 1000;

const hits = new Map<string, number[]>();
let maxPerWindow = RESUME_SUGGESTIONS_PER_HOUR;

export function consumeResumeSuggestion(userId: string, now = Date.now()): { ok: true } | { ok: false } {
  const recent = (hits.get(userId) ?? []).filter(timestamp => now - timestamp < WINDOW_MS);
  if (recent.length >= maxPerWindow) {
    hits.set(userId, recent);
    return { ok: false };
  }
  recent.push(now);
  hits.set(userId, recent);
  return { ok: true };
}

export function resetResumeSuggestionLimitForTests(): void {
  hits.clear();
  maxPerWindow = RESUME_SUGGESTIONS_PER_HOUR;
}

export function setResumeSuggestionLimitForTests(value: number): void {
  maxPerWindow = value;
}
