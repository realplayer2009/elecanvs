import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { enShortcuts, zhShortcuts } from './i18nShortcuts.js'
import { EN_PHRASES } from './i18nEnPhrases.js'

export type Lang = 'zh' | 'en'

const STORAGE_KEY = 'elecanvs.lang'

const zh = {
  ...zhShortcuts,
  // Top bar
  'topbar.newCanvas': '新建',
  'topbar.newCanvasTitle': '新建空白画布',
  'topbar.docTitleAria': '图纸名称',
  'topbar.docTitleTitle': '编辑图纸名称',
  'topbar.sampleAria': '选择图纸来源',
  'topbar.sampleCurrent': '当前：{title}',
  'topbar.sample10kv': '示例：10kV 二次分合闸与 CT 回路',
  'topbar.sampleCabinet': '示例：柜内端子接线图（GB/T 4728）',
  'topbar.sampleRobotics': '示例：机器人内部线束（24V/急停/CAN）',
  'topbar.sampleLdB10': '示例：LD-B10 现场端子接线图',
  'topbar.sampleNested': '示例：层级柜内端子接线图',
  'topbar.routeTitle': '走线算法',
  'topbar.routeManhattan': '避障正交 (Manhattan)',
  'topbar.routeOrth': '标准正交 (Orth)',
  'topbar.routeEr': '兼容正交（ER）',
  'topbar.undo': '撤销',
  'topbar.redo': '重做',
  'topbar.addText': '文字',
  'topbar.layout': '布局',
  'topbar.layoutTitle': 'ELK 自动正交布局',
  'topbar.layoutBusy': '布局中…',
  'topbar.zoomIn': '放大',
  'topbar.zoomOut': '缩小',
  'topbar.zoomFit': '适配画布',
  'topbar.exportSvg': '导出 SVG',
  'topbar.exportPng': '导出 PNG',
  'topbar.exportPdf': '导出 PDF',
  'topbar.history': '版本历史',
  'topbar.historyTitle': '版本历史：保存 / 对比 / 回退快照',
  'topbar.saveProject': '保存项目',
  'topbar.saveProjectTitle': '保存项目包 (.elecanvs)，包含图纸、自定义符号与校验和',
  'io.exportXlsx': '导出 XLSX',
  'topbar.language': 'EN',
  'topbar.languageTitle': 'Switch to English',
  'topbar.shortcuts': '快捷键',
  'topbar.shortcutsTitle': '键盘快捷键 (?)',
  'topbar.gridOn': '吸附 1px',
  'topbar.gridOff': '自由移动',
  'topbar.gridTitle': '切换 1px 网格吸附',
  'topbar.export': '导出',
  'topbar.more': '更多',
  'topbar.moreTitle': '更多操作',
  'topbar.templates': '入门模板',
  'topbar.templatesTitle': '从入门模板新建图纸',
  'topbar.importExport': '导入 / 导出',
  'topbar.commands': '命令面板',
  'topbar.commandsTitle': '搜索并执行命令 (⌘/Ctrl+K)',
  'topbar.focusMode': '专注模式',
  'topbar.focusModeTitle': '同时收起左右侧栏 (⌘/Ctrl+\\)',
  'topbar.themeToDark': '切换深色主题',
  'topbar.themeToLight': '切换浅色主题',
  'shell.symbols': '符号库',
  'shell.sheets': '图纸目录',
  'shell.leftSidebar': '左侧栏',
  'shell.rightSidebar': '右侧栏',
  'shell.collapseLeft': '收起左侧栏',
  'shell.toggleLeft': '切换左侧栏',
  'shell.collapseRight': '收起右侧栏',
  'shell.toggleRight': '切换右侧栏',
  'shell.expandLeft': '展开左侧栏',
  'shell.expandRight': '展开右侧栏',
  'shell.resizeLeft': '调整左侧栏宽度',
  'shell.resizeRight': '调整右侧栏宽度',
  'shell.inspector': '属性与检查',
  'canvas.minimapShow': '显示小地图',
  'canvas.minimapHide': '隐藏小地图',
  'canvas.viewControls': '画布视图控制',
  'commandPalette.title': '命令面板',
  'commandPalette.placeholder': '搜索命令、示例或设置…',
  'commandPalette.empty': '没有匹配的命令',
  'commandPalette.hint': '↑↓ 选择 · Enter 执行 · Esc 关闭',
  'commandPalette.group.file': '文件与导出',
  'commandPalette.group.examples': '示例图纸',
  'commandPalette.group.view': '视图与布局',
  'commandPalette.group.panels': '侧栏与面板',
  'commandPalette.group.history': '历史与帮助',
  'commandPalette.group.settings': '语言与主题',
  'commandPalette.showSymbols': '显示符号库',
  'commandPalette.showSheets': '显示图纸目录',
  'commandPalette.toggleLeft': '切换左侧栏',
  'commandPalette.toggleRight': '切换右侧栏',
  // Sidebar / palette
  'palette.title': '符号库（IEC / GB/T）',
  'palette.searchPlaceholder': '搜索断路器、线圈、CT、伺服…',
  'palette.searchAria': '搜索符号（支持中文、English、拼音、缩写）',
  'palette.textCat': '文字标注',
  'palette.textTool': '文字注释',
  'palette.textToolTitle': '添加可编辑文字注释',
  'palette.annotations': '标注工具',
  'palette.annotationsHint': '放置说明点或文字注释，不参与电气连通',
  'palette.notePoint': '说明点',
  'palette.notePointTitle': '添加说明点：空心/实心小圆点 + 可编辑说明文字',
  'palette.empty': '未找到与「{query}」匹配的符号',
  'palette.clearSearch': '清空搜索',
  'palette.favoritesOnly': '收藏 ({n})',
  'palette.recentOnly': '最近使用 ({n})',
  'palette.recentTitle': '仅显示最近添加到画布的符号',
  'palette.advancedFilters': '高级筛选',
  'palette.showFilters': '展开高级筛选',
  'palette.hideFilters': '收起高级筛选',
  'palette.filterGroupAria': '分类与标准筛选',
  'palette.groups.power': '电源与配电',
  'palette.groups.control': '控制与保护',
  'palette.groups.electronics': '电子与机器人',
  'palette.groups.cabinet': '柜体与接线',
  'palette.groups.custom': '自定义与扩展',
  'palette.groups.recent': '最近使用',
  'palette.collapseGroup': '折叠{name}',
  'palette.expandGroup': '展开{name}',
  'palette.noRecent': '还没有最近使用的符号，点击或拖入一个符号即可记录。',
  'palette.allCategories': '全部分类',
  'palette.allStandards': '全部标准',
  'palette.allDomains': '全部领域',
  'palette.favorites': '收藏',
  'palette.addFavorite': '收藏 {name}',
  'palette.removeFavorite': '取消收藏 {name}',
  'palette.cardTitle': '点击或拖拽到画布 ({standard})',
  'palette.detailsTitle': '元器件说明',
  'palette.closeDetails': '关闭说明',
  'palette.addToCanvas': '添加到画布',
  'palette.docZh': '中文说明',
  'palette.docEn': 'English',
  'palette.aliases': '别名 / 检索词',
  'palette.ports': '端口',
  'palette.defaultTag': '默认位号前缀',
  'palette.category': '分类',
  'palette.domain': '领域',
  'palette.standard': '标准',
  'palette.spec': '默认规格',
  'palette.itemKind': '图元类型',
  'palette.customTag': '自定义',
  'palette.import': '导入符号文件',
  'palette.importTitle':
    '支持 JSON 自定义符号/符号包、KiCad .kicad_sym、QElectroTech .elmt 与 SVG（SVG 自动生成两端端口）',
  'palette.packs': '扩展符号包',
  'palette.packsHint': '一键安装，安装后作为自定义符号保存在项目中',
  'palette.packInstall': '安装 {n} 个',
  'palette.packInstalled': '已安装',
  'palette.packPartial': '已安装 {done}/{total}',
  'palette.importedNothing': '没有从所选文件中解析出可导入的符号',
  'palette.importOk': '已导入自定义符号：{name}',
  'palette.importError': '自定义符号导入失败：{reason}',
  'palette.importMany': '已导入 {n} 个自定义符号',
  'palette.removeCustom': '删除自定义符号 {name}',
  'palette.removeCustomInUse':
    '无法删除：该自定义符号仍被 {n} 个设备使用，请先删除或替换这些设备。',
  'palette.noFavorites': '还没有收藏。点击符号卡片右上角的星标即可收藏。',
  'palette.resultCount': '匹配 {n} 个符号',
  'palette.hint': '点击添加 · 拖拽到画布 · 点击右上角 ⓘ 查看说明',
  'generic.saveToLibrary': '保存到元件库',
  'generic.saveNeedsPort': '通用元件至少需要一个端口才能保存到元件库。',
  'generic.savedToLibrary': '已保存到元件库：{name}',
  'generic.saveToLibraryFailed': '保存到元件库失败：{reason}',
  'generic.minPortSpacing': '最小端口间距',
  'generic.minPortSpacingHint': '同侧端口至少保持 {n} px 距离；当前侧别最多 {capacity} 个端口。',
  'generic.spacingCapacityError':
    '无法设置该间距：现有端口超过当前尺寸可容纳的数量，请先增大元件或减少端口。',
  'generic.spacingUpdated': '最小端口间距已设为 {n} px',
  'generic.portCapacityError': '该侧端口已达上限，请增大元件、减小最小间距或选择其他侧。',
  'generic.addPort': '添加端口',
  // Sheet tabs
  'sheet.barLabel': '图纸页',
  'sheet.scrollLeft': '向左滚动页签',
  'sheet.scrollRight': '向右滚动页签',
  'sheet.add': '新建图纸页',
  'sheet.delete': '删除图纸页 {id}',
  'sheet.duplicate': '复制图纸页 {id}',
  'sheet.moveLeft': '左移图纸页 {id}',
  'sheet.moveRight': '右移图纸页 {id}',
  'sheet.renameHint': '双击重命名',
  'sheet.dragHint': '拖拽排序',
  'sheet.confirmTitle': '删除图纸页',
  'sheet.confirmBody':
    '确定删除图纸页「{name}」({id}) 吗？该页包含 {count} 个图元，关联的导线与引用将一并处理；此操作可以通过撤销恢复。',
  'sheet.confirmRefs': '该页被其他图纸页引用 {n} 次，删除后这些跨页引用会失效。',
  'sheet.confirmDelete': '删除',
  'sheet.cancel': '取消',
  'sheet.defaultName': '主图纸',
  // Inspector tabs
  'tab.props': '属性',
  'tab.trace': '追踪',
  'tab.erc': 'ERC',
  'tab.terminal': '端子排',
  'tab.relay': '继电器组',
  'tab.short.relay': '继电器',
  'tab.ai': 'AI 补丁',
  'tab.io': '导入导出',
  'tab.short.props': '属性',
  'tab.short.trace': '追踪',
  'tab.short.erc': 'ERC',
  'tab.short.terminal': '端子',
  'tab.short.ai': 'AI',
  'tab.short.io': '导入',
  'props.emptyMessage': '在画布中选择元件、导线或分组，即可查看和编辑属性。',
  'props.documentSettings': '图纸设置',
  'inspector.aria': '右侧面板',
  // Sheet properties
  'sheetProps.title': '图纸页属性',
  'sheetProps.name': '图名',
  'sheetProps.folio': '图号',
  'sheetProps.description': '说明',
  'sheetProps.paper': '图幅',
  'sheetProps.scale': '比例',
  'sheetProps.standard': '标准',
  'sheetProps.standardDefault': '跟随文档（{standard}）',
  'sheetProps.descriptionPlaceholder': '这一页画什么？',
  'sheetProps.folioPlaceholder': '如 E-01',
  'sheetProps.scalePlaceholder': '如 1:1、1:10',
  'sheetProps.actions': '页面操作',
  'sheetProps.emptyNote': '未选中图元时显示当前图纸页属性；点击画布中的设备或导线可编辑其属性。',
  'sheetProps.scaleInvalid': '比例格式无效，应为如 1:10 或 2:1',
  'sheetProps.folioShort': '第 {folio} 张',
  'sheetProps.unset': '未设置',
  'sheetProps.duplicate': '复制本页',
  'sheetProps.moveLeft': '左移',
  'sheetProps.moveRight': '右移',
  // Align / distribute toolbar
  'align.barLabel': '选中对象对齐工具',
  'align.left': '左对齐',
  'align.centerH': '水平居中',
  'align.right': '右对齐',
  'align.top': '顶对齐',
  'align.middleV': '垂直居中',
  'align.bottom': '底对齐',
  'align.distributeH': '水平等距分布',
  'align.distributeV': '垂直等距分布',
  'align.selected': '已选 {n} 个图元',
  'align.hint': 'Shift / ⌘ 多选或框选；方向键微调',
  // Device / wire combo
  'combo.create': '创建组合',
  'combo.detach': '取消组合',
  'combo.createTitle': '将选中的元件与导线组合为一个整体（移动、复制、删除同步）',
  'combo.detachTitle': '取消组合，保留所有成员',
  // Canvas overlay & status bar
  'canvas.empty': '当前图纸页（{id} · {name}）为空，可从左侧符号库点击或拖拽图元到此页',
  'canvas.traceHighlight': '追踪高亮：{devices} 设备 / {wires} 导线',
  'canvas.clearHighlight': '清除高亮',
  'canvas.diffPreview': 'Diff 预览：{summary}',
  'canvas.apply': '应用',
  'canvas.cancel': '取消',
  'canvas.incoming': '↪ 来自 {source}：{signal}',
  'canvas.backTo': '返回 {source}',
  'statusbar.counts': '{standard} · 设备 {devices} · 导线 {wires} · ERC {errors}{warnings} 告警',
  'statusbar.ready': '就绪：点击或拖拽左侧符号到画布，拖拽蓝点端口可直接正交接线。',
  'statusbar.errors': '{n} 错误 / ',
  'statusbar.aligned': '已对齐 {n} 个图元（{mode}）',
  'statusbar.distributed': '已等距分布 {n} 个图元（{mode}）',
  'statusbar.needMulti': '请先按住 Shift / ⌘ 多选至少 2 个节点，或框选后再对齐',
  'statusbar.sheetUpdated': '已更新图纸页 {id} 的属性',
  'statusbar.sheetDuplicated': '已复制图纸页 {id} 为 {newId}',
  'statusbar.sheetMoved': '已移动图纸页 {id} 的顺序',
  'statusbar.sheetOrderSaved': '已调整图纸页顺序',
  'statusbar.gridOn': '网格吸附已开启（1px）',
  'statusbar.gridOff': '网格吸附已关闭（自由移动）',
  'statusbar.lang': '界面语言已切换为 English',
  'statusbar.langZh': '界面语言已切换为中文',
  'statusbar.nudged': '已移动选中节点',
  'statusbar.helpOpen': '快捷键列表已打开（按 ? 或 Esc 关闭）',
} as const

