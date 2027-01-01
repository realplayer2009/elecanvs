import {
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  Focus,
  FolderOpen,
  FolderTree,
  GitCompareArrows,
  Grid3X3,
  History,
  Image as ImageIcon,
  Keyboard,
  Languages,
  LayoutGrid,
  LayoutTemplate,
  Map as MapIcon,
  Maximize2,
  Minus,
  Moon,
  Package,
  PanelLeftOpen,
  PanelRightOpen,
  Plus,
  Redo2,
  Shapes,
  Sun,
  Undo2,
} from 'lucide-react'
import { CommandPalette, type CommandPaletteItem } from './components/CommandPalette.js'
import type { SampleKey, TabKey } from './constants.js'
import type { TranslateFn } from './i18n.js'

export interface BuildCommandPaletteItemsOptions {
  t: TranslateFn
  lang: 'zh' | 'en'
  theme: 'light' | 'dark'
  showGrid: boolean
  minimapOpen: boolean
  leftCollapsed: boolean
  leftTab: 'symbols' | 'sheets'
  sheetTreeOpen: boolean
  focusMode: boolean
  onOpenTemplates: () => void
  onOpenProjectFile: () => void
  onSaveProject: () => void
  onExportSvg: () => void
  onExportPagePdf: () => void
  onExportPng: () => void
  onExportPdf: () => void
  onSwitchSample: (key: SampleKey) => void
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomFit: () => void
  onAutoLayout: () => void
  onOpenLayoutSettings: () => void
  onTidyWires: () => void
  onAutoNumberWires: () => void
  onToggleGrid: () => void
  onToggleMinimap: () => void
  onShowLeftSidebar: (tab: 'symbols' | 'sheets') => void
  onToggleLeftSidebar: () => void
  onToggleRightSidebar: () => void
  onOpenRightSidebar: (tab?: TabKey) => void
  onOpenHistory: () => void
  onUndo: () => void
  onRedo: () => void
  onToggleLang: () => void
  onToggleTheme: () => void
  onToggleFocusMode: () => void
  onOpenShortcuts: () => void
}

