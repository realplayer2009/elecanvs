import type { ElecanvsDocument, ErcIssue } from './types.js'
import { runErcWithProfile } from './erc/registry.js'

/**
 * Deterministic Electrical Rule Check (ERC) for both 10kV secondary circuits
 * and robotics internal wiring harnesses.
 */
export function runErc(doc: ElecanvsDocument): ErcIssue[] {
  return runErcWithProfile(doc)
}
