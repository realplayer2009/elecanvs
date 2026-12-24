import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

export type Lang = 'zh' | 'en'

const STORAGE_KEY = 'elecanvs.lang'

const zh = {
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
  'topbar.routeTitle': '走线算法',
  'topbar.routeManhattan': '避障正交 (Manhattan)',
  'topbar.routeOrth': '标准正交 (Orth)',
  'topbar.routeEr': 'ER 折线',
  'topbar.undo': '撤销',
  'topbar.redo': '重做',
  'topbar.layout': '布局',
  'topbar.layoutTitle': 'ELK 自动正交布局',
  'topbar.zoomIn': '放大',
  'topbar.zoomOut': '缩小',
  'topbar.zoomFit': '适配画布',
  'topbar.exportSvg': '导出 SVG',
  'topbar.exportPng': '导出 PNG',
  'topbar.language': 'EN',
  'topbar.languageTitle': 'Switch to English',
  'topbar.shortcuts': '快捷键',
  'topbar.shortcutsTitle': '键盘快捷键 (?)',
  'topbar.gridOn': '吸附 10px',
  'topbar.gridOff': '自由移动',
  'topbar.gridTitle': '切换 10px 网格吸附',
  // Sidebar / palette
  'palette.title': '符号库（IEC / GB/T）',
  'palette.searchPlaceholder': '搜索断路器、线圈、CT、伺服…',
  'palette.searchAria': '搜索符号（支持中文、English、拼音、缩写）',
  'palette.textCat': '文字标注',
  'palette.textTool': '文字注释',
  'palette.textToolTitle': '添加可编辑文字注释',
  'palette.empty': '未找到与「{query}」匹配的符号',
  'palette.clearSearch': '清空搜索',
  'palette.favoritesOnly': '收藏 ({n})',
  'palette.recentOnly': '最近使用 ({n})',
  'palette.recentTitle': '仅显示最近添加到画布的符号',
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
  'palette.import': '导入自定义符号',
  'palette.importTitle': '导入 JSON 格式的自定义符号（SVG 片段 + 端口）',
  'palette.importOk': '已导入自定义符号：{name}',
  'palette.importError': '自定义符号导入失败：{reason}',
  'palette.importMany': '已导入 {n} 个自定义符号',
  'palette.removeCustom': '删除自定义符号 {name}',
  'palette.removeCustomInUse':
    '无法删除：该自定义符号仍被 {n} 个设备使用，请先删除或替换这些设备。',
  'palette.noFavorites': '还没有收藏。点击符号卡片右上角的星标即可收藏。',
  'palette.resultCount': '匹配 {n} 个符号',
  'palette.hint': '点击添加 · 拖拽到画布 · 点击右上角 ⓘ 查看说明',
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
  'tab.ai': 'AI 补丁',
  'tab.io': '导入导出',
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
  // Shortcuts dialog
  'shortcuts.title': '键盘快捷键',
  'shortcuts.close': '关闭',
  'shortcuts.groupEdit': '编辑',
  'shortcuts.groupView': '视图',
  'shortcuts.groupCanvas': '画布操作',
  'shortcuts.undo': '撤销上一步',
  'shortcuts.redo': '重做',
  'shortcuts.delete': '删除选中图元（含关联导线）',
  'shortcuts.escape': '取消选择 / 关闭对话框',
  'shortcuts.nudge': '将选中节点移动 10px（按住 Shift 时连续移动）',
  'shortcuts.zoomIn': '放大',
  'shortcuts.zoomOut': '缩小',
  'shortcuts.zoomFit': '适配画布',
  'shortcuts.save': '保存当前图纸（下载 IR JSON）',
  'shortcuts.find': '聚焦符号搜索框',
  'shortcuts.pan': '按住空格拖动画布；⌘/Ctrl + 滚轮缩放',
  'shortcuts.multiSelect': 'Shift / ⌘ 点击多选，或在空白处拖拽框选',
  'shortcuts.grid': '切换 10px 网格吸附',
  'shortcuts.align': '多选后使用画布上方对齐工具（或 Alt+A 左对齐）',
  'shortcuts.help': '打开本快捷键列表',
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
  'statusbar.gridOn': '网格吸附已开启（10px）',
  'statusbar.gridOff': '网格吸附已关闭（自由移动）',
  'statusbar.lang': '界面语言已切换为 English',
  'statusbar.langZh': '界面语言已切换为中文',
  'statusbar.nudged': '已移动选中节点',
  'statusbar.helpOpen': '快捷键列表已打开（按 ? 或 Esc 关闭）',
} as const

