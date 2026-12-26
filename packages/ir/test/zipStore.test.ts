import { describe, expect, it } from 'vitest'
import { deflateRawSync } from 'node:zlib'
import { createZip, crc32, inflateRaw, readZip } from '../src/zipStore.js'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function deflatedZip(text: string, options: Parameters<typeof deflateRawSync>[1] = {}): Uint8Array {
  const data = encoder.encode(text)
  const packed = deflateRawSync(data, options)
  const base = createZip([{ name: 'sample.txt', data }])
  const patched = base.slice()
  const view = new DataView(patched.buffer)
  const nameLength = view.getUint16(26, true)
  const extraLength = view.getUint16(28, true)
  const central = 30 + nameLength + extraLength + data.length
  view.setUint16(8, 8, true)
  view.setUint16(10, 8, true)
  view.setUint16(18, packed.length, true)
  view.setUint16(central + 10, 8, true)
  view.setUint16(central + 20, packed.length, true)
  const result = new Uint8Array([
    ...patched.subarray(0, 30 + nameLength + extraLength),
    ...packed,
    ...patched.subarray(central),
  ])
  const endView = new DataView(result.buffer)
  endView.setUint32(result.length - 22 + 16, 30 + nameLength + extraLength + packed.length, true)
  return result
}

describe('zero-dependency ZIP store', () => {
  it('computes standard CRC32 values', () => {
    expect(crc32(encoder.encode('123456789'))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array())).toBe(0)
  })

  it('round-trips UTF-8 and binary stored entries', () => {
    const entries = [
      { name: '中文.txt', data: encoder.encode('你好 & <world>') },
      { name: 'raw.bin', data: new Uint8Array([0, 255, 128, 1]) },
    ]
    const read = readZip(createZip(entries))
    expect(decoder.decode(read.get('中文.txt'))).toBe('你好 & <world>')
    expect(read.get('raw.bin')).toEqual(entries[1].data)
    expect(createZip(entries)).toEqual(createZip(entries))
  })

  it('inflates fixed-Huffman deflate streams', () => {
    const source = 'fixed Huffman test '.repeat(40)
    expect(
      decoder.decode(inflateRaw(deflateRawSync(encoder.encode(source), { strategy: 3 }))),
    ).toBe(source)
  })

  it('reads dynamic-Huffman deflated ZIP entries', () => {
    const source = Array.from(
      { length: 100 },
      (_, index) => `component-${index}-${'abc'.repeat(index % 7)}`,
    ).join('\n')
    const zip = deflatedZip(source)
    expect(decoder.decode(readZip(zip).get('sample.txt'))).toBe(source)
  })

  it('reads stored deflate blocks and rejects bad CRC/truncated archives', () => {
    const source = 'x'.repeat(70000)
    const zip = deflatedZip(source, { level: 0 })
    expect(inflateRaw(deflateRawSync(encoder.encode(source), { level: 0 })).length).toBe(70000)
    expect(readZip(zip).get('sample.txt')?.length).toBe(70000)
    const damaged = createZip([{ name: 'sample.txt', data: encoder.encode('abc') }])
    damaged[40] ^= 0xff
    expect(() => readZip(damaged)).toThrow('CRC32 mismatch')
    expect(() => readZip(zip.subarray(0, zip.length - 3))).toThrow('end-of-central-directory')
    expect(() => readZip(new Uint8Array())).toThrow('too short')
  })

  it('rejects duplicate or unsafe entry names', () => {
    expect(() => createZip([{ name: '../escape', data: new Uint8Array() }])).toThrow(
      'Invalid ZIP entry',
    )
    expect(() =>
      createZip([
        { name: 'same', data: new Uint8Array() },
        { name: 'same', data: new Uint8Array() },
      ]),
    ).toThrow('Duplicate ZIP entry')
  })
})
