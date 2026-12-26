import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import {
  RELAY_STRIP_BASE_UNIT_HEIGHT,
  RELAY_STRIP_BASE_UNIT_WIDTH,
  RELAY_STRIP_DEFAULT_PITCH,
  RELAY_STRIP_GROUND_PORT_ID,
  RELAY_STRIP_MAX_PITCH,
  RELAY_STRIP_MIN_PITCH,
  RELAY_STRIP_PORT_OFFSETS,
  RELAY_STRIP_UNIT_HEIGHT,
  RELAY_STRIP_UNIT_WIDTH,
  RELAY_STRIP_VERTICAL_UNIT_HEIGHT,
  RELAY_STRIP_VERTICAL_WIDTH,
  buildRelayStripSvgDataUrl,
  computeRelayStripLayout,
  configureRelayStrip,
  createRelayStrip,
  ensureRelayStripGroundPort,
  findRelayStripSpawnPosition,
  formatRelayStripSpecText,
  getRelayStripEffectiveDisabledPorts,
  getRelayStripSpec,
  getRelayStripWiredPortIds,
  isRelayStripDevice,
  listRelayStrips,
  normalizeRelayStripSpec,
  normalizeRelayStripDocument,
  relayStripPortId,
  renderRelayStripSvg,
  suggestRelayStripTag,
} from './relayStrip'

function baseDoc(): ElecanvsDocument {
  return structuredClone(SAMPLE_10KV_SECONDARY)
}

