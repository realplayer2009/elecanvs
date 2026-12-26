/** Minimal deterministic ZIP (store) writer and ZIP/deflate reader, browser safe. */

export interface ZipEntry {
  name: string
  data: Uint8Array
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff
  for (const byte of bytes) value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8)
  return (value ^ 0xffffffff) >>> 0
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const result = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return result
}

function u16(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff])
}

function u32(value: number): Uint8Array {
  return new Uint8Array([
    value & 0xff,
    (value >>> 8) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 24) & 0xff,
  ])
}

/**
 * Write an uncompressed ZIP with fixed 1980-01-01 timestamps. This is sufficient
 * for SpreadsheetML and keeps output byte-for-byte reproducible.
 */
export function createZip(entries: ZipEntry[]): Uint8Array {
  const names = new Set<string>()
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    if (!entry.name || entry.name.startsWith('/') || entry.name.split('/').includes('..')) {
      throw new TypeError(`Invalid ZIP entry name: ${entry.name}`)
    }
    if (names.has(entry.name)) throw new TypeError(`Duplicate ZIP entry: ${entry.name}`)
    names.add(entry.name)
    const name = encoder.encode(entry.name)
    const crc = crc32(entry.data)
    const local = concat(
      [
        u32(0x04034b50),
        u16(20),
        u16(0x0800),
        u16(0),
        u16(0),
        u16(0x21),
        u32(crc),
        u32(entry.data.length),
        u32(entry.data.length),
        u16(name.length),
        u16(0),
        name,
        entry.data,
      ],
      30 + name.length + entry.data.length,
    )
    localParts.push(local)
    centralParts.push(
      concat(
        [
          u32(0x02014b50),
          u16(20),
          u16(20),
          u16(0x0800),
          u16(0),
          u16(0),
          u16(0x21),
          u32(crc),
          u32(entry.data.length),
          u32(entry.data.length),
          u16(name.length),
          u16(0),
          u16(0),
          u16(0),
          u16(0),
          u32(0),
          u32(offset),
          name,
        ],
        46 + name.length,
      ),
    )
    offset += local.length
  }
  const central = concat(
    centralParts,
    centralParts.reduce((sum, part) => sum + part.length, 0),
  )
  const end = concat(
    [
      u32(0x06054b50),
      u16(0),
      u16(0),
      u16(entries.length),
      u16(entries.length),
      u32(central.length),
      u32(offset),
      u16(0),
    ],
    22,
  )
  return concat([...localParts, central, end], offset + central.length + end.length)
}

class BitReader {
  private byte = 0
  private bits = 0
  offset = 0

  constructor(private readonly bytes: Uint8Array) {}

  read(count: number): number {
    let value = 0
    for (let index = 0; index < count; index += 1) {
      if (this.bits === 0) {
        if (this.offset >= this.bytes.length)
          throw new TypeError('Unexpected end of deflate stream')
        this.byte = this.bytes[this.offset++]
        this.bits = 8
      }
      value |= ((this.byte >>> (8 - this.bits)) & 1) << index
      this.bits -= 1
    }
    return value
  }

  align(): void {
    this.bits = 0
  }
}

interface Huffman {
  counts: number[]
  symbols: number[]
}

function huffman(lengths: number[]): Huffman {
  const counts = Array<number>(16).fill(0)
  for (const length of lengths) {
    if (length < 0 || length > 15) throw new TypeError('Invalid deflate Huffman code length')
    if (length > 0) counts[length] += 1
  }
  const offsets = Array<number>(16).fill(0)
  for (let length = 1; length < 16; length += 1)
    offsets[length + 1] = offsets[length] + counts[length]
  const symbols = Array<number>(lengths.length).fill(0)
  for (let symbol = 0; symbol < lengths.length; symbol += 1) {
    if (lengths[symbol] > 0) symbols[offsets[lengths[symbol]]++] = symbol
  }
  return { counts, symbols }
}

function decodeSymbol(reader: BitReader, table: Huffman): number {
  let code = 0
  let first = 0
  let index = 0
  for (let length = 1; length <= 15; length += 1) {
    code |= reader.read(1)
    const count = table.counts[length]
    if (code - first < count) {
      const symbol = table.symbols[index + code - first]
      if (symbol === undefined) throw new TypeError('Invalid deflate Huffman table')
      return symbol
    }
    index += count
    first = (first + count) << 1
    code <<= 1
  }
  throw new TypeError('Invalid deflate Huffman symbol')
}

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
]
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
]
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
]
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
]

