import { describe, expect, it } from 'vitest'
import { DOMAIN_TEMPLATES } from '@elecanvs/ir'
import {
  canonicalMarketplaceJson,
  hashMarketplacePackage,
  installMarketplacePackage,
  validateMarketplaceIndex,
  validateMarketplacePackage,
  type MarketplacePackage,
  type MarketplacePackageRef,
} from './marketplace.js'

const symbol = {
  id: 'community_sensor',
  name: 'Community sensor',
  width: 32,
  height: 32,
  accent: '#0f172a',
  svgBody: '<rect x="8" y="8" width="16" height="16" fill="none" stroke="#0f172a"/>',
  ports: [
    {
      id: 'p1',
      label: '1',
      side: 'left' as const,
      offset: 0.5,
      electricalType: 'signal_io' as const,
    },
  ],
}

function payload(): MarketplacePackage {
  return {
    format: 'elecanvs-marketplace-package',
    formatVersion: 1,
    id: 'community-pack',
    version: '1.0.0',
    symbols: [symbol],
    templates: [
      { key: 'community-cell', title: 'Community cell', document: DOMAIN_TEMPLATES[0]!.build() },
    ],
  }
}

function ref(input: unknown = payload()): MarketplacePackageRef {
  return {
    id: 'community-pack',
    version: '1.0.0',
    name: 'Community pack',
    license: 'MIT',
    source: { kind: 'inline' },
    sha256: hashMarketplacePackage(input),
    entries: [
      { kind: 'symbol', id: 'community_sensor' },
      { kind: 'template', id: 'community-cell' },
    ],
  }
}

describe('marketplace index', () => {
  it('validates a complete index', () => {
    const result = validateMarketplaceIndex({
      format: 'elecanvs-marketplace-index',
      formatVersion: 1,
      packages: [ref()],
    })
    expect(result.valid).toBe(true)
  })

  it.each([
    [{ packages: [ref(), ref()] }, 'DUPLICATE_PACKAGE'],
    [{ packages: [{ ...ref(), sha256: 'x' }] }, 'INVALID_SHA256'],
    [{ packages: [{ ...ref(), source: { kind: 'git' } }] }, 'MISSING_SOURCE_URI'],
    [{ packages: [{ ...ref(), entries: [] }] }, 'EMPTY_PACKAGE'],
    [{ formatVersion: 2 }, 'UNSUPPORTED_FORMAT_VERSION'],
  ])('rejects invalid index %o', (patch, code) => {
    const result = validateMarketplaceIndex({
      format: 'elecanvs-marketplace-index',
      formatVersion: 1,
      ...patch,
    })
    expect(result.valid).toBe(false)
    expect(result.issues.map((entry) => entry.code)).toContain(code)
  })
})

describe('marketplace validation and installation', () => {
  it('hashes canonical JSON independently of object key order', () => {
    expect(canonicalMarketplaceJson({ b: 1, a: [2] })).toBe('{"a":[2],"b":1}')
    expect(hashMarketplacePackage({ b: 1, a: [2] })).toBe(hashMarketplacePackage({ a: [2], b: 1 }))
    expect(hashMarketplacePackage({ b: 1, a: [2] })).toMatch(/^[0-9a-f]{64}$/)
  })

  it('validates and installs symbols plus templates as persistent data', () => {
    const input = payload()
    const packageRef = ref(input)
    expect(validateMarketplacePackage(packageRef, input).issues).toEqual([])
    const result = installMarketplacePackage(packageRef, input)
    expect(result.valid).toBe(true)
    if (!result.valid) return
    expect(result.customSymbols.map((entry) => entry.id)).toEqual(['community_sensor'])
    expect(result.symbolPack?.format).toBe('elecanvs-symbol-pack')
    expect(result.symbolPack?.provenance[0]?.packId).toBe('community-pack')
    expect(result.templates[0]?.document.devices.length).toBeGreaterThan(0)
    expect(result.sha256).toBe(packageRef.sha256)
  })

  it('rejects tampered content and identity mismatch', () => {
    const tampered = payload()
    tampered.symbols = [{ ...symbol, name: 'Changed' }]
    expect(validateMarketplacePackage(ref(), tampered).issues.map((entry) => entry.code)).toContain(
      'SHA256_MISMATCH',
    )
    const result = validateMarketplacePackage(ref(), { ...payload(), version: '2.0.0' })
    expect(result.issues.map((entry) => entry.code)).toContain('PACKAGE_VERSION_MISMATCH')
  })

  it('rejects unsafe SVG, duplicate symbols, invalid IR and unlisted content', () => {
    const unsafe = payload()
    unsafe.symbols = [{ ...symbol, svgBody: '<script>alert(1)</script>' }]
    expect(
      validateMarketplacePackage(ref(unsafe), unsafe).issues.map((entry) => entry.code),
    ).toContain('UNSAFE_SVG_SCRIPT')
    const duplicate = payload()
    duplicate.symbols = [symbol, symbol]
    expect(
      validateMarketplacePackage(ref(duplicate), duplicate).issues.map((entry) => entry.code),
    ).toContain('DUPLICATE_SYMBOL')
    const invalid = payload()
    invalid.templates = [{ key: 'bad', title: 'Bad', document: { schemaVersion: '9.9.9' } }]
    expect(
      validateMarketplacePackage(ref(invalid), invalid).issues.map((entry) => entry.code),
    ).toContain('IR_VALIDATION')
    const unlisted = payload()
    unlisted.symbols = [{ ...symbol, id: 'not_listed' }]
    expect(
      validateMarketplacePackage(ref(unlisted), unlisted).issues.map((entry) => entry.code),
    ).toEqual(expect.arrayContaining(['UNLISTED_SYMBOL', 'MISSING_CONTENT']))
  })

  it('installs a template-only package without producing a symbol pack', () => {
    const input: MarketplacePackage = {
      format: 'elecanvs-marketplace-package',
      formatVersion: 1,
      id: 'community-pack',
      version: '1.0.0',
      templates: [
        { key: 'community-cell', title: 'Community cell', document: DOMAIN_TEMPLATES[0]!.build() },
      ],
    }
    const packageRef: MarketplacePackageRef = {
      ...ref(input),
      entries: [{ kind: 'template', id: 'community-cell' }],
    }
    const result = installMarketplacePackage(packageRef, input)
    expect(result.valid && result.customSymbols).toEqual([])
    expect(result.valid && result.symbolPack).toBeUndefined()
  })
})
