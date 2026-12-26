/**
 * Test-only DeepSeek Harness plugin for the real-model write E2E
 * (`scripts/verify-model-e2e-write.mjs`).
 *
 * Headless DSH has no human approval channel, so `tools/pre-execute` asking for
 * approval always resolves to `unavailable` and the write is rejected. This
 * answerer grants a one-shot approval ONLY for `elecanvs_apply_patch`; every
 * other approval request falls through to the next answerer (fail-closed).
 *
 * It is loaded exclusively through the temporary overlay patch the E2E script
 * writes next to the user-supplied patch file, never through `cordis.patch.yml`.
 */

export const name = 'model-e2e-auto-approval'

export function apply(ctx) {
  ctx.on('approval/request', (request, next) => {
    if (request.toolName === 'elecanvs_apply_patch') return 'allowed-once'
    return next()
  })
}
