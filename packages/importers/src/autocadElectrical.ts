import { importVendorCsv } from './vendorCsv.js'
import type {
  VendorCsvColumnMapping,
  VendorCsvImportOptions,
  VendorCsvImportResult,
} from './vendorCsv.js'

export type AutocadCsvKind = 'components' | 'wires'

export interface AutocadElectricalCsvOptions extends Omit<VendorCsvImportOptions, 'kind'> {
  kind: AutocadCsvKind
  /** Pre-read header row, when report titles occur before the table header. */
  headers?: string[]
}

export interface AutocadElectricalImportResult extends VendorCsvImportResult {
  kind: AutocadCsvKind
}

/** Common Autodesk AutoCAD Electrical component/report and wire-from/to CSV column aliases. */
export const AUTOCAD_COMPONENT_COLUMNS: VendorCsvColumnMapping = {
  tag: 'CAT',
  name: 'NAME',
  manufacturer: 'MFG',
  spec: 'ASSEMBLY',
  location: 'LOCATION',
  sheetId: 'SHEET',
  category: 'FAMILYNAME',
}
export const AUTOCAD_WIRE_COLUMNS: VendorCsvColumnMapping = {
  wireNumber: 'WIRENO',
  source: 'FROM_COMPONENT',
  sourcePin: 'FROM_PIN',
  target: 'TO_COMPONENT',
  targetPin: 'TO_PIN',
  netId: 'NET',
  gauge: 'WIRE_SIZE',
  color: 'COLOR',
  sheetId: 'SHEET',
}

/**
 * Import common AutoCAD Electrical-style CSV component and wire-number report tables.
 * Tolerant text-table reader only: not the AutoCAD/Accelerate project API or a project file importer.
 */
export function importAutocadElectricalCsv(
  source: string,
  options: AutocadElectricalCsvOptions,
): AutocadElectricalImportResult {
  const lines = source.split(/\r?\n/)
  const headerNeedles =
    options.headers ??
    (options.kind === 'components'
      ? ['CAT', 'TAG', 'INSTANCE', '设备位号', '位号']
      : ['WIRENO', 'WIRE_NUMBER', 'WIRE_NUM', '线号'])
  const start = lines.findIndex((line) =>
    headerNeedles.some((header) =>
      line
        .toUpperCase()
        .split(/[,;\t]/)
        .map((cell) => cell.trim())
        .includes(header.toUpperCase()),
    ),
  )
  if (start > 0) source = lines.slice(start).join('\n')
  const result = importVendorCsv(source, {
    ...options,
    columnMap: options.columnMap,
  })
  return { ...result, kind: options.kind }
}