export type MessageKey = keyof typeof zh

const en: Record<MessageKey, string> = {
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
  'topbar.routeTitle': 'Routing algorithm',
  'topbar.routeManhattan': 'Obstacle-avoiding orthogonal (Manhattan)',
  'topbar.routeOrth': 'Orthogonal (Orth)',
  'topbar.routeEr': 'ER polyline',
  'topbar.undo': 'Undo',
  'topbar.redo': 'Redo',
  'topbar.layout': 'Layout',
  'topbar.layoutTitle': 'ELK automatic orthogonal layout',
  'topbar.zoomIn': 'Zoom in',
  'topbar.zoomOut': 'Zoom out',
  'topbar.zoomFit': 'Fit to canvas',
  'topbar.exportSvg': 'Export SVG',
  'topbar.exportPng': 'Export PNG',
  'topbar.language': '中文',
  'topbar.languageTitle': '切换到中文界面',
  'topbar.shortcuts': 'Keys',
  'topbar.shortcutsTitle': 'Keyboard shortcuts (?)',
  'topbar.gridOn': 'Snap 10px',
  'topbar.gridOff': 'Free move',
  'topbar.gridTitle': 'Toggle 10px grid snapping',
  'palette.title': 'Symbol library (IEC / GB/T)',
  'palette.searchPlaceholder': 'Search breaker, coil, CT, servo…',
  'palette.searchAria': 'Search symbols (Chinese, English, pinyin, abbreviations)',
  'palette.textCat': 'Annotations',
  'palette.textTool': 'Text note',
  'palette.textToolTitle': 'Add an editable text annotation',
  'palette.empty': 'No symbols match “{query}”',
  'palette.clearSearch': 'Clear search',
  'palette.favoritesOnly': 'Favorites ({n})',
  'palette.recentOnly': 'Recent ({n})',
  'palette.recentTitle': 'Show only symbols recently added to the canvas',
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
  'palette.import': 'Import symbol',
  'palette.importTitle': 'Import a custom symbol as JSON (SVG fragment + ports)',
  'palette.importOk': 'Custom symbol imported: {name}',
  'palette.importError': 'Custom symbol import failed: {reason}',
  'palette.importMany': 'Imported {n} custom symbols',
  'palette.removeCustom': 'Remove custom symbol {name}',
  'palette.removeCustomInUse':
    'Cannot remove: this custom symbol is still used by {n} device(s). Remove or replace them first.',
  'palette.noFavorites': 'No favorites yet. Click the star on a symbol card to save it here.',
  'palette.resultCount': '{n} symbols',
  'palette.hint': 'Click to add · drag to canvas · ⓘ for details',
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
  'tab.ai': 'AI patch',
  'tab.io': 'Import / Export',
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
  'shortcuts.title': 'Keyboard shortcuts',
  'shortcuts.close': 'Close',
  'shortcuts.groupEdit': 'Editing',
  'shortcuts.groupView': 'View',
  'shortcuts.groupCanvas': 'Canvas',
  'shortcuts.undo': 'Undo last change',
  'shortcuts.redo': 'Redo',
  'shortcuts.delete': 'Delete selection (and attached wires)',
  'shortcuts.escape': 'Clear selection / close dialog',
  'shortcuts.nudge': 'Move selected nodes by 10px (hold Shift to repeat)',
  'shortcuts.zoomIn': 'Zoom in',
  'shortcuts.zoomOut': 'Zoom out',
  'shortcuts.zoomFit': 'Fit to canvas',
  'shortcuts.save': 'Save current drawing (download IR JSON)',
  'shortcuts.find': 'Focus the symbol search box',
  'shortcuts.pan': 'Hold Space and drag to pan; ⌘/Ctrl + wheel to zoom',
  'shortcuts.multiSelect': 'Shift / ⌘ click to multi-select, or rubber-band on blank canvas',
  'shortcuts.grid': 'Toggle 10px grid snapping',
  'shortcuts.align': 'Use the align toolbar above the canvas (or Alt+A to align left)',
  'shortcuts.help': 'Open this shortcut list',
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
  'statusbar.gridOn': 'Grid snapping on (10px)',
  'statusbar.gridOff': 'Grid snapping off (free move)',
  'statusbar.lang': 'Interface language switched to English',
  'statusbar.langZh': '界面语言已切换为中文',
  'statusbar.nudged': 'Moved selected nodes',
  'statusbar.helpOpen': 'Shortcut list opened (press ? or Esc to close)',
}

