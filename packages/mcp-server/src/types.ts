import type { PatchOperation, TerminalKind } from '@elecanvs/ir'
import type { SimpleTerminalKind } from '@elecanvs/terminal-plugin'

export const VERSION = '0.8.0'

export interface ServerOptions {
  root?: string
  readOnly?: boolean
}

export interface ElecanvsError {
  code: string
  message: string
  suggestion?: string
  [key: string]: unknown
}

export interface ToolPayload {
  ok?: boolean
  code?: string
  written?: boolean
  [key: string]: unknown
}

export type TemplateKey =
  | 'blank'
  | '10kv-feeder'
  | 'vfd-cabinet'
  | 'robot-cell'
  | 'sample-10kv'
  | 'sample-robotics'
  | 'sample-cabinet'

export interface SummaryInput {
  path: string
}

export interface TraceInput {
  path: string
  from: string
  port?: string
  to?: string
}

export interface ExplainInput {
  path: string
  device: string
}

export interface SearchSymbolsInput {
  query?: string
  category?: string
  domain?: 'power-secondary' | 'robotics-harness' | 'hybrid' | 'all'
  limit?: number
}

export interface ListDocumentsInput {
  dir?: string
}

export interface CreateInput {
  outPath: string
  template?: TemplateKey
  title?: string
}

export interface ApplyPatchInput {
  path: string
  ops: PatchOperation[]
  write?: boolean
  expectedHash?: string
  expectedRevision?: string
  allowErcErrors?: boolean
}

export interface ExportInput {
  path: string
  format: 'bom' | 'wirelist' | 'wireviz' | 'dxf' | 'kicad-netlist'
  outPath?: string
  overwrite?: boolean
  date?: string
  source?: string
  tool?: string
}

export interface ImportInput {
  format: 'kicad' | 'wireviz' | 'qet'
  inputPath: string
  files?: string[]
  outPath?: string
  title?: string
  scale?: number
  overwrite?: boolean
}

export interface TerminalListInput {
  path: string
}

export interface TerminalInspectInput {
  path: string
  strip: string
}

export interface TerminalCheckInput {
  path: string
  strip?: string
}

export interface TerminalShortingInput {
  path: string
  strip: string
  action?: 'set' | 'add' | 'remove' | 'clear'
  groups?: Array<{
    units: Array<string | number>
    side?: 'internal' | 'external'
    kind?: 'jumper' | 'shorting_bar'
    label?: string
  }>
  text?: string
  groupIds?: string[]
  units?: string[]
  side?: 'internal' | 'external'
  kind?: 'jumper' | 'shorting_bar'
  label?: string
  write?: boolean
  expectedHash?: string
  expectedRevision?: string
  allowErcErrors?: boolean
}

export interface TerminalWriteInput {
  write?: boolean
  expectedHash?: string
  expectedRevision?: string
  allowErcErrors?: boolean
}

export interface TerminalCreateInput extends TerminalWriteInput {
  path: string
  tag: string
  name?: string
  location?: string
  unitCount?: number
  spec?: string
  x?: number
  y?: number
}

export interface TerminalConfigureInput extends TerminalWriteInput {
  path: string
  strip: string
  unitCount?: number
  unitPitch?: number
  inCount?: number
  outCount?: number
  orientation?: 'vertical' | 'horizontal'
  numberStart?: number
  numberPrefix?: string
  numberStep?: number
  kind?: SimpleTerminalKind
  fontSize?: number
  shorting?: Array<{
    units: Array<string | number>
    side?: 'internal' | 'external'
    kind?: 'jumper' | 'shorting_bar'
    label?: string
  }>
}

export interface TerminalAppendInput extends TerminalWriteInput {
  path: string
  strip: string
  count?: number
  kind?: TerminalKind
}

export interface TerminalBridgeInput extends TerminalWriteInput {
  path: string
  strip: string
  action?: 'add' | 'remove'
  fromPortId: string
  toPortId: string
  kind?: 'jumper' | 'shorting_bar'
  label?: string
}

export interface TerminalAutoRenumberInput extends TerminalWriteInput {
  path: string
  strip: string
}

export interface TerminalExportInput {
  path: string
  strip: string
  format?: 'svg' | 'html' | 'markdown' | 'csv'
  outPath?: string
  overwrite?: boolean
  write?: boolean
  expectedHash?: string
  expectedRevision?: string
  allowErcErrors?: boolean
}

export interface Operations {
  summary(input: SummaryInput): Promise<ToolPayload>
  validate(input: SummaryInput): Promise<ToolPayload>
  erc(input: SummaryInput): Promise<ToolPayload>
  trace(input: TraceInput): Promise<ToolPayload>
  explainDevice(input: ExplainInput): Promise<ToolPayload>
  searchSymbols(input: SearchSymbolsInput): Promise<ToolPayload>
  listTemplates(): Promise<ToolPayload>
  listDocuments(input: ListDocumentsInput): Promise<ToolPayload>
  create(input: CreateInput): Promise<ToolPayload>
  applyPatch(input: ApplyPatchInput): Promise<ToolPayload>
  export(input: ExportInput): Promise<ToolPayload>
  import(input: ImportInput): Promise<ToolPayload>
  terminalList(input: TerminalListInput): Promise<ToolPayload>
  terminalInspect(input: TerminalInspectInput): Promise<ToolPayload>
  terminalCheck(input: TerminalCheckInput): Promise<ToolPayload>
  terminalShorting(input: TerminalShortingInput): Promise<ToolPayload>
  terminalCreate(input: TerminalCreateInput): Promise<ToolPayload>
  terminalConfigure(input: TerminalConfigureInput): Promise<ToolPayload>
  terminalAppend(input: TerminalAppendInput): Promise<ToolPayload>
  terminalBridge(input: TerminalBridgeInput): Promise<ToolPayload>
  terminalAutoRenumber(input: TerminalAutoRenumberInput): Promise<ToolPayload>
  terminalExport(input: TerminalExportInput): Promise<ToolPayload>
}
