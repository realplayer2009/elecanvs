/**
 * Host-facing alias for the shared browser-safe bridge protocol.
 *
 * Keep this file as a re-export so existing dsh-plugin imports stay stable;
 * the single source of truth is `@elecanvs/bridge-protocol`.
 */
export * from '@elecanvs/bridge-protocol'
