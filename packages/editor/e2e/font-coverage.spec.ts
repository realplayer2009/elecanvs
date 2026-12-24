import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

function u16(buffer: Buffer, offset: number): number {
  return buffer.readUInt16BE(offset)
}

function u32(buffer: Buffer, offset: number): number {
  return buffer.readUInt32BE(offset)
}

function tableOffset(buffer: Buffer, tag: string): number {
  const tableCount = u16(buffer, 4)
  for (let index = 0; index < tableCount; index += 1) {
    const record = 12 + index * 16
    if (buffer.toString('ascii', record, record + 4) === tag) {
      return u32(buffer, record + 8)
    }
  }
  return -1
}

function fontMetadata(buffer: Buffer): { fullName: string; weightClass: number } {
  const nameOffset = tableOffset(buffer, 'name')
  const os2Offset = tableOffset(buffer, 'OS/2')
  expect(nameOffset).toBeGreaterThanOrEqual(0)
  expect(os2Offset).toBeGreaterThanOrEqual(0)
  const recordCount = u16(buffer, nameOffset + 2)
  const stringOffset = nameOffset + u16(buffer, nameOffset + 4)
  let fullName = ''
  for (let index = 0; index < recordCount; index += 1) {
    const record = nameOffset + 6 + index * 12
    const platform = u16(buffer, record)
    const nameId = u16(buffer, record + 6)
    if (nameId !== 4) continue
    const length = u16(buffer, record + 8)
    const offset = stringOffset + u16(buffer, record + 10)
    const bytes = buffer.subarray(offset, offset + length)
    fullName =
      platform === 0 || platform === 3
        ? Buffer.from(bytes).swap16().toString('utf16le')
        : bytes.toString('latin1')
    break
  }
  return { fullName, weightClass: u16(buffer, os2Offset + 4) }
}

function hasGlyph(buffer: Buffer, codepoint: number): boolean {
  const tableCount = u16(buffer, 4)
  let cmapOffset = -1
  for (let index = 0; index < tableCount; index += 1) {
    const record = 12 + index * 16
    if (buffer.toString('ascii', record, record + 4) !== 'cmap') continue
    cmapOffset = u32(buffer, record + 8)
    break
  }
  expect(cmapOffset).toBeGreaterThanOrEqual(0)

  const encodingCount = u16(buffer, cmapOffset + 2)
  const subtables: Array<{ format: number; offset: number }> = []
  for (let index = 0; index < encodingCount; index += 1) {
    const record = cmapOffset + 4 + index * 8
    subtables.push({
      format: u16(buffer, cmapOffset + u32(buffer, record + 4)),
      offset: cmapOffset + u32(buffer, record + 4),
    })
  }

  const format12 = subtables.find((subtable) => subtable.format === 12)
  if (format12) {
    const groupCount = u32(buffer, format12.offset + 12)
    for (let index = 0; index < groupCount; index += 1) {
      const group = format12.offset + 16 + index * 12
      const start = u32(buffer, group)
      const end = u32(buffer, group + 4)
      if (codepoint >= start && codepoint <= end) return true
    }
  }

  const format4 = subtables.find((subtable) => subtable.format === 4)
  if (format4 && codepoint <= 0xffff) {
    const segmentCount = u16(buffer, format4.offset + 6) / 2
    const endCodes = format4.offset + 14
    const startCodes = endCodes + segmentCount * 2 + 2
    for (let index = 0; index < segmentCount; index += 1) {
      const end = u16(buffer, endCodes + index * 2)
      const start = u16(buffer, startCodes + index * 2)
      if (codepoint >= start && codepoint <= end) return true
    }
  }

  return false
}

for (const weight of ['Regular', 'Bold']) {
  test(`${weight} PDF font covers Chinese and electrical symbols`, async () => {
    const fontPath = fileURLToPath(
      new URL(`../src/assets/NotoSansSC-${weight}.ttf`, import.meta.url),
    )
    const font = await readFile(fontPath)
    const metadata = fontMetadata(font)
    expect(metadata.fullName).toBe(`Noto Sans SC ${weight}`)
    expect(metadata.weightClass).toBe(weight === 'Bold' ? 700 : 400)
    for (const char of 'Ω℃→≥≤−∞√中文') {
      expect(hasGlyph(font, char.codePointAt(0)!), `${weight} missing ${char}`).toBe(true)
    }
  })
}