describe('relayStrip', () => {
  it('creates a horizontal bank with per-unit contacts and one shared left GND node', () => {
    const doc = baseDoc()
    const { document: next, relayDevice } = createRelayStrip(doc, { tag: 'KA1' })
    expect(doc.devices.some((d) => d.tag === 'KA1')).toBe(false) // pure, does not mutate input
    expect(isRelayStripDevice(relayDevice)).toBe(true)
    expect(relayDevice.symbolId).toBe('relay_strip')
    expect(relayDevice.width).toBe(4 * RELAY_STRIP_UNIT_WIDTH)
    expect(relayDevice.height).toBe(RELAY_STRIP_UNIT_HEIGHT)
    expect(relayDevice.ports).toHaveLength(13)
    expect(relayDevice.ports.at(-1)).toMatchObject({
      id: RELAY_STRIP_GROUND_PORT_ID,
      label: 'GND',
      side: 'left',
      offset: 0.5,
      electricalType: 'ground',
      pinNumber: 'KA1-GND',
      optional: true,
    })
    expect(getRelayStripSpec(relayDevice)).toEqual({
      unitCount: 4,
      startNumber: 1,
      prefix: 'K',
      orientation: 'horizontal',
      unitPitch: RELAY_STRIP_DEFAULT_PITCH,
      channelModes: ['spdt', 'spdt', 'spdt', 'spdt'],
      disabledPorts: [],
    })
    expect(listRelayStrips(next)).toEqual([relayDevice])
    const wired = getRelayStripWiredPortIds(next, relayDevice.id)
    expect(wired.size).toBe(0)

    for (let i = 0; i < 4; i++) {
      const unitTag = `K${i + 1}`
      const no = relayDevice.ports.find((p) => p.id === relayStripPortId(i, 'NO'))!
      const com = relayDevice.ports.find((p) => p.id === relayStripPortId(i, 'COM'))!
      const nc = relayDevice.ports.find((p) => p.id === relayStripPortId(i, 'NC'))!
      expect([no.label, com.label, nc.label]).toEqual(['NO', 'COM', 'NC'])
      expect([no, com, nc].map((p) => p.side)).toEqual(['bottom', 'bottom', 'bottom'])
      expect(no.offset).toBeLessThan(com.offset)
      expect(com.offset).toBeLessThan(nc.offset)
      // COM sits exactly at the unit centre, between NO and NC.
      expect(com.offset * relayDevice.width).toBeCloseTo(
        i * RELAY_STRIP_UNIT_WIDTH + RELAY_STRIP_PORT_OFFSETS.COM,
        5,
      )
      expect(no.offset * relayDevice.width).toBeCloseTo(
        i * RELAY_STRIP_UNIT_WIDTH + RELAY_STRIP_PORT_OFFSETS.NO,
        5,
      )
      expect(nc.offset * relayDevice.width).toBeCloseTo(
        i * RELAY_STRIP_UNIT_WIDTH + RELAY_STRIP_PORT_OFFSETS.NC,
        5,
      )
      expect(no.electricalType).toBe('contact_no')
      expect(nc.electricalType).toBe('contact_nc')
      expect(com.electricalType).toBe('generic')
      expect(no.pinNumber).toBe(`${unitTag}-NO`)
      expect(com.pinNumber).toBe(`${unitTag}-COM`)
      expect([no.optional, com.optional, nc.optional]).toEqual([true, true, true])
    }
  })

  it('supports custom prefix / start number and vertical stacking (ports on the right, COM still middle)', () => {
    const doc = baseDoc()
    const { relayDevice } = createRelayStrip(doc, {
      tag: 'KAR',
      unitCount: 3,
      startNumber: 5,
      prefix: 'KA',
      orientation: 'vertical',
    })
    expect(relayDevice.width).toBe(RELAY_STRIP_VERTICAL_WIDTH)
    expect(relayDevice.height).toBe(3 * RELAY_STRIP_VERTICAL_UNIT_HEIGHT)
    expect(relayDevice.ports).toHaveLength(10)
    expect(relayDevice.ports.at(-1)).toMatchObject({
      id: RELAY_STRIP_GROUND_PORT_ID,
      side: 'left',
      offset: 0.5,
      electricalType: 'ground',
      pinNumber: 'KAR-GND',
    })
    const tags = relayDevice.ports.filter((p) => p.label === 'COM').map((p) => p.pinNumber)
    expect(tags).toEqual(['KA5-COM', 'KA6-COM', 'KA7-COM'])
    const no = relayDevice.ports.find((p) => p.id === relayStripPortId(1, 'NO'))!
    const com = relayDevice.ports.find((p) => p.id === relayStripPortId(1, 'COM'))!
    const nc = relayDevice.ports.find((p) => p.id === relayStripPortId(1, 'NC'))!
    expect([no.side, com.side, nc.side]).toEqual(['right', 'right', 'right'])
    expect(no.offset).toBeLessThan(com.offset)
    expect(com.offset).toBeLessThan(nc.offset)
    expect(com.offset * relayDevice.height).toBeCloseTo(
      1 * RELAY_STRIP_VERTICAL_UNIT_HEIGHT + RELAY_STRIP_PORT_OFFSETS.COM,
      5,
    )
  })

  it('renders an SVG with one unit per channel and X6 can overlay three ports per unit', () => {
    const { relayDevice } = createRelayStrip(baseDoc(), { tag: 'KA1', unitCount: 2 })
    const svg = renderRelayStripSvg(relayDevice)
    expect(svg).toContain('data-units="2"')
    expect(svg).toContain('data-orientation="horizontal"')
    expect(svg.match(/class="relay-unit"/g)).toHaveLength(2)
    expect(svg).toContain('data-unit-tag="K1"')
    expect(svg).toContain('data-unit-tag="K2"')
    expect(svg).toContain('class="relay-coil"')
    expect(svg).toContain('class="relay-ground"')
    expect(svg).toContain(`data-port-id="${RELAY_STRIP_GROUND_PORT_ID}"`)
    // COM blade touches NC in the de-energised rest position, NO stays open.
    expect(svg).toContain('x2="78" y2="79"')
    expect(svg).toContain('stroke-dasharray="2 3"')
    const dataUrl = buildRelayStripSvgDataUrl(relayDevice)
    expect(dataUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    expect(decodeURIComponent(dataUrl.split(',')[1])).toBe(svg)

    const vertical = createRelayStrip(baseDoc(), {
      tag: 'KA2',
      unitCount: 2,
      orientation: 'vertical',
    }).relayDevice
    const verticalSvg = renderRelayStripSvg(vertical)
    expect(verticalSvg).toContain('data-orientation="vertical"')
    expect(verticalSvg.match(/class="relay-unit"/g)).toHaveLength(2)
  })

  it('adds units while keeping existing port ids, and refuses to remove a unit that has wires', () => {
    const doc0 = baseDoc()
    const created = createRelayStrip(doc0, { tag: 'KA1', unitCount: 2 })
    const relay = created.relayDevice
    const wire = {
      id: 'w_relay_test',
      label: '101',
      signalType: 'dc_control' as const,
      source: { deviceId: relay.id, portId: 'U2_COM' },
      target: { deviceId: doc0.devices[0].id, portId: doc0.devices[0].ports[0].id },
      points: [],
    }
    const doc: ElecanvsDocument = { ...created.document, wires: [...created.document.wires, wire] }
    const wired = getRelayStripWiredPortIds(doc, relay.id)
    expect([...wired]).toEqual(['U2_COM'])

    const grown = configureRelayStrip(doc, relay.id, { unitCount: 4 })
    expect(grown.ok).toBe(true)
    if (!grown.ok) return
    const dev = grown.relayDevice
    expect(dev.width).toBe(4 * RELAY_STRIP_UNIT_WIDTH)
    expect(dev.ports).toHaveLength(13)
    expect(dev.ports.slice(0, 6).map((p) => p.id)).toEqual(
      relay.ports.filter((p) => p.id !== RELAY_STRIP_GROUND_PORT_ID).map((p) => p.id),
    )
    expect(dev.ports.map((p) => p.id)).toContain('U3_COM')
    expect(dev.ports.map((p) => p.id)).toContain('U4_NC')
    expect(dev.ports.map((p) => p.id)).toContain(RELAY_STRIP_GROUND_PORT_ID)
    expect(dev.name).toBe('KA1 多路继电器组 (4路)')
    expect(grown.document.wires).toContainEqual(wire)

    const shrinkBlocked = configureRelayStrip(grown.document, 'KA1', { unitCount: 1 })
    expect(shrinkBlocked.ok).toBe(false)
    if (shrinkBlocked.ok) return
    expect(shrinkBlocked.error).toContain('第 2 路（K2）已接线')
    expect(shrinkBlocked.error).toContain('不能减少路数')

    const shrinkOk = configureRelayStrip(grown.document, 'KA1', { unitCount: 2 })
    expect(shrinkOk.ok).toBe(true)
    if (!shrinkOk.ok) return
    expect(shrinkOk.relayDevice.ports).toHaveLength(7)
    expect(shrinkOk.relayDevice.ports.map((p) => p.id)).toEqual(relay.ports.map((p) => p.id))
    expect(shrinkOk.document.wires).toContainEqual(wire)
  })

  it('renumbers unit tags without touching port ids / wires and preserves a custom name', () => {
    const created = createRelayStrip(baseDoc(), { tag: 'KA1', unitCount: 3, name: '主控继电器组' })
    const relay = created.relayDevice
    const res = configureRelayStrip(created.document, relay.id, {
      prefix: 'KM',
      startNumber: 10,
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.relayDevice.ports.map((p) => p.id)).toEqual(relay.ports.map((p) => p.id))
    expect(res.relayDevice.ports[0].pinNumber).toBe('KM10-NO')
    expect(res.relayDevice.ports[8].pinNumber).toBe('KM12-NC')
    expect(res.relayDevice.name).toBe('主控继电器组')
    expect(res.relayDevice.spec).toBe(formatRelayStripSpecText(getRelayStripSpec(res.relayDevice)))
    const svg = renderRelayStripSvg(res.relayDevice)
    expect(svg).toContain('>KM10<')
    expect(svg).toContain('>KM12<')
    expect(svg).not.toContain('>K1<')
  })

  it('changes orientation in place (same device id, port ids and position)', () => {
    const created = createRelayStrip(baseDoc(), { tag: 'KA1', unitCount: 2, x: 120, y: 240 })
    const relay = created.relayDevice
    const res = configureRelayStrip(created.document, relay.id, { orientation: 'vertical' })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.relayDevice.id).toBe(relay.id)
    expect([res.relayDevice.x, res.relayDevice.y]).toEqual([120, 240])
    expect(res.relayDevice.width).toBe(RELAY_STRIP_VERTICAL_WIDTH)
    expect(res.relayDevice.height).toBe(2 * RELAY_STRIP_VERTICAL_UNIT_HEIGHT)
    expect(
      res.relayDevice.ports
        .filter((p) => p.id !== RELAY_STRIP_GROUND_PORT_ID)
        .every((p) => p.side === 'right'),
    ).toBe(true)
    expect(res.relayDevice.ports.map((p) => p.id)).toEqual(relay.ports.map((p) => p.id))
  })

  it('adds the shared GND node to legacy relay banks without mutating the source document', () => {
    const created = createRelayStrip(baseDoc(), { tag: 'KAL', unitCount: 2 })
    const legacy = {
      ...created.relayDevice,
      ports: created.relayDevice.ports.filter((p) => p.id !== RELAY_STRIP_GROUND_PORT_ID),
    }
    const legacyDoc = {
      ...created.document,
      devices: created.document.devices.map((d) => (d.id === legacy.id ? legacy : d)),
    }

    const migrated = ensureRelayStripGroundPort(legacy)
    expect(migrated).not.toBe(legacy)
    expect(legacy.ports).toHaveLength(6)
    expect(migrated.ports).toHaveLength(7)
    expect(migrated.ports.at(-1)).toMatchObject({
      id: RELAY_STRIP_GROUND_PORT_ID,
      side: 'left',
      offset: 0.5,
      electricalType: 'ground',
      pinNumber: 'KAL-GND',
    })

    const normalized = normalizeRelayStripDocument(legacyDoc)
    expect(normalized).not.toBe(legacyDoc)
    expect(normalized.devices.find((d) => d.id === legacy.id)?.ports.at(-1)?.id).toBe(
      RELAY_STRIP_GROUND_PORT_ID,
    )
    expect(normalizeRelayStripDocument(normalized)).toBe(normalized)
  })

  it('validates unit count, numbering and prefix', () => {
    expect(() => normalizeRelayStripSpec({ unitCount: 0 })).toThrow('路数必须是 1-32 的整数')
    expect(() => normalizeRelayStripSpec({ unitCount: 33 })).toThrow('路数必须是 1-32 的整数')
    expect(() => normalizeRelayStripSpec({ unitCount: 2.5 })).toThrow('路数必须是 1-32 的整数')
    expect(() => normalizeRelayStripSpec({ startNumber: 0 })).toThrow('起始编号必须是 1-999 的整数')
    expect(() => normalizeRelayStripSpec({ startNumber: 1000 })).toThrow(
      '起始编号必须是 1-999 的整数',
    )
    expect(() => normalizeRelayStripSpec({ prefix: '' })).toThrow('编号前缀应为 1-8 个字符')
    expect(() => normalizeRelayStripSpec({ prefix: 'ABCDEFGHI' })).toThrow(
      '编号前缀应为 1-8 个字符',
    )
    expect(() => normalizeRelayStripSpec({ prefix: 'K A' })).toThrow('编号前缀不能包含空白')
    expect(() => normalizeRelayStripSpec({ unitCount: 2, unitPitch: 59 })).toThrow(
      `节距必须是 ${RELAY_STRIP_MIN_PITCH}-${RELAY_STRIP_MAX_PITCH} 的整数`,
    )
    expect(() => normalizeRelayStripSpec({ unitCount: 2, unitPitch: 241 })).toThrow(
      `节距必须是 ${RELAY_STRIP_MIN_PITCH}-${RELAY_STRIP_MAX_PITCH} 的整数`,
    )
    expect(() => normalizeRelayStripSpec({ unitCount: 2, unitPitch: 72.5 })).toThrow(
      `节距必须是 ${RELAY_STRIP_MIN_PITCH}-${RELAY_STRIP_MAX_PITCH} 的整数`,
    )
    const created = createRelayStrip(baseDoc(), { tag: 'KA1' })
    const bad = configureRelayStrip(created.document, 'KA1', { unitCount: 99 })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error).toContain('路数必须是 1-32 的整数')
    const missing = configureRelayStrip(created.document, 'NOPE', { unitCount: 2 })
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.error).toContain('未找到多路继电器组')
    expect(() => createRelayStrip(created.document, { tag: 'KA1' })).toThrow('已存在')
    expect(() => createRelayStrip(baseDoc(), { tag: '   ' })).toThrow('位号不能为空')
  })

  it('suggests unused KA tags and infers a spec for legacy devices without meta', () => {
    const doc = baseDoc()
    expect(suggestRelayStripTag(doc)).toBe('KA1')
    const first = createRelayStrip(doc, { tag: 'KA1' })
    expect(suggestRelayStripTag(first.document)).toBe('KA2')
    const legacy = { ...first.relayDevice, meta: undefined }
    expect(isRelayStripDevice(legacy)).toBe(true)
    expect(getRelayStripSpec(legacy)).toEqual({
      unitCount: 4,
      startNumber: 1,
      prefix: 'K',
      orientation: 'horizontal',
      unitPitch: 72,
      channelModes: ['spdt', 'spdt', 'spdt', 'spdt'],
      disabledPorts: [],
    })
  })

  it('computes layout without relying on device dimensions (pure spec)', () => {
    const spec = normalizeRelayStripSpec({ unitCount: 3, startNumber: 2, prefix: 'K' })
    const layout = computeRelayStripLayout(spec)
    expect(layout.width).toBe(3 * RELAY_STRIP_UNIT_WIDTH)
    expect(layout.height).toBe(RELAY_STRIP_UNIT_HEIGHT)
    expect(layout.units.map((u) => u.tag)).toEqual(['K2', 'K3', 'K4'])
    expect(layout.units[2].ports.map((p) => p.kind)).toEqual(['NO', 'COM', 'NC'])
  })

  it('supports SPDT / SPST per channel and marks disabled ports', () => {
    const created = createRelayStrip(baseDoc(), {
      tag: 'KA1',
      unitCount: 4,
      channelModes: ['spdt', 'spst_no', 'spst_nc', 'spst_no'],
      disabledPorts: ['U1_NC', 'U3_NO', 'U3_NC', 'U4_COM'],
    })
    const relay = created.relayDevice
    const spec = getRelayStripSpec(relay)
    expect(spec.channelModes).toEqual(['spdt', 'spst_no', 'spst_nc', 'spst_no'])
    expect(spec.disabledPorts).toEqual(['U1_NC', 'U3_NO', 'U3_NC', 'U4_COM'])
    // Port ids stay stable: all three terminals are still present for wiring checks.
    expect(relay.ports).toHaveLength(13)
    expect(relay.ports.find((p) => p.id === 'U1_NC')?.disabled).toBe(true)
    expect(relay.ports.find((p) => p.id === 'U2_NC')?.disabled).toBe(true) // SPST NO has no NC
    expect(relay.ports.find((p) => p.id === 'U2_NO')?.disabled).toBeUndefined()
    expect(relay.ports.find((p) => p.id === 'U3_NO')?.disabled).toBe(true) // SPST NC has no NO
    expect(relay.ports.find((p) => p.id === 'U4_COM')?.disabled).toBe(true)
    expect([...getRelayStripEffectiveDisabledPorts(spec)].sort()).toEqual(
      ['U1_NC', 'U2_NC', 'U3_NO', 'U3_NC', 'U4_COM', 'U4_NC'].sort(),
    )
    expect(formatRelayStripSpecText(spec)).toContain('停用 6 个端口')

    const svg = renderRelayStripSvg(relay)
    expect(svg).toContain('data-unit-tag="K1" data-mode="spdt"')
    expect(svg).toContain('data-unit-tag="K2" data-mode="spst_no"')
    expect(svg).toContain('data-unit-tag="K3" data-mode="spst_nc"')
    expect(svg).toContain('data-unit-tag="K4" data-mode="spst_no"')
    // SPST NO channel draws no NC contact stub (only its dashed disabled terminal lead).
    const unit2 = svg.slice(svg.indexOf('data-unit-tag="K2"'), svg.indexOf('data-unit-tag="K3"'))
    expect(unit2).toContain('x1="20" y1="106"')
    expect(unit2).not.toContain('x1="76" y1="106"')
    // SPST-NO stays open at rest: the blade leans toward NO but stops short of the contact.
    expect(unit2).toContain('x2="28" y2="82"')
    expect(unit2).not.toContain('x2="78" y2="79"')
    const unit3 = svg.slice(svg.indexOf('data-unit-tag="K3"'), svg.indexOf('data-unit-tag="K4"'))
    expect(unit3).toContain('x1="76" y1="106"')
    expect(unit3).not.toContain('x1="20" y1="106"')
    // SPST-NC is closed at rest: the blade touches the NC contact.
    expect(unit3).toContain('x2="78" y2="79"')

    // Vertical orientation uses the same open / closed convention.
    const vertical = createRelayStrip(baseDoc(), {
      tag: 'KAV',
      unitCount: 2,
      orientation: 'vertical',
      channelModes: ['spst_no', 'spst_nc'],
    })
    const verticalSvg = renderRelayStripSvg(vertical.relayDevice)
    const vNo = verticalSvg.slice(
      verticalSvg.indexOf('data-unit-tag="K1"'),
      verticalSvg.indexOf('data-unit-tag="K2"'),
    )
    const vNc = verticalSvg.slice(verticalSvg.indexOf('data-unit-tag="K2"'))
    expect(vNo).toContain('x2="76" y2="27"')
    expect(vNo).not.toContain('x2="81" y2="22"')
    expect(vNc).toContain('x2="81" y2="74"')

    const reconfigured = configureRelayStrip(created.document, relay.id, {
      channelModes: ['spdt', 'spdt', 'spdt', 'spdt'],
      disabledPorts: ['U1_NC'],
    })
    expect(reconfigured.ok).toBe(true)
    if (!reconfigured.ok) return
    expect(getRelayStripSpec(reconfigured.relayDevice).channelModes).toEqual([
      'spdt',
      'spdt',
      'spdt',
      'spdt',
    ])
    expect(reconfigured.relayDevice.ports.filter((p) => p.disabled).map((p) => p.id)).toEqual([
      'U1_NC',
    ])
  })

  it('refuses to disable or switch off a wired terminal', () => {
    const doc0 = baseDoc()
    const created = createRelayStrip(doc0, { tag: 'KA1', unitCount: 2 })
    const relay = created.relayDevice
    const wire = {
      id: 'w_relay_mode',
      label: '201',
      signalType: 'dc_control' as const,
      source: { deviceId: relay.id, portId: 'U2_NO' },
      target: { deviceId: doc0.devices[0].id, portId: doc0.devices[0].ports[0].id },
      points: [],
    }
    const doc: ElecanvsDocument = { ...created.document, wires: [...created.document.wires, wire] }

    const explicit = configureRelayStrip(doc, relay.id, { disabledPorts: ['U2_NO'] })
    expect(explicit.ok).toBe(false)
    if (!explicit.ok) {
      expect(explicit.error).toContain('第 2 路（K2）的 NO 端口已接线，不能停用')
    }
    const modeDrop = configureRelayStrip(doc, relay.id, {
      channelModes: ['spdt', 'spst_nc'],
    })
    expect(modeDrop.ok).toBe(false)
    if (!modeDrop.ok) {
      expect(modeDrop.error).toContain('第 2 路（K2）的 NO 端口已接线，不能停用')
    }
    const safe = configureRelayStrip(doc, relay.id, {
      channelModes: ['spdt', 'spst_no'],
      disabledPorts: ['U1_NC'],
    })
    expect(safe.ok).toBe(true)
    if (safe.ok) expect(safe.document.wires).toContainEqual(wire)
  })

  it('supports a configurable pitch and rescales units / port offsets consistently', () => {
    const doc = baseDoc()
    const created = createRelayStrip(doc, { tag: 'KAP', unitCount: 3, unitPitch: 120 })
    const relay = created.relayDevice
    const spec = getRelayStripSpec(relay)
    expect(spec.unitPitch).toBe(120)
    const scale = 120 / RELAY_STRIP_BASE_UNIT_WIDTH
    expect(relay.width).toBe(3 * 120)
    expect(relay.height).toBe(Math.round(RELAY_STRIP_BASE_UNIT_HEIGHT * scale))
    expect(relay.meta?.relayUnitPitch).toBe(120)
    expect(formatRelayStripSpecText(spec)).toContain('节距 120px')
    const com = relay.ports.find((p) => p.id === 'U2_COM')!
    expect(com.offset * relay.width).toBeCloseTo(120 + 48 * scale, 5)
    const svg = renderRelayStripSvg(relay)
    expect(svg).toContain('data-pitch="120"')
    expect(svg).toContain('scale(1.25)')
    expect(svg).toContain('translate(240 0)')

    const tighter = configureRelayStrip(created.document, relay.id, { unitPitch: 60 })
    expect(tighter.ok).toBe(true)
    if (!tighter.ok) return
    expect(tighter.relayDevice.width).toBe(3 * 60)
    expect(tighter.relayDevice.height).toBe(
      Math.round(RELAY_STRIP_BASE_UNIT_HEIGHT * (60 / RELAY_STRIP_BASE_UNIT_WIDTH)),
    )
    expect(tighter.relayDevice.ports.map((p) => p.id)).toEqual(relay.ports.map((p) => p.id))
    expect(tighter.relayDevice.ports.find((p) => p.id === 'U2_COM')?.offset).toBeCloseTo(
      (60 + 48 * (60 / RELAY_STRIP_BASE_UNIT_WIDTH)) / (3 * 60),
      5,
    )

    const vertical = configureRelayStrip(tighter.document, relay.id, {
      orientation: 'vertical',
      unitPitch: 90,
    })
    expect(vertical.ok).toBe(true)
    if (!vertical.ok) return
    expect(vertical.relayDevice.width).toBe(
      Math.round(RELAY_STRIP_BASE_UNIT_HEIGHT * (90 / RELAY_STRIP_BASE_UNIT_WIDTH)),
    )
    expect(vertical.relayDevice.height).toBe(3 * 90)
    expect(
      vertical.relayDevice.ports
        .filter((p) => p.id !== RELAY_STRIP_GROUND_PORT_ID)
        .every((p) => p.side === 'right'),
    ).toBe(true)

    const bad = configureRelayStrip(created.document, relay.id, { unitPitch: 500 })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error).toContain('节距必须是 60-240 的整数')
  })

  it('keeps the legacy 96px pitch for old devices without pitch metadata', () => {
    const created = createRelayStrip(baseDoc(), { tag: 'KAL', unitCount: 2 })
    const legacyMeta = { ...created.relayDevice.meta }
    delete legacyMeta.relayUnitPitch
    const legacy = {
      ...created.relayDevice,
      width: 2 * 96,
      height: 132,
      meta: legacyMeta,
    }
    const spec = getRelayStripSpec(legacy)
    expect(spec.unitPitch).toBe(96)
    const svg = renderRelayStripSvg(legacy)
    expect(svg).toContain('data-pitch="96"')
    expect(svg).toContain('scale(1)')
    expect(svg).toContain('translate(96 0)')
  })
})

