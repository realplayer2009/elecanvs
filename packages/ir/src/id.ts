let idCounter = 0

/**
 * Browser-safe globally unique ID generator.
 *
 * Combines a module-level monotonic counter with `crypto.randomUUID()` when
 * available, and falls back to timestamp + counter + random suffix otherwise.
 * The counter guarantees uniqueness even when thousands of IDs are created
 * synchronously within the same millisecond (or when `randomUUID` is mocked).
 */
export function createId(prefix?: string): string {
  idCounter += 1
  const counterPart = idCounter.toString(36)
  const uniquePart =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? `${globalThis.crypto.randomUUID()}-${counterPart}`
      : `${Date.now().toString(36)}-${counterPart}-${Math.random().toString(36).slice(2, 10)}`
  return prefix ? `${prefix}_${uniquePart}` : uniquePart
}
