import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import {
  applyPatchAtomic,
  explainDevice,
  exportBomCsv,
  exportKicadNetlist,
  exportWireListCsv,
  exportWireVizYaml,
  runErc,
  summarizeDocument,
  traceConnectedComponent,
  tracePath,
  validateDocument,
  type DiagramDomain,
  type ElecanvsDocument,
  type ErcIssue,
  type PatchOperation,
} from '@elecanvs/ir'
import {
  exportDxf,
  importKicadSchematic,
  importQetXml,
  importWireVizYaml,
} from '@elecanvs/importers'
import {
  EXTENSION_SYMBOL_PACKS,
  getAllSymbols,
  searchSymbols,
  type SymbolDefinition,
} from '@elecanvs/symbols'
import {
  addTerminalBridge,
  appendTerminals,
  autoRenumberTerminals,
  buildTerminalSchedule,
  configureTerminalStrip,
  createTerminalStrip,
  getTerminalStripSpec,
  TERMINAL_SHORTING_DELETION_SCOPE,
  checkTerminalStrips,
  clearTerminalShortings,
  inspectTerminalStrip,
  listTerminalStrips,
  parseTerminalShortingText,
  removeTerminalBridge,
  removeTerminalShorting,
  renderTerminalStripCsv,
  renderTerminalStripHtml,
  renderTerminalStripMarkdown,
  renderTerminalStripSvg,
  setTerminalShortings,
  type TerminalStripSpec,
  type TerminalShortingGroupInput,
} from '@elecanvs/terminal-plugin'
import { OperationError } from './errors.js'
import { guardOperations, type GuardOptions } from './guard.js'
import { buildTemplate, listTemplates } from './templates.js'
import type {
  ApplyPatchInput,
  CreateInput,
  ExportInput,
  ImportInput,
  Operations,
  SearchSymbolsInput,
  ServerOptions,
  SummaryInput,
  TemplateKey,
  TerminalAppendInput,
  TerminalAutoRenumberInput,
  TerminalBridgeInput,
  TerminalConfigureInput,
  TerminalCreateInput,
  TerminalExportInput,
  TerminalWriteInput,
  ToolPayload,
  TraceInput,
} from './types.js'
import { Workspace } from './workspace.js'

function ercResult(issues: ErcIssue[]) {
  const errors = issues.filter((issue) => issue.severity === 'error')
  const warnings = issues.filter((issue) => issue.severity === 'warning')
  const infos = issues.filter((issue) => issue.severity === 'info')
  return { errors, warnings, infos, total: issues.length, issues }
}

function ercCounts(issues: ErcIssue[]) {
  const result = ercResult(issues)
  return { errors: result.errors.length, warnings: result.warnings.length, total: result.total }
}

function summary(doc: ElecanvsDocument) {
  return { deviceCount: doc.devices.length, wireCount: doc.wires.length, netCount: doc.nets.length }
}

const SKIP_DIRECTORIES = new Set(['node_modules', '.git', 'dist'])

