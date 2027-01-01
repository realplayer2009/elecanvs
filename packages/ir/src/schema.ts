import Ajv2020, { type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js'

export const ELECANVS_SCHEMA_VERSION = '0.1.0' as const

export const SUPPORTED_SCHEMA_VERSIONS = [ELECANVS_SCHEMA_VERSION] as const

export type SupportedSchemaVersion = (typeof SUPPORTED_SCHEMA_VERSIONS)[number]

export interface SchemaValidationIssue {
  path: string
  keyword: string
  message: string
}

/**
 * Browser-safe TypeScript mirror of `packages/ir/schema/elecanvs-document.schema.json`.
 * Kept as a pure JS object so `@elecanvs/ir` has zero `node:fs` / `node:path` usage
 * and works identically in Node ESM, Vitest, and Vite browser bundles.
 * Parity with the `.schema.json` file is enforced by `src/schema.test.ts`.
 */
export const ELECANVS_DOCUMENT_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://elecanvs.dev/schema/0.1.0/elecanvs-document.schema.json',
  title: 'ElecanvsDocument',
  description: 'Schema for elecanvs electrical wiring diagram IR document (v0.1.0).',
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'id',
    'title',
    'domain',
    'standard',
    'metadata',
    'devices',
    'nets',
    'wires',
    'harnesses',
  ],
  properties: {
    schemaVersion: {
      const: '0.1.0',
    },
    id: {
      type: 'string',
      minLength: 1,
      pattern: '\\S',
    },
    title: {
      type: 'string',
      minLength: 1,
      pattern: '\\S',
    },
    domain: {
      $ref: '#/$defs/diagramDomain',
    },
    standard: {
      $ref: '#/$defs/diagramStandard',
    },
    metadata: {
      $ref: '#/$defs/documentMetadata',
    },
    sheets: {
      type: 'array',
      items: {
        $ref: '#/$defs/sheet',
      },
    },
    devices: {
      type: 'array',
      items: {
        $ref: '#/$defs/device',
      },
    },
    groups: {
      type: 'array',
      items: {
        $ref: '#/$defs/groupBox',
      },
    },
    references: {
      type: 'array',
      items: {
        $ref: '#/$defs/crossSheetReference',
      },
    },
    powerBuses: {
      type: 'array',
      items: {
        $ref: '#/$defs/powerBus',
      },
    },
    nets: {
      type: 'array',
      items: {
        $ref: '#/$defs/net',
      },
    },
    wires: {
      type: 'array',
      items: {
        $ref: '#/$defs/wire',
      },
    },
    harnesses: {
      type: 'array',
      items: {
        $ref: '#/$defs/harness',
      },
    },
  },
  $defs: {
    diagramDomain: {
      type: 'string',
      enum: ['power-secondary', 'robotics-harness', 'hybrid'],
    },
    diagramStandard: {
      type: 'string',
      enum: ['GB/T 4728', 'IEC 60617', 'CUSTOM'],
    },
    portSide: {
      type: 'string',
      enum: ['top', 'bottom', 'left', 'right'],
    },
    electricalType: {
      type: 'string',
      enum: [
        'power_pos',
        'power_neg',
        'ac_phase',
        'ac_neutral',
        'ct_s1',
        'ct_s2',
        'vt_sec',
        'coil',
        'contact_no',
        'contact_nc',
        'signal_io',
        'can_h',
        'can_l',
        'ethercat',
        'rs485',
        'shield',
        'ground',
        'terminal',
        'generic',
      ],
    },
    signalType: {
      type: 'string',
      enum: [
        'dc_control',
        'ac_power',
        'ct_current',
        'vt_voltage',
        'power_24v',
        'power_gnd',
        'can_bus',
        'ethercat',
        'rs485',
        'pwm',
        'io_signal',
        'safety',
        'shield',
        'ground',
        'generic',
      ],
    },
    terminalKind: {
      type: 'string',
      enum: ['feed_through', 'test', 'ground', 'fuse', 'disconnect', 'double_level'],
    },
    point: {
      type: 'object',
      additionalProperties: false,
      required: ['x', 'y'],
      properties: {
        x: { type: 'number' },
        y: { type: 'number' },
      },
    },
    metaMap: {
      type: 'object',
      additionalProperties: {
        type: ['string', 'number', 'boolean'],
      },
    },
    documentMetadata: {
      type: 'object',
      additionalProperties: false,
      properties: {
        author: { type: 'string' },
        project: { type: 'string' },
        projectCode: { type: 'string' },
        revision: { type: 'string' },
        revisionNumber: { type: 'number', minimum: 0 },
        changeSummary: { type: 'string' },
        standardProfile: { type: 'string' },
        updatedAt: { type: 'string' },
        description: { type: 'string' },
        wireClearance: { type: 'number', minimum: 0, maximum: 32 },
        wireSpacing: { type: 'number', minimum: 4, maximum: 48 },
        wireStrokeWidth: { type: 'number', minimum: 0.5, maximum: 12 },
        elkLayout: { $ref: '#/$defs/documentElkLayoutSettings' },
      },
    },
    documentElkLayoutSettings: {
      type: 'object',
      additionalProperties: false,
      properties: {
        preset: {
          type: 'string',
          enum: ['balanced', 'compact', 'clear', 'power-vertical', 'custom'],
        },
        direction: { type: 'string', enum: ['auto', 'horizontal', 'vertical'] },
        nodeSpacing: { type: 'number', minimum: 24, maximum: 160 },
        layerSpacing: { type: 'number', minimum: 40, maximum: 240 },
        edgeNodeSpacing: { type: 'number', minimum: 16, maximum: 160 },
        edgeEdgeSpacing: { type: 'number', minimum: 8, maximum: 128 },
        aspectRatio: { type: 'number', minimum: 0.4, maximum: 4 },
        thoroughness: { type: 'number', minimum: 1, maximum: 50 },
        searchPasses: { type: 'number', minimum: 1, maximum: 3 },
        autoPick: { type: 'boolean' },
        tidyWires: { type: 'boolean' },
      },
    },
    sheetKind: {
      type: 'string',
      enum: ['overview', 'subdiagram', 'detail'],
    },
    sheet: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'name'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        name: { type: 'string', minLength: 1, pattern: '\\S' },
        folioNumber: { type: 'string' },
        description: { type: 'string' },
        paperSize: { type: 'string', enum: ['A4', 'A3', 'A2', 'A1', 'A0'] },
        scale: { type: 'string', minLength: 1, pattern: '\\d+(\\.\\d+)?:\\d+(\\.\\d+)?' },
        standard: { type: 'string', enum: ['GB/T 4728', 'IEC 60617', 'CUSTOM'] },
        parentSheetId: { type: 'string', minLength: 1, pattern: '\\S' },
        sheetKind: { $ref: '#/$defs/sheetKind' },
        order: { type: 'number' },
      },
    },
    terminalBridge: {
      type: 'object',
      additionalProperties: false,
      required: ['fromPortId', 'toPortId'],
      properties: {
        fromPortId: { type: 'string', minLength: 1 },
        toPortId: { type: 'string', minLength: 1 },
        label: { type: 'string' },
        kind: { type: 'string', enum: ['jumper', 'shorting_bar'] },
        groupId: { type: 'string', minLength: 1 },
      },
    },
    devicePort: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'label', 'side', 'offset', 'electricalType'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        label: { type: 'string' },
        side: { $ref: '#/$defs/portSide' },
        offset: { type: 'number', minimum: 0, maximum: 1 },
        electricalType: { $ref: '#/$defs/electricalType' },
        pinNumber: { type: 'string' },
        voltage: { type: 'string' },
        maxCurrentA: { type: 'number' },
        optional: { type: 'boolean' },
        disabled: { type: 'boolean' },
        terminalKind: { $ref: '#/$defs/terminalKind' },
        terminalSide: { type: 'string', enum: ['internal', 'external'] },
      },
    },
    device: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'tag', 'symbolId', 'name', 'category', 'width', 'height', 'x', 'y', 'ports'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        itemKind: { type: 'string', enum: ['electrical', 'annotation'] },
        tag: { type: 'string' },
        symbolId: { type: 'string', minLength: 1 },
        name: { type: 'string' },
        category: { type: 'string' },
        width: { type: 'number', exclusiveMinimum: 0 },
        height: { type: 'number', exclusiveMinimum: 0 },
        x: { type: 'number' },
        y: { type: 'number' },
        rotation: { type: 'number' },
        location: { type: 'string' },
        spec: { type: 'string' },
        manufacturer: { type: 'string' },
        ports: {
          type: 'array',
          items: { $ref: '#/$defs/devicePort' },
        },
        crossRefGroup: { type: 'string' },
        sheetId: { type: 'string' },
        childSheetId: { type: 'string', minLength: 1, pattern: '\\S' },
        bridges: {
          type: 'array',
          items: { $ref: '#/$defs/terminalBridge' },
        },
        meta: { $ref: '#/$defs/metaMap' },
      },
    },
    groupBox: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'label', 'x', 'y', 'width', 'height'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        label: { type: 'string', minLength: 1, pattern: '\\S' },
        description: { type: 'string' },
        sheetId: { type: 'string' },
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number', exclusiveMinimum: 0 },
        height: { type: 'number', exclusiveMinimum: 0 },
        color: { type: 'string' },
        zIndex: { type: 'number' },
        labelDx: { type: 'number' },
        labelDy: { type: 'number' },
        labelFontSize: { type: 'number', minimum: 8, maximum: 48 },
        memberIds: {
          type: 'array',
          minItems: 2,
          uniqueItems: true,
          items: { type: 'string', minLength: 1, pattern: '\\S' },
        },
      },
    },
    crossSheetReference: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'targetSheetId', 'signal', 'x', 'y', 'width', 'height'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        sheetId: { type: 'string' },
        targetSheetId: { type: 'string', minLength: 1, pattern: '\\S' },
        signal: { type: 'string', minLength: 1, pattern: '\\S' },
        targetRef: { type: 'string' },
        interfacePortId: { type: 'string', minLength: 1, pattern: '\\S' },
        linkId: { type: 'string', minLength: 1, pattern: '\\S' },
        direction: { type: 'string', enum: ['left', 'right', 'up', 'down'] },
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number', exclusiveMinimum: 0 },
        height: { type: 'number', exclusiveMinimum: 0 },
        color: { type: 'string' },
      },
    },
    powerBus: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'tag', 'name', 'conductors', 'signalType', 'x', 'y', 'width', 'height'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        tag: { type: 'string', minLength: 1, pattern: '\\S' },
        name: { type: 'string', minLength: 1, pattern: '\\S' },
        sheetId: { type: 'string' },
        conductors: {
          type: 'array',
          minItems: 1,
          items: { type: 'string' },
        },
        signalType: { $ref: '#/$defs/signalType' },
        voltage: { type: 'string' },
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number', exclusiveMinimum: 0 },
        height: { type: 'number', exclusiveMinimum: 0 },
        color: { type: 'string' },
        meta: { $ref: '#/$defs/metaMap' },
        ports: {
          type: 'array',
          items: { $ref: '#/$defs/devicePort' },
        },
      },
    },
    wireEndpoint: {
      type: 'object',
      additionalProperties: false,
      required: ['deviceId', 'portId'],
      properties: {
        deviceId: { type: 'string', minLength: 1 },
        portId: { type: 'string', minLength: 1 },
      },
    },
    wireLabelPosition: {
      type: 'object',
      additionalProperties: false,
      required: ['distance'],
      properties: {
        distance: { type: 'number' },
        offset: {
          oneOf: [{ type: 'number' }, { $ref: '#/$defs/point' }],
        },
        angle: { type: 'number' },
        options: {
          type: 'object',
          additionalProperties: false,
          properties: {
            absoluteDistance: { type: 'boolean' },
            reverseDistance: { type: 'boolean' },
            absoluteOffset: { type: 'boolean' },
            keepGradient: { type: 'boolean' },
            ensureLegibility: { type: 'boolean' },
          },
        },
      },
    },
    wire: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'label', 'source', 'target', 'signalType'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        label: { type: 'string' },
        labelVisible: { type: 'boolean' },
        sheetId: { type: 'string' },
        netId: { type: 'string' },
        source: { $ref: '#/$defs/wireEndpoint' },
        target: { $ref: '#/$defs/wireEndpoint' },
        signalType: { $ref: '#/$defs/signalType' },
        voltage: { type: 'string' },
        gauge: { type: 'string' },
        color: { type: 'string' },
        strokeWidth: { type: 'number', minimum: 0.5, maximum: 12 },
        arrowStart: { type: 'boolean' },
        arrowEnd: { type: 'boolean' },
        shielded: { type: 'boolean' },
        twistedPair: { type: 'boolean' },
        harnessId: { type: 'string' },
        coreId: { type: 'string' },
        routeMode: { type: 'string', enum: ['manhattan', 'orth', 'er'] },
        manualRoute: { type: 'boolean' },
        autoRouted: { type: 'boolean' },
        vertices: {
          type: 'array',
          items: { $ref: '#/$defs/point' },
        },
        labelPosition: { $ref: '#/$defs/wireLabelPosition' },
        notes: { type: 'string' },
      },
    },
    net: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'name', 'signalType'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        name: { type: 'string' },
        signalType: { $ref: '#/$defs/signalType' },
        voltage: { type: 'string' },
        color: { type: 'string' },
        description: { type: 'string' },
      },
    },
    harness: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'tag', 'wireIds'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        tag: { type: 'string' },
        cableType: { type: 'string' },
        shielded: { type: 'boolean' },
        lengthMm: { type: 'number', minimum: 0 },
        wireIds: {
          type: 'array',
          items: { type: 'string' },
        },
        cores: {
          type: 'array',
          items: { $ref: '#/$defs/harnessCore' },
        },
        shield: { $ref: '#/$defs/harnessShield' },
        twistedPairs: {
          type: 'array',
          items: { $ref: '#/$defs/twistedPair' },
        },
        branches: {
          type: 'array',
          items: { $ref: '#/$defs/harnessBranch' },
        },
        connectors: {
          type: 'array',
          items: { $ref: '#/$defs/harnessConnector' },
        },
        notes: { type: 'string' },
      },
    },
    harnessCore: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'number'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        number: { type: 'string', minLength: 1, pattern: '\\S' },
        color: { type: 'string' },
        gauge: { type: 'string' },
        lengthMm: { type: 'number', minimum: 0 },
        wireId: { type: 'string' },
        signalType: { $ref: '#/$defs/signalType' },
        notes: { type: 'string' },
      },
    },
    harnessShield: {
      type: 'object',
      additionalProperties: false,
      required: ['type'],
      properties: {
        type: { type: 'string', enum: ['braid', 'foil', 'spiral', 'drain'] },
        material: { type: 'string' },
        coverage: { type: 'number', minimum: 0, maximum: 100 },
        terminated: { type: 'boolean' },
        groundWireId: { type: 'string' },
      },
    },
    twistedPair: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'coreIds'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        coreIds: {
          type: 'array',
          minItems: 2,
          maxItems: 2,
          items: { type: 'string' },
        },
        twistPitchMm: { type: 'number', exclusiveMinimum: 0 },
        notes: { type: 'string' },
      },
    },
    harnessBranch: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'label', 'coreIds'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        label: { type: 'string', minLength: 1, pattern: '\\S' },
        coreIds: {
          type: 'array',
          minItems: 1,
          items: { type: 'string' },
        },
      },
    },
    harnessConnector: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'side', 'deviceId', 'corePorts'],
      properties: {
        id: { type: 'string', minLength: 1, pattern: '\\S' },
        side: { type: 'string', enum: ['source', 'target'] },
        deviceId: { type: 'string' },
        corePorts: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['coreId', 'portId'],
            properties: {
              coreId: { type: 'string' },
              portId: { type: 'string' },
            },
          },
        },
      },
    },
  },
} as const

