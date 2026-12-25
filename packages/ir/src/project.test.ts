import { describe, expect, it } from 'vitest'
import {
  PROJECT_EXTENSION,
  PROJECT_FORMAT,
  PROJECT_FORMAT_VERSION,
  PROJECT_LIMITS,
  canonicalJson,
  createProjectPackage,
  getProjectCustomSymbols,
  getProjectResourceText,
  isSafeProjectResourcePath,
  parseProjectPackage,
  serializeProjectPackage,
  sha256Hex,
  type ElecanvsProjectPackage,
  type ProjectIssueCode,
} from './index.js'
import { SAMPLE_CABINET_WIRING } from './cabinetSample.js'

function fixture() {
  return createProjectPackage({
    document: structuredClone(SAMPLE_CABINET_WIRING),
    name: '测试项目',
    appVersion: '0.2.0',
    id: 'project-fixed-id',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  })
}

function mutableFixture(): ElecanvsProjectPackage {
  return structuredClone(fixture())
}

function issuesOf(text: string, options?: Parameters<typeof parseProjectPackage>[1]) {
  const result = parseProjectPackage(text, options)
  expect(result.ok).toBe(false)
  return result.ok ? [] : result.issues
}

function expectIssue(issues: ReturnType<typeof issuesOf>, code: ProjectIssueCode, path?: string) {
  expect(
    issues.some((issue) => issue.code === code && (path === undefined || issue.path === path)),
  ).toBe(true)
}

function replaceResource(pkg: ElecanvsProjectPackage, content: string) {
  pkg.resources.push({
    path: 'notes/readme.txt',
    mediaType: 'text/plain',
    content,
    size: new TextEncoder().encode(content).byteLength,
    sha256: sha256Hex(content),
  })
  const { path, mediaType, size, sha256 } = pkg.resources[0]
  pkg.manifest.resources.push({ path, mediaType, size, sha256 })
}

describe('sha256Hex', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    [
      'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    ],
    ['中文🙂', sha256Hex(new TextEncoder().encode('中文🙂'))],
  ])('matches SHA-256 vector %j', (input, expected) => {
    expect(sha256Hex(input)).toBe(expected)
  })

  it('handles a million-character message', () => {
    expect(sha256Hex('a'.repeat(1_000_000))).toBe(
      'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
    )
  })

  it('supports byte input and padding boundaries', () => {
    expect(sha256Hex(new Uint8Array())).toBe(sha256Hex(''))
    for (const length of [55, 56, 63, 64, 65, 119, 120]) {
      const bytes = Uint8Array.from({ length }, (_, i) => i)
      expect(sha256Hex(bytes)).toMatch(/^[0-9a-f]{64}$/)
    }
  })
})

describe('canonicalJson', () => {
  it('sorts nested keys and removes whitespace', () => {
    expect(canonicalJson({ z: 1, a: { y: true, b: null }, list: [{ b: 2, a: 1 }] })).toBe(
      '{"a":{"b":null,"y":true},"list":[{"a":1,"b":2}],"z":1}',
    )
  })

  it('uses JSON semantics for undefined and non-finite numbers', () => {
    expect(canonicalJson({ b: undefined, a: [undefined, NaN, Infinity] })).toBe(
      '{"a":[null,null,null]}',
    )
  })

  it('rejects circular values', () => {
    const value: Record<string, unknown> = {}
    value.self = value
    expect(() => canonicalJson(value)).toThrow('circular')
  })
})

