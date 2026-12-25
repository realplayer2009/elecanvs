import { describe, expect, it } from 'vitest'
import { ELECANVS_SYSTEM_PROMPT } from './prompts.js'
import { apply, inject, type DshContextLike } from './index.js'

describe('dsh-elecanvs plugin apply', () => {
  it('registers tools, the approval gate, and the assistant policy section', async () => {
    const tools: unknown[] = []
    const sections: Array<{ name: string; order: number; text: unknown; interpolate?: boolean }> =
      []
    const events: Array<{ event: string; listener: unknown }> = []
    const ctx: DshContextLike = {
      tools: {
        register(tool) {
          tools.push(tool)
        },
      },
      systemPrompt: {
        getSectionOrder(name) {
          expect(name).toBe('TOOLS_SDK')
          return 5000
        },
        section(section) {
          sections.push(section as (typeof sections)[number])
          return () => {}
        },
      },
      on(event, listener) {
        events.push({ event, listener })
      },
    }
    apply(ctx, { rootDir: '/tmp/elecanvs-root' })

    // Real DSH 0.3.0-rc.5 has no workingDirectory service; requiring it kept
    // both plugins pending at web boot.
    expect(inject).toEqual(['tools', 'systemPrompt'])
    expect(tools).toHaveLength(14)
    expect(sections).toHaveLength(1)
    expect(sections[0]).toMatchObject({
      name: 'elecanvs:assistant-policy',
      order: 5000,
      interpolate: false,
    })
    // DSH passes only {scope, signal} to section callbacks, so the section must
    // be static and must not claim a per-session root it cannot observe.
    expect(typeof sections[0].text).toBe('string')
    expect(sections[0].text).toContain(ELECANVS_SYSTEM_PROMPT)
    expect(sections[0].text).toContain('session.header.cwd')
    expect(sections[0].text).not.toContain('/tmp/elecanvs-root')
    expect(events.map((entry) => entry.event)).toEqual(['tools/pre-execute'])
  })
})