export type MessageKey = keyof typeof zh

const en: Record<MessageKey, string> = {
  ...enShortcuts,
  'topbar.newCanvas': 'New',
  'topbar.newCanvasTitle': 'New blank canvas',
  'topbar.docTitleAria': 'Drawing title',
  'topbar.docTitleTitle': 'Edit drawing title',
  'topbar.sampleAria': 'Choose drawing source',
  'topbar.sampleCurrent': 'Current: {title}',
  'topbar.sample10kv': 'Sample: 10 kV secondary trip & CT circuits',
  'topbar.sampleCabinet': 'Sample: cabinet terminal wiring (GB/T 4728)',
  'topbar.sampleRobotics': 'Sample: robot harness (24 V / E-stop / CAN)',
  'topbar.sampleLdB10': 'Sample: LD-B10 field terminal wiring',
  'topbar.sampleNested': 'Sample: nested cabinet terminal wiring',
  'topbar.routeTitle': 'Routing algorithm',
  'topbar.routeManhattan': 'Obstacle-avoiding orthogonal (Manhattan)',
  'topbar.routeOrth': 'Orthogonal (Orth)',
  'topbar.routeEr': 'Compatible orthogonal (ER)',
  'topbar.undo': 'Undo',
  'topbar.redo': 'Redo',
  'topbar.addText': 'Text',
  'topbar.layout': 'Layout',
  'topbar.layoutTitle': 'ELK automatic orthogonal layout',
  'topbar.layoutBusy': 'Laying out…',
  'topbar.zoomIn': 'Zoom in',
  'topbar.zoomOut': 'Zoom out',
  'topbar.zoomFit': 'Fit to canvas',
  'topbar.exportSvg': 'Export SVG',
  'topbar.exportPng': 'Export PNG',
  'topbar.exportPdf': 'Export PDF',
  'topbar.history': 'Version history',
  'topbar.historyTitle': 'Version history: save / compare / restore snapshots',
  'topbar.saveProject': 'Save project',
  'topbar.saveProjectTitle':
    'Save project package (.elecanvs) with document, custom symbols and checksums',
  'io.exportXlsx': 'Export XLSX',
  'topbar.language': '中文',
  'topbar.languageTitle': '切换到中文界面',
  'topbar.shortcuts': 'Keys',
  'topbar.shortcutsTitle': 'Keyboard shortcuts (?)',
  'topbar.gridOn': 'Snap 1px',
  'topbar.gridOff': 'Free move',
  'topbar.gridTitle': 'Toggle 1px grid snapping',
  'topbar.export': 'Export',
  'topbar.more': 'More',
  'topbar.moreTitle': 'More actions',
  'topbar.templates': 'Templates',
  'topbar.templatesTitle': 'Create a drawing from a starter template',
  'topbar.importExport': 'Import / Export',
  'topbar.commands': 'Commands',
  'topbar.commandsTitle': 'Search and run commands (⌘/Ctrl+K)',
  'topbar.focusMode': 'Focus mode',
  'topbar.focusModeTitle': 'Collapse both sidebars (⌘/Ctrl+\\)',
  'topbar.themeToDark': 'Switch to dark theme',
  'topbar.themeToLight': 'Switch to light theme',
  'shell.symbols': 'Symbols',
  'shell.sheets': 'Sheets',
  'shell.leftSidebar': 'Left sidebar',
  'shell.rightSidebar': 'Right sidebar',
  'shell.collapseLeft': 'Collapse left sidebar',
  'shell.toggleLeft': 'Toggle left sidebar',
  'shell.collapseRight': 'Collapse right sidebar',
  'shell.toggleRight': 'Toggle right sidebar',
  'shell.expandLeft': 'Expand left sidebar',
  'shell.expandRight': 'Expand right sidebar',
  'shell.resizeLeft': 'Resize left sidebar',
  'shell.resizeRight': 'Resize right sidebar',
  'shell.inspector': 'Properties & checks',
  'canvas.minimapShow': 'Show minimap',
  'canvas.minimapHide': 'Hide minimap',
  'canvas.viewControls': 'Canvas view controls',
  'commandPalette.title': 'Command palette',
  'commandPalette.placeholder': 'Search commands, samples or settings…',
  'commandPalette.empty': 'No matching commands',
  'commandPalette.hint': '↑↓ to navigate · Enter to run · Esc to close',
  'commandPalette.group.file': 'File & export',
  'commandPalette.group.examples': 'Sample drawings',
  'commandPalette.group.view': 'View & layout',
  'commandPalette.group.panels': 'Sidebars & panels',
  'commandPalette.group.history': 'History & help',
  'commandPalette.group.settings': 'Language & theme',
  'commandPalette.showSymbols': 'Show symbol library',
  'commandPalette.showSheets': 'Show sheet tree',
  'commandPalette.toggleLeft': 'Toggle left sidebar',
  'commandPalette.toggleRight': 'Toggle right sidebar',
  'palette.title': 'Symbol library (IEC / GB/T)',
  'palette.searchPlaceholder': 'Search breaker, coil, CT, servo…',
  'palette.searchAria': 'Search symbols (Chinese, English, pinyin, abbreviations)',
  'palette.textCat': 'Annotations',
  'palette.textTool': 'Text note',
  'palette.textToolTitle': 'Add an editable text annotation',
  'palette.annotations': 'Annotation tools',
  'palette.annotationsHint': 'Place a note point or text note; not electrically connected',
  'palette.notePoint': 'Note point',
  'palette.notePointTitle': 'Add a note point: hollow/solid dot with editable explanation text',
  'palette.empty': 'No symbols match “{query}”',
  'palette.clearSearch': 'Clear search',
  'palette.favoritesOnly': 'Favorites ({n})',
  'palette.recentOnly': 'Recent ({n})',
  'palette.recentTitle': 'Show only symbols recently added to the canvas',
  'palette.advancedFilters': 'Advanced filters',
  'palette.showFilters': 'Show advanced filters',
  'palette.hideFilters': 'Hide advanced filters',
  'palette.filterGroupAria': 'Category and standard filters',
  'palette.groups.power': 'Power & distribution',
  'palette.groups.control': 'Control & protection',
  'palette.groups.electronics': 'Electronics & robotics',
  'palette.groups.cabinet': 'Cabinet & wiring',
  'palette.groups.custom': 'Custom & extensions',
  'palette.groups.recent': 'Recently used',
  'palette.collapseGroup': 'Collapse {name}',
  'palette.expandGroup': 'Expand {name}',
  'palette.noRecent': 'No recently used symbols yet. Click or drag a symbol to record it here.',
  'palette.allCategories': 'All categories',
  'palette.allStandards': 'All standards',
  'palette.allDomains': 'All domains',
  'palette.favorites': 'Favorite',
  'palette.addFavorite': 'Add {name} to favorites',
  'palette.removeFavorite': 'Remove {name} from favorites',
  'palette.cardTitle': 'Click or drag to canvas ({standard})',
  'palette.detailsTitle': 'Component details',
  'palette.closeDetails': 'Close details',
  'palette.addToCanvas': 'Add to canvas',
  'palette.docZh': '中文说明',
  'palette.docEn': 'English',
  'palette.aliases': 'Aliases / search terms',
  'palette.ports': 'Ports',
  'palette.defaultTag': 'Default tag prefix',
  'palette.category': 'Category',
  'palette.domain': 'Domain',
  'palette.standard': 'Standard',
  'palette.spec': 'Default spec',
  'palette.itemKind': 'Item kind',
  'palette.customTag': 'Custom',
  'palette.import': 'Import symbol file',
  'palette.importTitle':
    'JSON custom symbols/packs, KiCad .kicad_sym, QElectroTech .elmt and SVG (two edge ports generated for SVG)',
  'palette.packs': 'Symbol packs',
  'palette.packsHint':
    'One-click install; installed symbols are saved as custom symbols in the project',
  'palette.packInstall': 'Install {n}',
  'palette.packInstalled': 'Installed',
  'palette.packPartial': '{done}/{total} installed',
  'palette.importedNothing': 'No importable symbols were found in the selected files',
  'palette.importOk': 'Custom symbol imported: {name}',
  'palette.importError': 'Custom symbol import failed: {reason}',
  'palette.importMany': 'Imported {n} custom symbols',
  'palette.removeCustom': 'Remove custom symbol {name}',
  'palette.removeCustomInUse':
    'Cannot remove: this custom symbol is still used by {n} device(s). Remove or replace them first.',
  'palette.noFavorites': 'No favorites yet. Click the star on a symbol card to save it here.',
  'palette.resultCount': '{n} symbols',
  'palette.hint': 'Click to add · drag to canvas · ⓘ for details',
  'generic.saveToLibrary': 'Save to library',
  'generic.saveNeedsPort': 'Add at least one port before saving the component to the library.',
  'generic.savedToLibrary': 'Saved to library: {name}',
  'generic.saveToLibraryFailed': 'Could not save to library: {reason}',
  'generic.minPortSpacing': 'Minimum port spacing',
  'generic.minPortSpacingHint':
    'Ports on the same side stay at least {n} px apart; this side currently fits {capacity} ports.',
  'generic.spacingCapacityError':
    'Cannot apply this spacing: the current ports no longer fit. Increase the component size or remove ports first.',
  'generic.spacingUpdated': 'Minimum port spacing set to {n} px',
  'generic.portCapacityError':
    'This side is at capacity. Increase the component size, reduce minimum spacing, or choose another side.',
  'generic.addPort': 'Add port',
  'sheet.barLabel': 'Drawing sheets',
  'sheet.scrollLeft': 'Scroll tabs left',
  'sheet.scrollRight': 'Scroll tabs right',
  'sheet.add': 'New sheet',
  'sheet.delete': 'Delete sheet {id}',
  'sheet.duplicate': 'Duplicate sheet {id}',
  'sheet.moveLeft': 'Move sheet {id} left',
  'sheet.moveRight': 'Move sheet {id} right',
  'sheet.renameHint': 'double-click to rename',
  'sheet.dragHint': 'drag to reorder',
  'sheet.confirmTitle': 'Delete sheet',
  'sheet.confirmBody':
    'Delete sheet “{name}” ({id})? It contains {count} items; attached wires and references will be handled too. You can undo this.',
  'sheet.confirmRefs':
    'This sheet is referenced {n} time(s) by other sheets; those cross-sheet references will break.',
  'sheet.confirmDelete': 'Delete',
  'sheet.cancel': 'Cancel',
  'sheet.defaultName': 'Main sheet',
  'tab.props': 'Properties',
  'tab.trace': 'Trace',
  'tab.erc': 'ERC',
  'tab.terminal': 'Terminals',
  'tab.relay': 'Relay banks',
  'tab.short.relay': 'Relays',
  'tab.ai': 'AI patch',
  'tab.io': 'Import / Export',
  'tab.short.props': 'Props',
  'tab.short.trace': 'Trace',
  'tab.short.erc': 'ERC',
  'tab.short.terminal': 'Terms',
  'tab.short.ai': 'AI',
  'tab.short.io': 'I/O',
  'props.emptyMessage':
    'Select a component, wire, or group on the canvas to view and edit its properties.',
  'props.documentSettings': 'Drawing settings',
  'inspector.aria': 'Inspector',
  'sheetProps.title': 'Sheet properties',
  'sheetProps.name': 'Sheet title',
  'sheetProps.folio': 'Folio no.',
  'sheetProps.description': 'Description',
  'sheetProps.paper': 'Paper size',
  'sheetProps.scale': 'Scale',
  'sheetProps.standard': 'Standard',
  'sheetProps.standardDefault': 'Document default ({standard})',
  'sheetProps.descriptionPlaceholder': 'What is drawn on this sheet?',
  'sheetProps.folioPlaceholder': 'e.g. E-01',
  'sheetProps.scalePlaceholder': 'e.g. 1:1, 1:10',
  'sheetProps.actions': 'Sheet actions',
  'sheetProps.emptyNote':
    'With nothing selected, the current sheet’s properties are shown here. Click a device or wire to edit its own properties.',
  'sheetProps.scaleInvalid': 'Invalid scale — use a value such as 1:10 or 2:1',
  'sheetProps.folioShort': 'Sheet {folio}',
  'sheetProps.unset': 'Not set',
  'sheetProps.duplicate': 'Duplicate sheet',
  'sheetProps.moveLeft': 'Move left',
  'sheetProps.moveRight': 'Move right',
  'align.barLabel': 'Align and distribute selected items',
  'align.left': 'Align left',
  'align.centerH': 'Align horizontal centers',
  'align.right': 'Align right',
  'align.top': 'Align top',
  'align.middleV': 'Align vertical centers',
  'align.bottom': 'Align bottom',
  'align.distributeH': 'Distribute horizontally',
  'align.distributeV': 'Distribute vertically',
  'align.selected': '{n} selected',
  'align.hint': 'Shift / ⌘ multi-select or rubber-band; arrow keys nudge',
  'combo.create': 'Group',
  'combo.detach': 'Ungroup',
  'combo.createTitle':
    'Group the selected components and wires into one unit (move, copy, delete together)',
  'combo.detachTitle': 'Ungroup while keeping every member',
  'canvas.empty':
    'Sheet {id} · {name} is empty. Click or drag symbols from the left palette onto this sheet.',
  'canvas.traceHighlight': 'Trace highlight: {devices} devices / {wires} wires',
  'canvas.clearHighlight': 'Clear highlight',
  'canvas.diffPreview': 'Diff preview: {summary}',
  'canvas.apply': 'Apply',
  'canvas.cancel': 'Cancel',
  'canvas.incoming': '↪ from {source}: {signal}',
  'canvas.backTo': 'Back to {source}',
  'statusbar.counts':
    '{standard} · {devices} devices · {wires} wires · ERC {errors}{warnings} warnings',
  'statusbar.ready':
    'Ready: click or drag symbols from the left onto the canvas; drag a blue port dot to route an orthogonal wire.',
  'statusbar.errors': '{n} errors / ',
  'statusbar.aligned': 'Aligned {n} items ({mode})',
  'statusbar.distributed': 'Distributed {n} items ({mode})',
  'statusbar.needMulti':
    'Shift / ⌘ click or rubber-band to select at least 2 nodes before aligning',
  'statusbar.sheetUpdated': 'Updated properties of sheet {id}',
  'statusbar.sheetDuplicated': 'Duplicated sheet {id} as {newId}',
  'statusbar.sheetMoved': 'Moved sheet {id}',
  'statusbar.sheetOrderSaved': 'Sheet order updated',
  'statusbar.gridOn': 'Grid snapping on (1px)',
  'statusbar.gridOff': 'Grid snapping off (free move)',
  'statusbar.lang': 'Interface language switched to English',
  'statusbar.langZh': '界面语言已切换为中文',
  'statusbar.nudged': 'Moved selected nodes',
  'statusbar.helpOpen': 'Shortcut list opened (press ? or Esc to close)',
}