let cachedValidator: ValidateFunction | null = null

function getValidator(): ValidateFunction {
  if (!cachedValidator) {
    const ajv = new Ajv2020({ allErrors: true, strictNumbers: true, allowUnionTypes: true })
    cachedValidator = ajv.compile(ELECANVS_DOCUMENT_SCHEMA)
  }
  return cachedValidator
}

function formatSchemaPath(error: ErrorObject): string {
  const segments = error.instancePath
    .split('/')
    .slice(1)
    .map((seg) => seg.replace(/~1/g, '/').replace(/~0/g, '~'))

  let path = ''
  for (const segment of segments) {
    if (/^\d+$/.test(segment)) {
      path += `[${segment}]`
    } else {
      path += path ? `.${segment}` : segment
    }
  }

  if (error.keyword === 'required' && typeof error.params?.missingProperty === 'string') {
    const prop = error.params.missingProperty
    return path ? `${path}.${prop}` : prop
  }

  if (
    error.keyword === 'additionalProperties' &&
    typeof error.params?.additionalProperty === 'string'
  ) {
    const prop = error.params.additionalProperty
    return path ? `${path}.${prop}` : prop
  }

  return path || '$'
}

function formatSchemaMessage(error: ErrorObject): string {
  if (error.keyword === 'const' && error.instancePath === '/schemaVersion') {
    return `不支持的 schemaVersion（期望 "${ELECANVS_SCHEMA_VERSION}"）`
  }
  if (error.keyword === 'required' && typeof error.params?.missingProperty === 'string') {
    return `缺少必填字段: ${error.params.missingProperty}`
  }
  if (error.keyword === 'enum' && Array.isArray(error.params?.allowedValues)) {
    return `非法枚举值（允许: ${error.params.allowedValues.join(', ')}）`
  }
  return error.message ?? `Schema 校验失败 (${error.keyword})`
}

export function validateDocumentSchema(input: unknown): {
  valid: boolean
  issues: SchemaValidationIssue[]
} {
  const validate = getValidator()
  const ok = validate(input)
  if (ok) {
    return { valid: true, issues: [] }
  }
  const issues: SchemaValidationIssue[] = (validate.errors ?? []).map((error) => ({
    path: formatSchemaPath(error),
    keyword: error.keyword,
    message: formatSchemaMessage(error),
  }))
  return { valid: false, issues }
}
