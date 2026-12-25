import { describe, expect, it } from 'vitest'
import { resolveSessionRoot, ToolRootScope } from './runtime.js'

const session = { id: 'session' }

describe('resolveSessionRoot', () => {
  it('uses the session working directory, falling back only for direct callers', () => {
    const workingDirectory = { get: () => '/tmp/session-root', host: () => undefined }
    expect(
      resolveSessionRoot({
        context: { workingDirectory },
        session,
        fallbackRootDir: '/tmp/fallback',
        requireSession: true,
      }),
    ).toBe('/tmp/session-root')
    expect(resolveSessionRoot({ fallbackRootDir: '/tmp/fallback', requireSession: false })).toBe(
      '/tmp/fallback',
    )
  })

  it('fails closed without a session when requireSession is true', () => {
    expect(() =>
      resolveSessionRoot({ fallbackRootDir: '/tmp/fallback', requireSession: true }),
    ).toThrow(/无法确定当前会话的工作区/)
  })

  it('reads DSH 0.3.x session.header.cwd without any workingDirectory service', () => {
    expect(
      resolveSessionRoot({
        session: { id: 'session-new', header: { cwd: '/tmp/session-new-root' } },
        fallbackRootDir: '/tmp/fallback',
        requireSession: true,
      }),
    ).toBe('/tmp/session-new-root')
  })

  it('rejects missing session cwd, remote hosts, and invalid roots', () => {
    expect(() =>
      resolveSessionRoot({
        session,
        fallbackRootDir: '/tmp/fallback',
        requireSession: true,
      }),
    ).toThrow(/工作区路径无效或缺失/)
    expect(() =>
      resolveSessionRoot({
        context: {
          workingDirectory: {
            get: () => '/tmp/session-root',
            host: () => ({ id: 'remote-ssh', cwd: '/srv' }),
          },
        },
        session,
        fallbackRootDir: '/tmp/fallback',
      }),
    ).toThrow(/远程执行主机/)
    expect(() =>
      resolveSessionRoot({
        context: {
          workingDirectory: { get: () => 'relative/path', host: () => undefined },
        },
        session,
        fallbackRootDir: '/tmp/fallback',
      }),
    ).toThrow(/工作区路径无效/)
  })
})

describe('ToolRootScope', () => {
  it('keeps concurrent roots isolated and falls back outside run()', async () => {
    const scope = new ToolRootScope('/tmp/fallback')
    expect(scope.current()).toBe('/tmp/fallback')
    const [a, b] = await Promise.all([
      scope.run('/tmp/a', async () => {
        await Promise.resolve()
        return scope.current()
      }),
      scope.run('/tmp/b', async () => {
        await Promise.resolve()
        return scope.current()
      }),
    ])
    expect(a).toBe('/tmp/a')
    expect(b).toBe('/tmp/b')
    expect(scope.current()).toBe('/tmp/fallback')
  })
})