describe('project package create/serialize/parse', () => {
  it('exports stable format constants', () => {
    expect(PROJECT_FORMAT).toBe('elecanvs-project')
    expect(PROJECT_FORMAT_VERSION).toBe(1)
    expect(PROJECT_EXTENSION).toBe('.elecanvs')
    expect(PROJECT_LIMITS.maxBytes).toBe(20 * 1024 * 1024)
  })

  it('round-trips a package without resources', () => {
    const pkg = fixture()
    expect(pkg.manifest.documentHash).toBe(sha256Hex(canonicalJson(pkg.document)))
    expect(pkg.manifest.schemaVersion).toBe(pkg.document.schemaVersion)
    expect(pkg.resources).toEqual([])
    const result = parseProjectPackage(serializeProjectPackage(pkg))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.project).toEqual(pkg)
      expect(result.warnings).toEqual([])
    }
  })

  it('is deterministic when id and timestamps are fixed', () => {
    const first = fixture()
    const second = fixture()
    expect(serializeProjectPackage(first)).toBe(serializeProjectPackage(second))
    expect(serializeProjectPackage(first)).toContain('\n  "format":')
  })

  it('uses document title as the default name', () => {
    const pkg = createProjectPackage({
      document: structuredClone(SAMPLE_CABINET_WIRING),
      appVersion: '0.2.0',
    })
    expect(pkg.manifest.name).toBe(SAMPLE_CABINET_WIRING.title)
    expect(pkg.manifest.id).toMatch(/.+-.+-.+/)
    expect(new Date(pkg.manifest.createdAt).toISOString()).toBe(pkg.manifest.createdAt)
    expect(pkg.manifest.updatedAt).toBe(pkg.manifest.createdAt)
  })

  it('creates and retrieves custom symbols', () => {
    const symbols = [{ id: 'custom', name: '自定义元件' }]
    const pkg = createProjectPackage({
      document: structuredClone(SAMPLE_CABINET_WIRING),
      appVersion: '0.2.0',
      customSymbols: symbols,
    })
    expect(pkg.resources).toHaveLength(1)
    expect(pkg.resources[0]).toMatchObject({
      path: 'symbols/custom-symbols.json',
      mediaType: 'application/json',
    })
    expect(pkg.manifest.resources[0]).not.toHaveProperty('content')
    const result = parseProjectPackage(serializeProjectPackage(pkg))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(getProjectCustomSymbols(result.project)).toEqual(symbols)
      expect(getProjectResourceText(result.project, 'symbols/custom-symbols.json')).toContain(
        '自定义元件',
      )
      expect(getProjectResourceText(result.project, 'missing.txt')).toBeNull()
    }
  })

  it('returns null for absent or malformed custom symbol resources', () => {
    const pkg = mutableFixture()
    expect(getProjectCustomSymbols(pkg)).toBeNull()
    pkg.resources.push({
      path: 'symbols/custom-symbols.json',
      mediaType: 'application/json',
      content: '{bad',
      size: 4,
      sha256: sha256Hex('{bad'),
    })
    expect(getProjectCustomSymbols(pkg)).toBeNull()
    pkg.resources[0].content = '{}'
    expect(getProjectCustomSymbols(pkg)).toBeNull()
  })

  it('rejects invalid documents when creating a package', () => {
    const document = structuredClone(SAMPLE_CABINET_WIRING)
    document.title = ''
    expect(() => createProjectPackage({ document, appVersion: '0.2.0' })).toThrow(
      '非法 ElecanvsDocument: title',
    )
  })

  it('rejects structurally valid documents with dangling references', () => {
    const document = structuredClone(SAMPLE_CABINET_WIRING)
    document.wires[0].target.deviceId = 'dev_missing_integrity'
    expect(() => createProjectPackage({ document, appVersion: '0.2.0' })).toThrow(
      /完整性.*wires\[0\]\.target\.deviceId/,
    )
  })
})