function createRawOperations(options: ServerOptions = {}): Operations {
  const workspace = new Workspace(options)

  const load = (input: string) => workspace.loadDocument(input)

  const writeTerminalMutation = async <T extends { ok?: boolean; code?: string }>(
    input: TerminalWriteInput,
    path: string,
    next: ElecanvsDocument,
    details: T,
  ): Promise<ToolPayload> => {
    const erc = ercResult(runErc(next))
    const preview = { ...details, written: false, erc: ercCounts(erc.issues) }
    if (input.write !== true) return preview
    workspace.assertWritable()
    if (details.ok === false) return { ...preview, code: details.code ?? 'TERMINAL_INVALID' }
    if (erc.errors.length > 0 && input.allowErcErrors !== true) {
      return {
        ...preview,
        ok: false,
        code: 'ERC_ERRORS',
        message: '端子操作产生 ERC error，未写入',
        erc: ercCounts(erc.issues),
        errors: erc.errors,
      }
    }
    const current = await load(path)
    workspace.checkConcurrency(
      current.hash,
      current.doc,
      input.expectedHash,
      input.expectedRevision,
    )
    const written = await workspace.writeDocument(path, next, {
      overwrite: true,
      expectedHash: input.expectedHash,
      expectedRevision: input.expectedRevision,
    })
    return {
      ...details,
      written: true,
      hash: written.hash,
      revision: next.metadata.revision,
      erc: ercCounts(erc.issues),
      ...summary(next),
    }
  }

  const terminalStrip = (doc: ElecanvsDocument, strip: string) => {
    const view = inspectTerminalStrip(doc, strip)
    if (!view) throw new OperationError('STRIP_NOT_FOUND', `未找到端子排: ${strip}`)
    return view
  }

  return {
    async summary(input: SummaryInput) {
      const loaded = await load(input.path)
      return {
        ...summarizeDocument(loaded.doc),
        hash: loaded.hash,
        revision: loaded.doc.metadata.revision,
      }
    },

    async validate(input: SummaryInput) {
      const loaded = await workspace.readText(input.path)
      let parsed: unknown
      try {
        parsed = JSON.parse(loaded.text)
      } catch {
        return {
          valid: false,
          issues: [{ code: 'INVALID_JSON', message: '文件不是有效 JSON', path: '$' }],
        }
      }
      const result = validateDocument(parsed)
      return { valid: result.valid, issues: result.issues }
    },

    async erc(input: SummaryInput) {
      return ercResult(runErc((await load(input.path)).doc))
    },

    async trace(input: TraceInput) {
      const { doc } = await load(input.path)
      if (input.to !== undefined) {
        const result = tracePath(doc, input.from, input.to)
        return result
          ? { found: true, ...result }
          : { found: false, summary: `未找到 ${input.from} 到 ${input.to} 的通路` }
      }
      return { found: true, ...traceConnectedComponent(doc, input.from, input.port) }
    },

    async explainDevice(input) {
      return { text: explainDevice((await load(input.path)).doc, input.device) }
    },

    async searchSymbols(input: SearchSymbolsInput) {
      const library: SymbolDefinition[] = [...getAllSymbols()]
      const ids = new Set(library.map((symbol) => symbol.id))
      for (const pack of EXTENSION_SYMBOL_PACKS) {
        for (const symbol of pack.symbols) {
          if (!ids.has(symbol.id)) {
            ids.add(symbol.id)
            library.push(symbol)
          }
        }
      }
      const limit = Math.max(1, Math.min(50, Math.floor(input.limit ?? 20)))
      const hits = searchSymbols(library, {
        query: input.query,
        category: input.category,
        domain: input.domain as DiagramDomain | 'all' | undefined,
        limit,
      })
      return {
        total: hits.length,
        hits: hits.map(({ symbol, score, matchedFields }) => ({
          id: symbol.id,
          name: symbol.name,
          ...(symbol.nameEn ? { nameEn: symbol.nameEn } : {}),
          category: symbol.category,
          standard: symbol.standard,
          ...(symbol.descriptionZh || symbol.descriptionEn
            ? { description: symbol.descriptionZh ?? symbol.descriptionEn }
            : {}),
          score,
          matchedFields,
          portCount: symbol.ports.length,
        })),
      }
    },

    async listTemplates() {
      return listTemplates()
    },

    async listDocuments(input) {
      const start =
        input.dir === undefined ? workspace.root : await workspace.resolvePath(input.dir)
      const documents: Array<Record<string, unknown>> = []
      let truncated = false
      const walk = async (directory: string) => {
        if (truncated) return
        let entries
        try {
          entries = await readdir(directory, { withFileTypes: true })
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            throw new OperationError('DIRECTORY_NOT_FOUND', '目录不存在', {
              path: workspace.relativePath(directory),
            })
          }
          throw error
        }
        entries.sort((a, b) => a.name.localeCompare(b.name))
        for (const entry of entries) {
          if (truncated) return
          if (entry.isDirectory() && SKIP_DIRECTORIES.has(entry.name)) continue
          if (entry.isSymbolicLink()) continue
          const absolute = path.join(directory, entry.name)
          if (entry.isDirectory()) {
            await walk(absolute)
          } else if (entry.isFile() && entry.name.endsWith('.elecanvs.json')) {
            const relative = workspace.relativePath(absolute)
            const info = await stat(absolute)
            const item: Record<string, unknown> = {
              path: relative,
              modifiedAt: info.mtime.toISOString(),
            }
            try {
              const loaded = await workspace.loadDocument(relative)
              item.title = loaded.doc.title
              item.deviceCount = loaded.doc.devices.length
            } catch (error) {
              item.error = error instanceof OperationError ? error.code : 'READ_FAILED'
            }
            documents.push(item)
            if (documents.length >= 500) truncated = true
          }
        }
      }
      await walk(start)
      return { documents, ...(truncated ? { truncated: true } : {}) }
    },

    async create(input: CreateInput) {
      const key = input.template ?? 'blank'
      const doc = buildTemplate(key as TemplateKey, input.title)
      const result = await workspace.writeDocument(input.outPath, doc, { overwrite: false })
      return {
        outPath: result.outPath,
        title: doc.title,
        ...summary(doc),
        valid: true,
        hash: result.hash,
        written: true,
      }
    },

    async applyPatch(input: ApplyPatchInput): Promise<ToolPayload> {
      if (input.write === true) workspace.assertWritable()
      const loaded = await load(input.path)
      if (!Array.isArray(input.ops)) {
        throw new OperationError('INVALID_ARGUMENT', 'ops 必须是数组')
      }
      const result = applyPatchAtomic(loaded.doc, input.ops as PatchOperation[])
      if (result.applied === 0 && result.errors.length > 0) {
        return {
          applied: 0,
          written: false,
          code: 'PATCH_FAILED',
          errors: result.errors,
          issues: result.issues,
          diff: result.diff,
        }
      }
      const erc = ercResult(runErc(result.document))
      if (input.write !== true) {
        return {
          applied: result.applied,
          written: false,
          diff: result.diff,
          erc: ercCounts(erc.issues),
        }
      }
      if (erc.errors.length > 0 && input.allowErcErrors !== true) {
        return {
          code: 'ERC_ERRORS',
          written: false,
          applied: 0,
          erc: ercCounts(erc.issues),
          errors: erc.errors,
        }
      }
      // Re-read immediately before writing and validate the original file's optimistic concurrency token.
      const current = await load(input.path)
      workspace.checkConcurrency(
        current.hash,
        current.doc,
        input.expectedHash,
        input.expectedRevision,
      )
      const written = await workspace.writeDocument(input.path, result.document, {
        overwrite: true,
        expectedHash: input.expectedHash,
        expectedRevision: input.expectedRevision,
      })
      return {
        applied: result.applied,
        written: true,
        hash: written.hash,
        revision: result.document.metadata.revision,
        diff: result.diff,
        erc: ercCounts(erc.issues),
      }
    },

    async export(input: ExportInput) {
      if (input.outPath !== undefined) workspace.assertWritable()
      const { doc } = await load(input.path)
      let content: string
      switch (input.format) {
        case 'bom':
          content = exportBomCsv(doc)
          break
        case 'wirelist':
          content = exportWireListCsv(doc)
          break
        case 'wireviz':
          content = exportWireVizYaml(doc)
          break
        case 'dxf':
          content = exportDxf(doc)
          break
        case 'kicad-netlist':
          content = exportKicadNetlist(doc, {
            source: input.source,
            date: input.date,
            tool: input.tool,
          })
          break
        default:
          throw new OperationError('INVALID_FORMAT', `不支持的导出格式: ${String(input.format)}`)
      }
      if (input.outPath === undefined) return { format: input.format, content }
      const written = await workspace.writeText(input.outPath, content, {
        overwrite: input.overwrite,
      })
      return {
        format: input.format,
        outPath: written.outPath,
        bytes: written.bytes,
        hash: written.hash,
      }
    },

    async import(input: ImportInput): Promise<ToolPayload> {
      if (input.outPath !== undefined) workspace.assertWritable()
      const source = await workspace.readText(input.inputPath)
      let doc: ElecanvsDocument
      let warnings: string[] | undefined
      try {
        if (input.format === 'wireviz') {
          doc = importWireVizYaml(source.text)
        } else if (input.format === 'qet') {
          doc = importQetXml(source.text)
        } else if (input.format === 'kicad') {
          const sheetFiles: Record<string, string> = {}
          if (input.files !== undefined && !Array.isArray(input.files)) {
            throw new OperationError('INVALID_ARGUMENT', 'files 必须是字符串数组')
          }
          for (const file of input.files ?? []) {
            sheetFiles[file] = (await workspace.readText(file)).text
          }
          const result = importKicadSchematic(source.text, {
            title: input.title,
            scale: input.scale,
            ...(Object.keys(sheetFiles).length > 0 ? { sheetFiles } : {}),
          })
          doc = result.document
          warnings = result.warnings
        } else {
          throw new OperationError('INVALID_FORMAT', `不支持的导入格式: ${String(input.format)}`)
        }
      } catch (error) {
        if (error instanceof OperationError) throw error
        throw new OperationError('IMPORT_FAILED', '导入失败', {
          message: error instanceof Error ? error.message : String(error),
        })
      }
      if (input.title && input.format !== 'kicad') doc.title = input.title
      const validation = validateDocument(doc)
      if (!validation.valid) {
        return { code: 'IMPORT_INVALID', written: false, issues: validation.issues }
      }
      const docSummary = summary(doc)
      const erc = ercCounts(runErc(doc))
      if (input.outPath === undefined) {
        return {
          format: input.format,
          document: doc,
          valid: true,
          summary: docSummary,
          erc,
          warnings,
        }
      }
      if (input.outPath === input.inputPath) {
        throw new OperationError('SAME_TARGET', 'outPath 不能与输入文件相同')
      }
      const written = await workspace.writeDocument(input.outPath, doc, {
        overwrite: input.overwrite,
      })
      return {
        format: input.format,
        outPath: written.outPath,
        summary: docSummary,
        valid: true,
        erc,
        written: true,
        hash: written.hash,
        warnings,
      }
    },

    async terminalList(input) {
      return { strips: listTerminalStrips((await load(input.path)).doc) }
    },

    async terminalInspect(input) {
      const view = inspectTerminalStrip((await load(input.path)).doc, input.strip)
      if (!view) throw new OperationError('STRIP_NOT_FOUND', '未找到端子排', { strip: input.strip })
      return { ...view }
    },

    async terminalCheck(input) {
      const issues = checkTerminalStrips((await load(input.path)).doc, input.strip)
      return ercResult(issues as unknown as ErcIssue[])
    },

    async terminalShorting(input) {
      if (input.write === true) workspace.assertWritable()
      const loaded = await load(input.path)
      const action = input.action ?? 'set'
      const invalid = (
        code: string,
        message: string,
        extra: Record<string, unknown> = {},
      ): ToolPayload => ({
        ok: false,
        action,
        code,
        message,
        written: false,
        ...extra,
      })
      if (!['set', 'add', 'remove', 'clear'].includes(action)) {
        return invalid('SHORTING_INVALID', `未知 action: ${action}`)
      }
      let next = loaded.doc
      let removedBridgeCount = 0
      let addedBridgeCount = 0
      let preservedBridgeCount: number | undefined
      let deletionScope: string | undefined
      let message: string

      if (action === 'clear') {
        const before = inspectTerminalStrip(loaded.doc, input.strip)
        if (!before) return invalid('STRIP_NOT_FOUND', `未找到端子排: ${input.strip}`)
        next = clearTerminalShortings(loaded.doc, input.strip)
        const after = inspectTerminalStrip(next, input.strip)!
        removedBridgeCount = before.bridgeCount - after.bridgeCount
        preservedBridgeCount = after.bridgeCount
        deletionScope = TERMINAL_SHORTING_DELETION_SCOPE
        message = `已清空 ${before.tag} 的插件管理内部短接片，保留 ${preservedBridgeCount} 个其他桥`
      } else if (action === 'remove') {
        const targets: Array<{
          groupId?: string
          units?: string[]
          side?: 'internal' | 'external'
        }> = []
        for (const groupId of input.groupIds ?? []) targets.push({ groupId })
        if (input.units && input.units.length > 0)
          targets.push({ units: input.units, side: input.side })
        if (input.text?.trim()) {
          const parsed = parseTerminalShortingText(input.text)
          if (parsed.errors.length > 0)
            return invalid('SHORTING_INVALID', parsed.errors.join('；'), { errors: parsed.errors })
          for (const group of parsed.groups)
            targets.push({ units: group.units.map(String), side: input.side })
        }
        if (targets.length === 0) {
          return invalid('SHORTING_INVALID', 'remove 需要 groupIds、units 或 text 之一')
        }
        for (const target of targets) {
          const result = removeTerminalShorting(next, input.strip, target)
          if (!result.ok) return invalid(result.code ?? 'SHORTING_NOT_FOUND', result.message)
          next = result.document
          removedBridgeCount += result.removedBridgeCount
        }
        message = `已移除 ${removedBridgeCount} 个短接桥`
      } else {
        if (input.groups === undefined && input.text === undefined) {
          return invalid('SHORTING_INVALID', `${action} 需要 groups 或 text`)
        }
        const groups: TerminalShortingGroupInput[] = []
        const errors: string[] = []
        for (const raw of input.groups ?? []) {
          if (!raw || !Array.isArray(raw.units)) {
            errors.push('每个 group 必须是 { units: [...] }')
            continue
          }
          groups.push({
            units: raw.units.map(String),
            side: raw.side ?? input.side,
            kind: raw.kind ?? input.kind,
            label: raw.label ?? input.label,
          })
        }
        if (input.text !== undefined) {
          const parsed = parseTerminalShortingText(input.text)
          errors.push(...parsed.errors)
          for (const group of parsed.groups) {
            groups.push({
              units: group.units.map(String),
              side: input.side,
              kind: input.kind,
              label: input.label,
            })
          }
        }
        if (errors.length > 0) return invalid('SHORTING_INVALID', errors.join('；'), { errors })
        const result = setTerminalShortings(loaded.doc, input.strip, groups, {
          mode: action === 'add' ? 'merge' : 'replace',
        })
        if (!result.ok) {
          const stripMissing = result.errors.some((error) => error.groupIndex === -1)
          return invalid(stripMissing ? 'STRIP_NOT_FOUND' : 'SHORTING_INVALID', result.message, {
            errors: result.errors,
            suggestion: result.errors.find((error) => error.suggestion)?.suggestion,
          })
        }
        next = result.document
        addedBridgeCount = result.addedBridgeCount
        removedBridgeCount = result.removedBridgeCount
        preservedBridgeCount = result.preservedBridgeCount
        deletionScope = result.deletionScope
        message = result.message
      }

      let hash: string | undefined
      let revision: string | undefined
      if (input.write === true) {
        const erc = ercResult(runErc(next))
        if (erc.errors.length > 0 && input.allowErcErrors !== true) {
          return invalid('ERC_ERRORS', '短接操作产生 ERC error，未写入', {
            erc: ercCounts(erc.issues),
            errors: erc.errors,
          })
        }
        const current = await load(input.path)
        workspace.checkConcurrency(
          current.hash,
          current.doc,
          input.expectedHash,
          input.expectedRevision,
        )
        const written = await workspace.writeDocument(input.path, next, {
          overwrite: true,
          expectedHash: input.expectedHash,
          expectedRevision: input.expectedRevision,
        })
        hash = written.hash
        revision = next.metadata.revision
      }
      const view = inspectTerminalStrip(next, input.strip)!
      const changed = JSON.stringify(loaded.doc) !== JSON.stringify(next)
      return {
        ok: true,
        action,
        changed,
        written: input.write === true,
        shortingGroups: view.shortingGroups,
        bridgeCount: view.bridgeCount,
        shortingGroupCount: view.shortingGroupCount,
        addedBridgeCount,
        removedBridgeCount,
        preservedBridgeCount,
        deletionScope,
        message,
        ...(hash ? { hash } : {}),
        ...(revision ? { revision } : {}),
      }
    },

    async terminalCreate(input: TerminalCreateInput) {
      const loaded = await load(input.path)
      if (!input.tag.trim()) {
        throw new OperationError('TERMINAL_INVALID', '端子排位号不能为空')
      }
      const created = createTerminalStrip(loaded.doc, {
        tag: input.tag,
        name: input.name,
        location: input.location,
        unitCount: input.unitCount ?? 4,
        spec: input.spec,
        x: input.x,
        y: input.y,
      })
      return writeTerminalMutation(input, input.path, created.document, {
        ok: true,
        tag: created.stripDevice.tag,
        deviceId: created.stripDevice.id,
        strip: inspectTerminalStrip(created.document, created.stripDevice.id),
      })
    },

    async terminalConfigure(input: TerminalConfigureInput) {
      const loaded = await load(input.path)
      const numbering: Partial<TerminalStripSpec['numbering']> = {}
      if (input.numberStart !== undefined) numbering.start = input.numberStart
      if (input.numberPrefix !== undefined) numbering.prefix = input.numberPrefix
      if (input.numberStep !== undefined) numbering.step = input.numberStep
      const patch: Partial<TerminalStripSpec> = {}
      if (input.unitCount !== undefined) patch.unitCount = input.unitCount
      if (input.unitPitch !== undefined) patch.unitPitch = input.unitPitch
      if (input.inCount !== undefined) patch.inCount = input.inCount as TerminalStripSpec['inCount']
      if (input.outCount !== undefined)
        patch.outCount = input.outCount as TerminalStripSpec['outCount']
      if (input.orientation !== undefined) patch.orientation = input.orientation
      if (input.kind !== undefined) patch.kind = input.kind
      if (input.fontSize !== undefined) patch.fontSize = input.fontSize
      if (Object.keys(numbering).length > 0)
        patch.numbering = numbering as TerminalStripSpec['numbering']
      const configured = configureTerminalStrip(loaded.doc, input.strip, patch)
      let next = configured.document
      if (configured.ok && input.shorting !== undefined) {
        const shorted = setTerminalShortings(
          next,
          configured.stripDevice?.id ?? input.strip,
          input.shorting,
        )
        if (!shorted.ok) {
          return {
            ok: false,
            code: 'SHORTING_INVALID',
            message: shorted.message,
            errors: shorted.errors,
            written: false,
          }
        }
        next = shorted.document
      }
      return writeTerminalMutation(input, input.path, next, {
        ok: configured.ok,
        message: configured.message,
        blockedPorts: configured.blockedPorts,
        strip: configured.stripDevice
          ? inspectTerminalStrip(next, configured.stripDevice.id)
          : terminalStrip(configured.document, input.strip),
        spec: configured.spec,
      })
    },

    async terminalAppend(input: TerminalAppendInput) {
      const loaded = await load(input.path)
      terminalStrip(loaded.doc, input.strip)
      let next: ElecanvsDocument
      try {
        next = appendTerminals(loaded.doc, input.strip, input.count ?? 1, input.kind)
      } catch (error) {
        throw new OperationError(
          'TERMINAL_INVALID',
          error instanceof Error ? error.message : String(error),
        )
      }
      const strip = terminalStrip(next, input.strip)
      return writeTerminalMutation(input, input.path, next, {
        ok: true,
        strip,
        totalUnits: strip.totalUnits,
      })
    },

    async terminalBridge(input: TerminalBridgeInput) {
      const loaded = await load(input.path)
      terminalStrip(loaded.doc, input.strip)
      let next: ElecanvsDocument
      try {
        next =
          input.action === 'remove'
            ? removeTerminalBridge(loaded.doc, input.strip, input.fromPortId, input.toPortId)
            : addTerminalBridge(
                loaded.doc,
                input.strip,
                input.fromPortId,
                input.toPortId,
                input.kind,
                input.label,
              )
      } catch (error) {
        throw new OperationError(
          'BRIDGE_INVALID',
          error instanceof Error ? error.message : String(error),
        )
      }
      const strip = terminalStrip(next, input.strip)
      return writeTerminalMutation(input, input.path, next, {
        ok: true,
        strip,
        bridgeCount: strip.bridgeCount,
      })
    },

    async terminalAutoRenumber(input: TerminalAutoRenumberInput) {
      const loaded = await load(input.path)
      terminalStrip(loaded.doc, input.strip)
      const next = autoRenumberTerminals(loaded.doc, input.strip)
      const strip = terminalStrip(next, input.strip)
      return writeTerminalMutation(input, input.path, next, {
        ok: true,
        strip,
        spec: getTerminalStripSpec(next.devices.find((device) => device.id === strip.deviceId)!),
      })
    },

    async terminalExport(input: TerminalExportInput) {
      const loaded = await load(input.path)
      const view = terminalStrip(loaded.doc, input.strip)
      const format = input.format ?? 'svg'
      const scheduleStrip =
        format === 'csv'
          ? buildTerminalSchedule(loaded.doc).strips.find(
              (strip) => strip.deviceId === view.deviceId,
            )
          : undefined
      if (format === 'csv' && !scheduleStrip) {
        throw new OperationError('STRIP_NOT_FOUND', `未找到端子排: ${input.strip}`)
      }
      const content =
        format === 'svg'
          ? renderTerminalStripSvg(view)
          : format === 'html'
            ? renderTerminalStripHtml(view)
            : format === 'csv'
              ? renderTerminalStripCsv(scheduleStrip!)
              : renderTerminalStripMarkdown(view)
      const result: ToolPayload = {
        ok: true,
        format,
        content,
        written: false,
        hash: loaded.hash,
        ...(input.outPath !== undefined ? { path: input.outPath } : {}),
      }
      if (input.outPath === undefined) return result
      if (
        (await workspace.resolvePath(input.path)) === (await workspace.resolvePath(input.outPath))
      ) {
        throw new OperationError('SAME_TARGET', '导出输出不能覆盖输入文档', {
          path: input.outPath,
        })
      }
      if (input.write !== true) return result
      workspace.assertWritable()
      const erc = ercResult(runErc(loaded.doc))
      if (erc.errors.length > 0 && input.allowErcErrors !== true) {
        return {
          ...result,
          ok: false,
          code: 'ERC_ERRORS',
          message: '文档存在 ERC error，未写入导出文件',
          erc: ercCounts(erc.issues),
          errors: erc.errors,
        }
      }
      workspace.checkConcurrency(
        loaded.hash,
        loaded.doc,
        input.expectedHash,
        input.expectedRevision,
      )
      const written = await workspace.writeText(input.outPath, content, {
        overwrite: input.overwrite,
      })
      return { ...result, written: true, path: written.outPath, hash: written.hash }
    },
  }
}

export function createOperations(options: GuardOptions = {}): Operations {
  const workspace = new Workspace(options)
  return guardOperations(createRawOperations(options), workspace, options)
}