/** English UI phrases keyed by their Simplified Chinese source text (for inspector panels and status messages). */
const EN_PHRASES: Record<string, string> = {
  '就绪：点击或拖拽左侧符号到画布，拖拽蓝点端口可直接正交接线。':
    'Ready: click or drag symbols from the left onto the canvas; drag a blue port dot to route an orthogonal wire.',
  'Diff 预览中，请先应用或取消补丁后再调整导线。':
    'Diff preview is active — apply or discard the patch before editing wires.',
  未命名电气图: 'Untitled electrical drawing',
  '未找到目标图纸页：{id}': 'Target sheet not found: {id}',
  '已切换到图纸页：{id} · {name}': 'Switched to sheet: {id} · {name}',
  '已新建图纸页：{id} · {name}': 'Created sheet: {id} · {name}',
  '已重命名图纸页 {id} 为：{name}': 'Renamed sheet {id} to: {name}',
  '已移除自定义符号：{id}': 'Removed custom symbol: {id}',
  '已新建空白画布：{title}': 'Created blank canvas: {title}',
  '已将图纸重命名为：{title}': 'Renamed drawing to: {title}',
  '已加载示例：{title}': 'Loaded sample: {title}',
  功能分组: 'Function group',
  虚线框内的设备属于同一功能单元: 'Devices inside the dashed frame belong to one functional unit',
  '已添加功能分组框 {label}': 'Added function group frame {label}',
  '端子排/设备': 'Terminal strip / device',
  '已添加跨图引用，可在属性中修改目标图纸和信号。':
    'Added a cross-sheet reference; edit its target sheet and signal in Properties.',
  交流电源母线: 'AC power bus',
  '已添加电源母线 {tag}': 'Added power bus {tag}',
  '已添加符号：{tag} ({name})': 'Added symbol: {tag} ({name})',
  文字注释: 'Text note',
  文字标注: 'Annotation',
  图纸标注: 'Drawing annotation',
  '已添加文字注释，可在右侧属性中修改内容、字号和颜色。':
    'Added a text note; edit its content, size and colour in Properties.',
  '正在使用 ELK (elkjs) 计算正交布局...': 'Computing orthogonal layout with ELK (elkjs)...',
  'ELK 自动正交布局完成。': 'ELK automatic orthogonal layout complete.',
  '未找到从 {from} 到 {to} 的电气通路': 'No electrical path found from {from} to {to}',
  '补丁存在错误：\n{errors}': 'Patch errors:\n{errors}',
  '预览成功：{summary}（绿色为新增，琥珀色为修改）。':
    'Preview ready: {summary} (green = added, amber = modified).',
  'AI 补丁 Diff 预览中：{summary}': 'AI patch diff preview: {summary}',
  'JSON 解析失败：{msg}': 'JSON parse failed: {msg}',
  '已应用 AI 补丁并写入当前图纸历史记录。':
    'AI patch applied and recorded in the current drawing history.',
  '已保存当前图纸：{file}': 'Current drawing saved: {file}',
  '已应用 AI 补丁，ERC 规则已自动重新校核。':
    'AI patch applied; ERC rules were re-checked automatically.',
  '已放弃 Diff 预览，恢复原图纸。': 'Diff preview discarded; the original drawing was restored.',
  '已导入图纸：{title}（{devices} 设备 / {wires} 导线）':
    'Imported drawing: {title} ({devices} devices / {wires} wires)',
  '已切换到图纸页 {id} 并定位目标图元': 'Switched to sheet {id} and focused the target element',
  '已返回图纸页 {id} 并定位跨图引用 {signal}':
    'Returned to sheet {id} and focused cross-sheet reference {signal}',
  '已应用 {n} 个引脚{removed}。': 'Applied {n} ports{removed}.',
  '，移除 {n} 个旧引脚及其导线': ', removed {n} old ports and their wires',
  '{tag} 引脚配置已更新': '{tag} port configuration updated',
  '引脚配置错误：{msg}': 'Port configuration error: {msg}',
  '母线至少需要一根导体标识。': 'A power bus needs at least one conductor identifier.',
  '{tag} 导体标识已更新': '{tag} conductor identifiers updated',
  '已应用 {n} 个母线端口{removed}。': 'Applied {n} bus ports{removed}.',
  '，移除 {n} 个旧端口及其导线': ', removed {n} old ports and their wires',
  '{tag} 母线端口已更新': '{tag} bus port configuration updated',
  '母线端口配置错误：{msg}': 'Bus port configuration error: {msg}',
  '位号 (Tag)': 'Tag',
  旋转角度: 'Rotation',
  元件缩放: 'Component scale',
  等比例缩小: 'Scale down proportionally',
  等比例放大: 'Scale up proportionally',
  复原到缩放前的尺寸: 'Restore the size before scaling',
  复原: 'Reset',
  '{tag} 已缩放至 {scale}%': '{tag} scaled to {scale}%',
  '{tag} 尺寸已复原': '{tag} size restored',
  '逆时针旋转 90°': 'Rotate 90° counter-clockwise',
  '顺时针旋转 90°': 'Rotate 90° clockwise',
  '已调整 {tag} 的{label}位置': 'Moved {tag} {label}',
  '{tag} 已旋转至 {angle}°': '{tag} rotated to {angle}°',
  位号: 'Tag',
  名称: 'Name',
  文字内容: 'Text',
  字号: 'Font size',
  文字颜色: 'Text colour',
  '型号 / 规格 (BOM)': 'Model / spec (BOM)',
  '安装位置 / 柜号': 'Location / cabinet',
  '引脚 / 端口配置': 'Pin / port configuration',
  通用元件配置: 'Custom component settings',
  上边: 'Top',
  下边: 'Bottom',
  左边: 'Left',
  右边: 'Right',
  '从端口拖出即可连线；按住 Alt 拖动端口可调整位置，也可在下方精确设置。':
    'Drag from a port to connect. Hold Alt and drag a port to reposition it, or set an exact position below.',
  新端口侧别: 'New port side',
  添加端口: 'Add port',
  '已为 {tag} 添加{side}端口 {port}': 'Added {side} port {port} to {tag}',
  '已移除 {tag} 端口 {port}': 'Removed port {port} from {tag}',
  '已调整 {tag} 端口 {port} 位置至 {percent}%': 'Moved {tag} port {port} to {percent}%',
  删除端口: 'Delete port',
  侧别: 'Side',
  端口名称: 'Port label',
  电气类型: 'Electrical type',
  位置: 'Position',
  '暂无端口，请选择侧别后添加。': 'No ports yet. Choose a side and add one.',
  按侧均分端口: 'Distribute ports evenly by side',
  '已按侧别均分 {tag} 的端口': 'Distributed ports evenly on {tag}',
  '每行一个：id|名称|侧别|电气类型|可选|电压。侧别：top / bottom / left / right。':
    'One per line: id|label|side|electricalType|optional|voltage. Side: top / bottom / left / right.',
  应用引脚配置: 'Apply pin config',
  'AI 语义解读（引脚连接）': 'AI semantic reading (pin connections)',
  追踪关联回路: 'Trace connected circuit',
  删除设备: 'Delete device',
  功能分组名称: 'Function group name',
  说明: 'Description',
  宽度: 'Width',
  高度: 'Height',
  删除分组框: 'Delete group frame',
  '信号 / 线号': 'Signal / wire number',
  目标图纸: 'Target sheet',
  '（不存在）': ' (does not exist)',
  '已从跨图引用（{signal}）跳转到 {id} · {name}':
    'Jumped from cross-sheet reference ({signal}) to {id} · {name}',
  '跳转到目标图纸（{id} · {name}）': 'Go to target sheet ({id} · {name})',
  '目标图纸不存在（{id}）': 'Target sheet does not exist ({id})',
  '目标图纸「{id}」不存在，请重新选择目标图纸或新建对应页签。':
    'Target sheet "{id}" does not exist. Choose another target sheet or create the sheet tab first.',
  '目标端子 / 设备': 'Target terminal / device',
  箭头方向: 'Arrow direction',
  向右: 'Right',
  向左: 'Left',
  向上: 'Up',
  向下: 'Down',
  删除跨图引用: 'Delete cross-sheet reference',
  母线名称: 'Bus name',
  额定参数: 'Rating',
  信号类型: 'Signal type',
  'dc_control (直流控制)': 'dc_control (DC control)',
  'ac_power (电机三相/交流)': 'ac_power (3-phase motor / AC)',
  'ct_current (CT 电流)': 'ct_current (CT current)',
  'vt_voltage (VT 电压)': 'vt_voltage (VT voltage)',
  'power_24v (24V/12V 电源)': 'power_24v (24V/12V supply)',
  'can_bus (CAN 总线)': 'can_bus (CAN bus)',
  'io_signal (IO 信号)': 'io_signal (IO signal)',
  'safety (急停安全)': 'safety (E-stop safety)',
  'shield (屏蔽)': 'shield (Shield)',
  'ground (PE 接地)': 'ground (PE earth)',
  'generic (通用)': 'generic (Generic)',
  '导体标识（逗号分隔）': 'Conductor identifiers (comma separated)',
  '用于母线标签；未配置显式端口时，自动布局会按顺序生成底部端口。':
    'Used for bus labels; when no explicit ports are configured, auto layout generates bottom ports in order.',
  母线端口配置: 'Bus port configuration',
  应用母线端口配置: 'Apply bus port config',
  删除母线: 'Delete bus',
  '线号 / 回路标号': 'Wire number / circuit label',
  '线径 / 截面积': 'Wire gauge / cross-section',
  '如 1.5mm² / 20AWG': 'e.g. 1.5mm² / 20AWG',
  '线色（IEC）': 'Wire colour (IEC)',
  '如 RD / BU / VT / GNYE': 'e.g. RD / BU / VT / GNYE',
  '屏蔽线（画布虚线显示）': 'Shielded wire (dashed on canvas)',
  '走线模式：': 'Routing mode: ',
  '手动锁定（{n} 个折点）': 'Manually locked ({n} vertices)',
  '自动正交（{mode}）': 'Auto orthogonal ({mode})',
  '标签位置：': 'Label position: ',
  '可悬停/选中后平行拖线段；选中后双击导线新增折点、拖动折点、双击折点删除；直接拖动线号标签调整位置。':
    'Hover or select a wire and drag a segment parallel; double-click a selected wire to add a vertex, drag a vertex to move it, double-click a vertex to delete it; drag the wire label directly to reposition it.',
  '已将导线 {wire} 重置为自动走线': 'Reset wire {wire} to automatic routing',
  重置自动走线: 'Reset auto routing',
  '已重置导线 {wire} 标签位置': 'Reset label position of wire {wire}',
  重置标签位置: 'Reset label position',
  删除导线: 'Delete wire',
  '标准：{standard} · 设备：{devices} · 导线：{wires} · 网络：{nets}':
    'Standard: {standard} · Devices: {devices} · Wires: {wires} · Nets: {nets}',
  '点击画布上的任意设备或导线，即可编辑属性并查看 AI 引脚级解释。按住 ':
    'Click any device or wire on the canvas to edit its properties and view the AI pin-level reading. Hold ',
  ' 拖动画布，按住 ': ' and drag to pan; hold ',
  ' 滚轮缩放。': ' + scroll wheel to zoom.',
  图纸名称: 'Drawing title',
  标准: 'Standard',
  领域: 'Domain',
  'power-secondary（电力二次）': 'power-secondary (Power secondary)',
  'robotics-harness（机器人线束）': 'robotics-harness (Robotics harness)',
  'hybrid（混合）': 'hybrid (Hybrid)',
  项目名称: 'Project name',
  输入项目名称: 'Enter project name',
  修订版: 'Revision',
  '如 v0.1': 'e.g. v0.1',
  '已新建 DIN 导轨端子排 {tag}（4 位）': 'Created DIN-rail terminal strip {tag} (4 units)',
  新建端子排: 'New terminal strip',
  '已向 {tag} 追加 1 位端子': 'Appended 1 terminal unit to {tag}',
  '+1 端子位': '+1 unit',
  短接: 'Short',
  '已在 {tag} 添加短接片 {a}↔{b}': 'Added shorting bar {a}↔{b} on {tag}',
  '短接 1↔2': 'Short 1↔2',
  '已自动重排 {tag} 端子号': 'Renumbered terminals of {tag}',
  重排号: 'Renumber',
  '当前图纸暂无端子排。点击上方「新建端子排」，或从左侧符号库拖入「端子排 (X/1D)」。':
    'No terminal strip on this sheet yet. Click "New terminal strip" above, or drag "Terminal strip (X/1D)" from the symbol library.',
  当前端子排: 'Current strip',
  '{tag} — {name}（{used}/{total} 在用）': '{tag} — {name} ({used}/{total} in use)',
  端子排参数配置: 'Terminal strip parameters',
  数量: 'Units',
  进线孔: 'Inputs',
  出线孔: 'Outputs',
  方向: 'Orientation',
  竖排: 'Vertical',
  横排: 'Horizontal',
  类型: 'Type',
  直通: 'Feed-through',
  试验: 'Test',
  接地: 'Ground',
  编号前缀: 'Number prefix',
  '如 U': 'e.g. U',
  起始号: 'Start number',
  步长: 'Step',
  应用参数: 'Apply parameters',
  短接设定: 'Shorting groups',
  '短接组（柜内侧）': 'Shorting groups (internal side)',
  '如 3 4 5; 20 21 22 或 3-5, 20-22': 'e.g. 3 4 5; 20 21 22 or 3-5, 20-22',
  应用短接设定: 'Apply shorting groups',
  '+ 新增一组': '+ Add group',
  '端子号，如 3 4 5 或 3-5': 'Terminal numbers, e.g. 3 4 5 or 3-5',
  '第 {i} 组端子号': 'Group {i} terminal numbers',
  '移除第 {i} 组': 'Remove group {i}',
  短接侧: 'Shorting side',
  短接类型: 'Shorting type',
  '第 {i} 组端子号无效，请输入如 3 4 5 或 3-5':
    'Group {i} has invalid terminal numbers; enter e.g. 3 4 5 or 3-5',
  '每行只能写一组端子；多组请点击「+ 新增一组」':
    'Each row holds one group only; click "+ Add group" for more groups',
  '暂无短接组。点击「+ 新增一组」添加，如 3 4 5 或 3-5。':
    'No shorting groups yet. Click "+ Add group" to add one, e.g. 3 4 5 or 3-5.',
  '端子号，如 1 2 或 3-5': 'Terminal numbers, e.g. 1 2 or 3-5',
  内部插片短接: 'Internal shorting bar',
  '内部插片短接：同一行的端子内部侧用短接片连在一起，如 1 2 表示内部 1 与 2 短接。':
    'Internal shorting bar: terminals in one row are linked on their internal side — e.g. 1 2 shorts internal 1 to internal 2.',
  '暂无短接组。点击「+ 新增一组」添加，如 1 2。':
    'No shorting groups yet. Click "+ Add group" to add one, e.g. 1 2.',
  取消全部短接: 'Clear all shorting',
  当前短接组: 'Current shorting groups',
  '暂无短接组。在上方输入端子号，空格或逗号分隔，分号分组。':
    'No shorting groups yet. Enter terminal numbers above, separated by spaces or commas; use semicolons between groups.',
  柜内侧: 'Internal side',
  柜外侧: 'External side',
  跳线: 'Jumper',
  短接片: 'Shorting bar',
  '取消 {label}': 'Remove {label}',
  '已取消短接组 {label}（移除 {n} 个短接桥）':
    'Removed shorting group {label} ({n} bridges removed)',
  '已取消 {tag} 的全部短接': 'Cleared all shorting groups on {tag}',
  '已应用 {tag} 的短接设定：{n} 组短接': 'Applied shorting settings on {tag}: {n} group(s)',
  '第 {i} 组至少需要 2 个端子': 'Group {i} needs at least 2 terminals',
  '端子 {unit} 在同一短接组中重复出现': 'Terminal {unit} appears more than once in the same group',
  '端子 {unit} 不存在（可用端子号：{available}）':
    'Terminal {unit} does not exist (available: {available})',
  '端子 {unit} 已在同侧其他短接组中，同一端子不能重复成组':
    'Terminal {unit} is already in another shorting group on the same side',
  '短接类型无效（应为 shorting_bar 或 jumper）':
    'Invalid shorting kind (expected shorting_bar or jumper)',
  '短接侧无效（应为 internal 或 external）':
    'Invalid shorting side (expected internal or external)',
  '已取消高亮端子 {tag}:{n}': 'Cleared highlight on terminal {tag}:{n}',
  '已联动高亮端子 {tag}:{n}（孔位：{ports}）':
    'Linked highlight on terminal {tag}:{n} (ports: {ports})',
  'SVG 图': 'SVG drawing',
  '打印卡 HTML': 'Printable card HTML',
  'CSV 表': 'CSV table',
  '端子排专项校核（{n}）': 'Terminal strip checks ({n})',
  '端子排 {tag} 校核通过（无单侧悬空 / 过压接 / 混接网络 / CT 端子类型异常）。':
    'Terminal strip {tag} passed all checks (no single-sided dangling ends, over-termination, mixed nets, or CT terminal type anomalies).',
  '建议：{s}': 'Suggestion: {s}',
  '起始设备（位号或 ID）': 'From device (tag or ID)',
  '选择设备...': 'Select device...',
  '目标设备（留空则追踪整个连通回路）':
    'To device (leave empty to trace the whole connected circuit)',
  '（整个回路）': '(whole circuit)',
  开始追踪: 'Start trace',
  清除高亮: 'Clear highlight',
  起点: 'Start',
  '错误 {n}': 'Errors {n}',
  '告警 {n}': 'Warnings {n}',
  '未发现电气规则问题！': 'No electrical rule violations found!',
  'AI 结构化补丁 (Patch + Diff 预览)': 'AI structured patch (Patch + Diff preview)',
  '在 ': 'In ',
  ' 中 Agent 调用 ': ', an agent calls ',
  ' 会生成如下 JSON 操作。先点击「预览 Diff」在画布上高亮审阅，再决定是否应用。':
    ' to produce the JSON operations below. Click "Preview diff" to review the highlights on the canvas, then decide whether to apply.',
  '预览 Diff': 'Preview diff',
  确认应用: 'Apply',
  放弃: 'Discard',
  '接线表 CSV': 'Wire list CSV',
  '端子排 CSV': 'Terminal strip CSV',
  下载当前文件: 'Download current file',
  '导入 JSON / YAML / QET': 'Import JSON / YAML / QET',
  '导入失败：{msg}': 'Import failed: {msg}',
  主图纸: 'Main sheet',
  '10kV：补齐 CT S2 一点接地': '10kV: add CT S2 single-point earth',
  '机器人：补齐 CAN 120Ω 终端电阻': 'Robotics: add CAN 120Ω terminating resistor',
  '当前画布为空，无法导出 SVG 图片。': 'The canvas is empty; nothing to export as SVG.',
  '已导出 {name}（{w}×{h}，{size}）': 'Exported {name} ({w}×{h}, {size})',
  '导出 SVG 失败：{msg}': 'SVG export failed: {msg}',
  'SVG 渲染到图片失败': 'Failed to rasterise SVG',
  'Canvas 生成 PNG 数据失败': 'Failed to generate PNG data from canvas',
  '当前画布为空，无法导出 PNG 图片。': 'The canvas is empty; nothing to export as PNG.',
  '导出 PNG 失败：无法创建 Canvas 2D 上下文。':
    'PNG export failed: could not create a Canvas 2D context.',
  '导出 PNG 失败：{msg}': 'PNG export failed: {msg}',
  '至：{id}': 'To: {id}',
  '已从 dsh 加载图纸：{title}': 'Loaded drawing from dsh: {title}',
  'dsh 推送补丁预览：{summary}': 'dsh patch preview: {summary}',
  'dsh 已应用补丁：{summary}': 'dsh applied patch: {summary}',
  '已手动调整线段（{n} 个折点，已锁定正交路径）':
    'Manually adjusted wire segment ({n} vertices, orthogonal path locked)',
  已恢复导线自动走线: 'Restored automatic wire routing',
  '已更新导线折点（{n} 个）': 'Updated wire vertices ({n})',
  '已清除折点，恢复自动走线': 'Cleared vertices; restored automatic routing',
  '已从跨图引用（{signal}）跳转到 {id}': 'Jumped from cross-sheet reference ({signal}) to {id}',
  已新增折点: 'Vertex added',
  已删除折点: 'Vertex deleted',
  '{action}（共 {n} 个）': '{action} ({n} total)',
  '已删除最后一个折点，恢复自动走线': 'Deleted the last vertex; restored automatic routing',
  已调整并保存线号标签位置: 'Adjusted and saved wire label position',
  '已新建导线 {label}（{from} → {to}）': 'Created wire {label} ({from} → {to})',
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