describe('findRelayStripSpawnPosition', () => {
  it('uses the top-left free spot on an empty sheet', () => {
    const doc = { ...baseDoc(), devices: [], groups: [] }
    expect(findRelayStripSpawnPosition(doc, { unitCount: 4, orientation: 'horizontal' })).toEqual({
      x: 120,
      y: 120,
    })
  })

  it('skips obstacles and stays inside the requested visible area', () => {
    const doc = { ...baseDoc(), devices: [], groups: [] }
    const first = findRelayStripSpawnPosition(doc, { unitCount: 2, orientation: 'horizontal' })
    const blocker = {
      id: 'blocker',
      tag: 'BLK',
      symbolId: 'coil',
      name: 'blocker',
      category: '控制与保护',
      width: 200,
      height: 132,
      x: first.x,
      y: first.y,
      ports: [],
    }
    const occupied = { ...doc, devices: [blocker] }
    const second = findRelayStripSpawnPosition(occupied, {
      unitCount: 2,
      orientation: 'horizontal',
    })
    expect(second).not.toEqual(first)
    const width = 2 * RELAY_STRIP_UNIT_WIDTH
    const gap = 20
    const overlaps =
      second.x < blocker.x + blocker.width + gap &&
      second.x + width + gap > blocker.x &&
      second.y < blocker.y + blocker.height + gap &&
      second.y + RELAY_STRIP_UNIT_HEIGHT + gap > blocker.y
    expect(overlaps).toBe(false)
    expect(second.x).toBeGreaterThanOrEqual(120)
    expect(second.x + width).toBeLessThanOrEqual(1400)
    expect(second.y + RELAY_STRIP_UNIT_HEIGHT).toBeLessThanOrEqual(860)
  })
})