// Kept in a stable holder so plain functions (outside React) can localize too.
// It is only written from the provider's effect, never during render.
const activeLangHolder: { current: Lang } = { current: 'zh' }

function interpolate(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text
  let out = text
  for (const [name, value] of Object.entries(vars)) {
    out = out.replaceAll(`{${name}}`, String(value))
  }
  return out
}

/** Translate a Chinese UI phrase to the currently active interface language. Safe outside React components. */
export function localize(zhText: string, vars?: Record<string, string | number>): string {
  const text = activeLangHolder.current === 'en' ? (EN_PHRASES[zhText] ?? zhText) : zhText
  return interpolate(text, vars)
}

const MESSAGES: Record<Lang, Record<MessageKey, string>> = { zh, en }

export type TranslateFn = (key: MessageKey, vars?: Record<string, string | number>) => string

export function translate(
  lang: Lang,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  let text: string = MESSAGES[lang][key] ?? MESSAGES.zh[key] ?? key
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value))
    }
  }
  return text
}

export type LocalizeFn = (zhText: string, vars?: Record<string, string | number>) => string

interface I18nContextValue {
  lang: Lang
  setLang: (lang: Lang) => void
  toggleLang: () => void
  t: TranslateFn
  /** Translate a Chinese source phrase into the active language. */
  lt: LocalizeFn
}