/** Build the static action catalog shown in the editor command palette. */
export function buildCommandPaletteItems(
  options: BuildCommandPaletteItemsOptions,
): CommandPaletteItem[] {
  const { t, lang, theme } = options
  return [
    {
      id: 'new-drawing',
      label: t('topbar.newCanvas'),
      description: t('topbar.newCanvasTitle'),
      group: 'file',
      keywords: '新建 图纸 create new drawing blank',
      icon: <FilePlus2 size={15} aria-hidden="true" />,
      onSelect: options.onOpenTemplates,
    },
    {
      id: 'templates',
      label: t('topbar.templates'),
      description: t('topbar.templatesTitle'),
      group: 'file',
      keywords: '模板 示例 template gallery',
      icon: <LayoutTemplate size={15} aria-hidden="true" />,
      onSelect: options.onOpenTemplates,
    },
    {
      id: 'open-project',
      label: lang === 'zh' ? '打开项目包' : 'Open project package',
      description: lang === 'zh' ? '导入 .elecanvs 项目文件' : 'Import an .elecanvs project file',
      group: 'file',
      keywords: '导入 打开 项目 import open project elecanvs',
      icon: <FolderOpen size={15} aria-hidden="true" />,
      onSelect: options.onOpenProjectFile,
    },
    {
      id: 'save-project',
      label: t('topbar.saveProject'),
      description: t('topbar.saveProjectTitle'),
      group: 'file',
      shortcut: '⇧⌘S',
      keywords: '保存 项目 包 save project package',
      icon: <Package size={15} aria-hidden="true" />,
      onSelect: options.onSaveProject,
    },
    {
      id: 'export-svg',
      label: t('topbar.exportSvg'),
      group: 'file',
      keywords: '导出 svg export vector',
      icon: <FileCode2 size={15} aria-hidden="true" />,
      onSelect: options.onExportSvg,
    },
    {
      id: 'export-page-pdf',
      label: t('topbar.exportPagePdf'),
      group: 'file',
      keywords: '导出 当页 当前图纸 pdf export page pdf',
      icon: <FileText size={15} aria-hidden="true" />,
      onSelect: options.onExportPagePdf,
    },
    {
      id: 'export-png',
      label: t('topbar.exportPng'),
      group: 'file',
      keywords: '导出 png export image',
      icon: <ImageIcon size={15} aria-hidden="true" />,
      onSelect: options.onExportPng,
    },
    {
      id: 'export-pdf',
      label: t('topbar.exportPdf'),
      group: 'file',
      keywords: '导出 pdf export document',
      icon: <FileText size={15} aria-hidden="true" />,
      onSelect: options.onExportPdf,
    },
    {
      id: 'sample-10kv',
      label: t('topbar.sample10kv'),
      group: 'examples',
      keywords: '10kv 示例 example 高压',
      onSelect: () => options.onSwitchSample('10kv'),
    },
    {
      id: 'sample-cabinet',
      label: t('topbar.sampleCabinet'),
      group: 'examples',
      keywords: 'cabinet 示例 example 柜内',
      onSelect: () => options.onSwitchSample('cabinet'),
    },
    {
      id: 'sample-robotics',
      label: t('topbar.sampleRobotics'),
      group: 'examples',
      keywords: 'robot robotics 机器人 示例 example',
      onSelect: () => options.onSwitchSample('robotics'),
    },
    {
      id: 'sample-nested',
      label: lang === 'zh' ? '示例：层级柜内端子接线图' : 'Sample: nested cabinet terminal wiring',
      group: 'examples',
      keywords: 'nested 层级 子图 示例 example',
      onSelect: () => options.onSwitchSample('nested-cabinet'),
    },
    {
      id: 'zoom-in',
      label: t('topbar.zoomIn'),
      shortcut: '⌘+',
      group: 'view',
      keywords: '放大 视图 zoom in',
      icon: <Plus size={15} aria-hidden="true" />,
      onSelect: options.onZoomIn,
    },
    {
      id: 'zoom-out',
      label: t('topbar.zoomOut'),
      shortcut: '⌘-',
      group: 'view',
      keywords: '缩小 视图 zoom out',
      icon: <Minus size={15} aria-hidden="true" />,
      onSelect: options.onZoomOut,
    },
    {
      id: 'zoom-fit',
      label: t('topbar.zoomFit'),
      shortcut: '⌘0',
      group: 'view',
      keywords: '适应 画布 视图 fit view',
      icon: <Maximize2 size={15} aria-hidden="true" />,
      onSelect: options.onZoomFit,
    },
    {
      id: 'auto-layout',
      label: t('topbar.layoutTitle'),
      group: 'view',
      keywords: '布局 layout elk 正交 orthogonal',
      icon: <LayoutGrid size={15} aria-hidden="true" />,
      onSelect: options.onAutoLayout,
    },
    {
      id: 'layout-settings',
      label: t('topbar.layoutSettings'),
      group: 'view',
      keywords: '布局 设置 预设 layout settings preset elk',
      icon: <LayoutGrid size={15} aria-hidden="true" />,
      onSelect: options.onOpenLayoutSettings,
    },
    {
      id: 'tidy-wires',
      label: t('topbar.tidyWiresTitle'),
      group: 'view',
      keywords: '整理 导线 分轨 重叠 tidy wires track',
      icon: <GitCompareArrows size={15} aria-hidden="true" />,
      onSelect: options.onTidyWires,
    },
    {
      id: 'auto-number-wires',
      label: lang === 'zh' ? '自动编线号（保留已有）' : 'Auto-number wires (keep existing)',
      group: 'view',
      keywords: '自动 编号 线号 电位 auto number wire label sop',
      icon: <GitCompareArrows size={15} aria-hidden="true" />,
      onSelect: options.onAutoNumberWires,
    },
    {
      id: 'toggle-grid',
      label: t('topbar.gridTitle'),
      shortcut: 'G',
      group: 'view',
      keywords: '网格 吸附 grid snap',
      icon: <Grid3X3 size={15} aria-hidden="true" />,
      active: options.showGrid,
      onSelect: options.onToggleGrid,
    },
    {
      id: 'toggle-minimap',
      label: options.minimapOpen ? t('canvas.minimapHide') : t('canvas.minimapShow'),
      group: 'view',
      keywords: '小地图 minimap map',
      icon: <MapIcon size={15} aria-hidden="true" />,
      active: options.minimapOpen,
      onSelect: options.onToggleMinimap,
    },
    {
      id: 'show-symbols',
      label: t('shell.symbols'),
      group: 'panels',
      keywords: '符号 元件 库 symbols palette library',
      icon: <Shapes size={15} aria-hidden="true" />,
      active: !options.leftCollapsed && options.leftTab === 'symbols',
      onSelect: () => options.onShowLeftSidebar('symbols'),
    },
    {
      id: 'show-sheets',
      label: t('shell.sheets'),
      group: 'panels',
      keywords: '目录 图纸 树 sheets tree',
      icon: <FolderTree size={15} aria-hidden="true" />,
      active: options.sheetTreeOpen,
      onSelect: () => options.onShowLeftSidebar('sheets'),
    },
    {
      id: 'toggle-left',
      label: t('shell.toggleLeft'),
      group: 'panels',
      keywords: '折叠 左侧栏 left sidebar collapse',
      icon: <PanelLeftOpen size={15} aria-hidden="true" />,
      onSelect: options.onToggleLeftSidebar,
    },
    {
      id: 'toggle-right',
      label: t('shell.toggleRight'),
      group: 'panels',
      keywords: '折叠 右侧栏 属性 inspector right sidebar collapse',
      icon: <PanelRightOpen size={15} aria-hidden="true" />,
      onSelect: options.onToggleRightSidebar,
    },
    {
      id: 'inspector',
      label: t('shell.inspector'),
      group: 'panels',
      keywords: '属性 追踪 erc 端子排 inspector',
      icon: <LayoutGrid size={15} aria-hidden="true" />,
      onSelect: () => options.onOpenRightSidebar(),
    },
    {
      id: 'import-export',
      label: t('topbar.importExport'),
      group: 'panels',
      keywords: '导入 导出 import export io',
      icon: <Download size={15} aria-hidden="true" />,
      onSelect: () => options.onOpenRightSidebar('io'),
    },
    {
      id: 'history',
      label: t('topbar.history'),
      group: 'history',
      keywords: '历史 版本 快照 history versions',
      icon: <History size={15} aria-hidden="true" />,
      onSelect: options.onOpenHistory,
    },
    {
      id: 'undo',
      label: t('topbar.undo'),
      shortcut: '⌘Z',
      group: 'history',
      keywords: '撤销 undo',
      icon: <Undo2 size={15} aria-hidden="true" />,
      onSelect: options.onUndo,
    },
    {
      id: 'redo',
      label: t('topbar.redo'),
      shortcut: '⇧⌘Z',
      group: 'history',
      keywords: '重做 redo',
      icon: <Redo2 size={15} aria-hidden="true" />,
      onSelect: options.onRedo,
    },
    {
      id: 'language',
      label: lang === 'zh' ? 'Switch to English' : '切换到中文',
      group: 'settings',
      keywords: '语言 中文 英文 language english chinese',
      icon: <Languages size={15} aria-hidden="true" />,
      onSelect: options.onToggleLang,
    },
    {
      id: 'theme',
      label: theme === 'light' ? t('topbar.themeToDark') : t('topbar.themeToLight'),
      group: 'settings',
      keywords: '主题 深色 浅色 theme dark light',
      icon:
        theme === 'light' ? (
          <Moon size={15} aria-hidden="true" />
        ) : (
          <Sun size={15} aria-hidden="true" />
        ),
      onSelect: options.onToggleTheme,
    },
    {
      id: 'focus-mode',
      label: t('topbar.focusMode'),
      shortcut: '⌘\\',
      group: 'settings',
      keywords: '专注 模式 focus mode',
      icon: <Focus size={15} aria-hidden="true" />,
      active: options.focusMode,
      onSelect: options.onToggleFocusMode,
    },
    {
      id: 'shortcuts',
      label: t('topbar.shortcuts'),
      shortcut: '?',
      group: 'settings',
      keywords: '快捷键 帮助 keyboard shortcuts help',
      icon: <Keyboard size={15} aria-hidden="true" />,
      onSelect: options.onOpenShortcuts,
    },
  ]
}

interface EditorCommandPaletteProps extends BuildCommandPaletteItemsOptions {
  searchItems: (query: string) => CommandPaletteItem[]
  onClose: () => void
}

/** Editor-wired CommandPalette wrapper keeping item definitions out of App.tsx. */
export function EditorCommandPalette({
  searchItems,
  onClose,
  ...options
}: EditorCommandPaletteProps) {
  return (
    <CommandPalette
      items={buildCommandPaletteItems(options)}
      searchItems={searchItems}
      onClose={onClose}
    />
  )
}