describe('project package integrity validation', () => {
  it('detects document tampering with expected/actual hashes', () => {
    const pkg = mutableFixture()
    pkg.document.title = '篡改标题'
    const issues = issuesOf(serializeProjectPackage(pkg))
    expectIssue(issues, 'PROJECT_HASH_MISMATCH', 'manifest.documentHash')
    expect(issues[0].expected).toMatch(/^[0-9a-f]{64}$/)
    expect(issues[0].actual).not.toBe(issues[0].expected)
  })

  it('detects resource content and size tampering', () => {
    const pkg = mutableFixture()
    replaceResource(pkg, '原始内容')
    pkg.resources[0].content = '篡改内容!!!'
    const issues = issuesOf(serializeProjectPackage(pkg))
    expectIssue(issues, 'PROJECT_HASH_MISMATCH', 'resources[0].sha256')
    expectIssue(issues, 'PROJECT_HASH_MISMATCH', 'resources[0].size')
  })

  it('detects a resource hash mismatch even when size is still correct', () => {
    const pkg = mutableFixture()
    replaceResource(pkg, '原始内容')
    pkg.resources[0].content = '篡改内容!!!'
    pkg.resources[0].size = new TextEncoder().encode(pkg.resources[0].content).byteLength
    expectIssue(issuesOf(serializeProjectPackage(pkg)), 'PROJECT_HASH_MISMATCH')
  })

  it('requires resources and manifest entries to correspond one-to-one', () => {
    const pkg = mutableFixture()
    replaceResource(pkg, 'hello')
    pkg.resources = []
    expectIssue(issuesOf(serializeProjectPackage(pkg)), 'PROJECT_RESOURCE_INVALID')
    const other = mutableFixture()
    replaceResource(other, 'hello')
    other.manifest.resources = []
    expectIssue(issuesOf(serializeProjectPackage(other)), 'PROJECT_RESOURCE_INVALID')
  })

  it('rejects manifest/resource field mismatches', () => {
    const pkg = mutableFixture()
    replaceResource(pkg, 'hello')
    pkg.manifest.resources[0].mediaType = 'text/markdown'
    expectIssue(issuesOf(serializeProjectPackage(pkg)), 'PROJECT_RESOURCE_INVALID')
  })

  it.each([
    ['manifest.id', (pkg: ElecanvsProjectPackage) => (pkg.manifest.id = '')],
    ['manifest.name', (pkg: ElecanvsProjectPackage) => (pkg.manifest.name = 42 as never)],
    [
      'manifest.appVersion',
      (pkg: ElecanvsProjectPackage) =>
        delete (pkg.manifest as unknown as Record<string, unknown>).appVersion,
    ],
    ['manifest.documentHash', (pkg: ElecanvsProjectPackage) => (pkg.manifest.documentHash = 'xyz')],
    ['manifest.resources', (pkg: ElecanvsProjectPackage) => (pkg.manifest.resources = {} as never)],
    [
      'manifest.resources[0]',
      (pkg: ElecanvsProjectPackage) => (pkg.manifest.resources = [null as never]),
    ],
  ])('reports invalid %s', (path, mutate) => {
    const pkg = mutableFixture()
    mutate(pkg)
    expectIssue(issuesOf(serializeProjectPackage(pkg)), 'PROJECT_MANIFEST_INVALID', path)
  })

  it('reports invalid document schema with its first error path', () => {
    const pkg = mutableFixture()
    pkg.document.devices = [{ id: 'missing-fields' } as never]
    const issues = issuesOf(serializeProjectPackage(pkg))
    expectIssue(issues, 'PROJECT_DOCUMENT_INVALID')
    expect(issues.find((issue) => issue.code === 'PROJECT_DOCUMENT_INVALID')?.path).toMatch(
      /^document\.devices\[0\]/,
    )
  })

  it.each([
    ['resources', (value: Record<string, unknown>) => (value.resources = {})],
    ['resources[0]', (value: Record<string, unknown>) => (value.resources = [null])],
    ['resources[0].content', (value: Record<string, unknown>) => (value.resources[0].content = 1)],
    ['resources[0].size', (value: Record<string, unknown>) => (value.resources[0].size = -1)],
    [
      'resources[0].sha256',
      (value: Record<string, unknown>) => (value.resources[0].sha256 = 'bad'),
    ],
  ])('rejects invalid resource field %s', (_name, mutate) => {
    const pkg = mutableFixture()
    replaceResource(pkg, 'hello')
    mutate(pkg as unknown as Record<string, unknown>)
    expect(
      issuesOf(serializeProjectPackage(pkg)).some(
        (issue) => issue.code === 'PROJECT_RESOURCE_INVALID',
      ),
    ).toBe(true)
  })
})