const defaultContext: I18nContextValue = {
  lang: 'zh',
  setLang: () => undefined,
  toggleLang: () => undefined,
  t: (key, vars) => translate('zh', key, vars),
  lt: (zhText, vars) => localize(zhText, vars),
}

const I18nContext = createContext<I18nContextValue>(defaultContext)

function readStoredLang(): Lang {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored === 'en' || stored === 'zh') return stored
  } catch {
    // localStorage can be unavailable in private/sandboxed contexts; fall back to zh.
  }
  return 'zh'
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => readStoredLang())

  useEffect(() => {
    activeLangHolder.current = lang
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN'
    try {
      window.localStorage.setItem(STORAGE_KEY, lang)
    } catch {
      // ignore persistence failures
    }
  }, [lang])

  const setLang = useCallback((next: Lang) => setLangState(next), [])
  const toggleLang = useCallback(() => setLangState((prev) => (prev === 'zh' ? 'en' : 'zh')), [])
  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      setLang,
      toggleLang,
      t: (key, vars) => translate(lang, key, vars),
      lt: (zhText, vars) => {
        const text = lang === 'en' ? (EN_PHRASES[zhText] ?? zhText) : zhText
        return interpolate(text, vars)
      },
    }),
    [lang, setLang, toggleLang],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext)
}