/** Inflate a raw RFC 1951 DEFLATE stream without Node APIs or dependencies. */
export function inflateRaw(bytes: Uint8Array): Uint8Array {
  const reader = new BitReader(bytes)
  const output: number[] = []
  let final = false
  while (!final) {
    final = reader.read(1) === 1
    const type = reader.read(2)
    if (type === 0) {
      reader.align()
      const length = reader.read(16)
      const inverse = reader.read(16)
      if ((length ^ inverse) !== 0xffff) throw new TypeError('Invalid stored deflate block')
      for (let index = 0; index < length; index += 1) output.push(reader.read(8))
      continue
    }
    let literals: Huffman
    let distances: Huffman
    if (type === 1) {
      const literalLengths = Array<number>(288).fill(9)
      literalLengths[144] = 8
      for (let index = 256; index < 280; index += 1) literalLengths[index] = 7
      literals = huffman(literalLengths)
      distances = huffman(Array<number>(32).fill(5))
    } else if (type === 2) {
      const literalCount = reader.read(5) + 257
      const distanceCount = reader.read(5) + 1
      const codeCount = reader.read(4) + 4
      const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
      const codeLengths = Array<number>(19).fill(0)
      for (let index = 0; index < codeCount; index += 1) codeLengths[order[index]] = reader.read(3)
      const codeTable = huffman(codeLengths)
      const lengths: number[] = []
      while (lengths.length < literalCount + distanceCount) {
        const symbol = decodeSymbol(reader, codeTable)
        if (symbol <= 15) lengths.push(symbol)
        else if (symbol === 16) {
          if (lengths.length === 0) throw new TypeError('Invalid deflate repeat')
          lengths.push(...Array<number>(reader.read(2) + 3).fill(lengths[lengths.length - 1]))
        } else if (symbol === 17) lengths.push(...Array<number>(reader.read(3) + 3).fill(0))
        else if (symbol === 18) lengths.push(...Array<number>(reader.read(7) + 11).fill(0))
        else throw new TypeError('Invalid deflate code-length symbol')
      }
      if (lengths.length !== literalCount + distanceCount)
        throw new TypeError('Invalid deflate code lengths')
      literals = huffman(lengths.slice(0, literalCount))
      distances = huffman(lengths.slice(literalCount))
    } else throw new TypeError('Reserved deflate block type')
    while (true) {
      const symbol = decodeSymbol(reader, literals)
      if (symbol < 256) output.push(symbol)
      else if (symbol === 256) break
      else {
        const lengthIndex = symbol - 257
        if (lengthIndex >= LENGTH_BASE.length) throw new TypeError('Invalid deflate length symbol')
        const length = LENGTH_BASE[lengthIndex] + reader.read(LENGTH_EXTRA[lengthIndex])
        const distanceSymbol = decodeSymbol(reader, distances)
        if (distanceSymbol >= DIST_BASE.length)
          throw new TypeError('Invalid deflate distance symbol')
        const distance = DIST_BASE[distanceSymbol] + reader.read(DIST_EXTRA[distanceSymbol])
        if (distance > output.length) throw new TypeError('Invalid deflate back-reference')
        for (let index = 0; index < length; index += 1)
          output.push(output[output.length - distance])
      }
      if (output.length > 64 * 1024 * 1024)
        throw new TypeError('Inflated ZIP entry exceeds 64 MiB limit')
    }
  }
  return Uint8Array.from(output)
}

/** Read ZIP entries, verifying bounds and CRC32. ZIP64 and encryption are rejected. */
export function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  if (bytes.length < 22) throw new TypeError('Invalid ZIP: file is too short')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = -1
  for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65557); index -= 1) {
    if (view.getUint32(index, true) === 0x06054b50) {
      end = index
      break
    }
  }
  if (end < 0) throw new TypeError('Invalid ZIP: end-of-central-directory record not found')
  const count = view.getUint16(end + 10, true)
  const centralSize = view.getUint32(end + 12, true)
  const centralOffset = view.getUint32(end + 16, true)
  if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new TypeError('ZIP64 archives are not supported')
  }
  if (centralOffset + centralSize > end)
    throw new TypeError('Invalid ZIP: central directory is out of bounds')
  const entries = new Map<string, Uint8Array>()
  let cursor = centralOffset
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new TypeError('Invalid ZIP: malformed central directory')
    }
    const flags = view.getUint16(cursor + 8, true)
    const method = view.getUint16(cursor + 10, true)
    const crc = view.getUint32(cursor + 16, true)
    const compressedSize = view.getUint32(cursor + 20, true)
    const size = view.getUint32(cursor + 24, true)
    const nameLength = view.getUint16(cursor + 28, true)
    const extraLength = view.getUint16(cursor + 30, true)
    const commentLength = view.getUint16(cursor + 32, true)
    const localOffset = view.getUint32(cursor + 42, true)
    if (flags & 1) throw new TypeError('Encrypted ZIP entries are not supported')
    if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) {
      throw new TypeError('ZIP64 archives are not supported')
    }
    const next = cursor + 46 + nameLength + extraLength + commentLength
    if (next > end || localOffset + 30 > bytes.length)
      throw new TypeError('Invalid ZIP: entry is out of bounds')
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength))
    if (view.getUint32(localOffset, true) !== 0x04034b50)
      throw new TypeError(`Invalid ZIP: bad local header for ${name}`)
    const localNameLength = view.getUint16(localOffset + 26, true)
    const localExtraLength = view.getUint16(localOffset + 28, true)
    const start = localOffset + 30 + localNameLength + localExtraLength
    if (start + compressedSize > bytes.length)
      throw new TypeError(`Invalid ZIP: truncated entry ${name}`)
    const packed = bytes.subarray(start, start + compressedSize)
    let data: Uint8Array
    if (method === 0) data = packed
    else if (method === 8) data = inflateRaw(packed)
    else throw new TypeError(`Unsupported ZIP compression method ${method} for ${name}`)
    if (data.length !== size) {
      throw new TypeError(
        `Invalid ZIP: wrong inflated size for ${name}: expected ${size}, got ${data.length}`,
      )
    }
    if (crc32(data) !== crc) throw new TypeError(`Invalid ZIP: CRC32 mismatch for ${name}`)
    if (entries.has(name)) throw new TypeError(`Invalid ZIP: duplicate entry ${name}`)
    entries.set(name, data)
    cursor = next
  }
  return entries
}