describe('project package limits and envelope validation', () => {
  it.each(['../evil', '/etc/passwd', 'a\\b', '', 'a//b', './a', 'a/../b', 'a/', 'a b', 'a\u0000b'])(
    'rejects unsafe resource path %j',
    (path) => {
      const pkg = mutableFixture()
      replaceResource(pkg, 'hello')
      pkg.resources[0].path = path
      pkg.manifest.resources[0].path = path
      expect(isSafeProjectResourcePath(path)).toBe(false)
      expectIssue(issuesOf(serializeProjectPackage(pkg)), 'PROJECT_RESOURCE_UNSAFE_PATH')
    },
  )

  it('accepts safe resource paths', () => {
    for (const path of ['a.txt', 'symbols/custom-symbols.json', 'a-b_c.1/x.svg']) {
      expect(isSafeProjectResourcePath(path)).toBe(true)
    }
  })

  it('rejects duplicate resource paths', () => {
    const pkg = mutableFixture()
    replaceResource(pkg, 'hello')
    pkg.resources.push(structuredClone(pkg.resources[0]))
    pkg.manifest.resources.push(structuredClone(pkg.manifest.resources[0]))
    const issues = issuesOf(serializeProjectPackage(pkg))
    expectIssue(issues, 'PROJECT_RESOURCE_DUPLICATE', 'resources[1].path')
    expectIssue(issues, 'PROJECT_MANIFEST_INVALID', 'manifest.resources[1].path')
  })

  it('rejects too many resources with a small limit', () => {
    const pkg = mutableFixture()
    replaceResource(pkg, 'hello')
    expectIssue(
      issuesOf(serializeProjectPackage(pkg), { maxResources: 0 }),
      'PROJECT_RESOURCE_TOO_MANY',
    )
  })

  it('rejects oversized resources using UTF-8 bytes', () => {
    const pkg = mutableFixture()
    replaceResource(pkg, '中文')
    expect(pkg.resources[0].size).toBe(6)
    expectIssue(
      issuesOf(serializeProjectPackage(pkg), { maxResourceBytes: 5 }),
      'PROJECT_RESOURCE_TOO_LARGE',
    )
  })

  it('rejects oversized packages', () => {
    const text = serializeProjectPackage(fixture())
    expect(byteLength(text)).toBeGreaterThan(10)
    const issues = issuesOf(text, { maxBytes: 10 })
    expectIssue(issues, 'PROJECT_TOO_LARGE')
    expect(issues).toHaveLength(1)
  })

  it('rejects unsupported package versions', () => {
    const pkg = mutableFixture()
    ;(pkg as unknown as { formatVersion: number }).formatVersion = 2
    expectIssue(issuesOf(serializeProjectPackage(pkg)), 'PROJECT_VERSION_UNSUPPORTED')
  })

  it('rejects invalid formats and non-object roots', () => {
    const pkg = mutableFixture()
    ;(pkg as unknown as { format: string }).format = 'other'
    expectIssue(issuesOf(serializeProjectPackage(pkg)), 'PROJECT_FORMAT_INVALID')
    expectIssue(issuesOf('null'), 'PROJECT_FORMAT_INVALID')
    expectIssue(issuesOf('[]'), 'PROJECT_FORMAT_INVALID')
  })

  it('rejects malformed JSON', () => {
    expectIssue(issuesOf('{not json'), 'PROJECT_JSON_INVALID')
  })

  it('never throws, including for unexpected runtime input', () => {
    const inputs: unknown[] = [undefined, null, 42, {}, [], Symbol('x')]
    for (const input of inputs) {
      expect(() => parseProjectPackage(input as string)).not.toThrow()
      expect(parseProjectPackage(input as string).ok).toBe(false)
    }
  })
})

function byteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength
}
