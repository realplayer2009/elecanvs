# UI 美化执行说明（P0–P3）

本文记录 P3-2 的默认符号与示例视觉调整，并作为 P3-4 更新截图的统一取景与验收依据。截图应在最终 UI 集成后重新生成，不要沿用旧图判断布局。

## 1. 视觉 token

UI shell 的语义 token 集中在 `packages/editor/src/styles/tokens.css`，P3-2 的默认 SVG 符号复用同一组中性色，避免画布图元与界面出现两套灰度。

| 用途            | Light                       | Dark                                             |
| --------------- | --------------------------- | ------------------------------------------------ |
| 画布/页面底色   | `--canvas-bg: #f8fafc`      | `--canvas-bg: #0f172a`                           |
| 符号本体        | `#ffffff`                   | 保持工程图白底，保证打印与深色 UI 下的图元可读性 |
| 主边框          | `--border-subtle: #e2e8f0`  | `--border-subtle: #263449`                       |
| 强边框/符号描边 | `--border-strong: #cbd5e1`  | `--border-strong: #3b4a61`                       |
| 标题文本        | `--text-primary: #0f172a`   | `--text-primary: #e2e8f0`                        |
| 次要文本        | `--text-secondary: #475569` | `--text-secondary: #aebdd0`                      |
| 弱化文本/端口号 | `--text-tertiary: #64748b`  | `--text-tertiary: #8291a7`                       |
| 悬停表面        | `--surface-hover: #eaf0f7`  | `--surface-hover: #223047`                       |
| 品牌强调        | `--accent: #1d4ed8`         | `--accent: #60a5fa`                              |

默认符号的具体规则：

- 柜内通用图元使用 1.25px `#cbd5e1` 描边、6px 圆角、`#ffffff` 本体；头部使用 `#f1f5f9`，分隔线使用 `#e2e8f0`。
- 标题使用 `#334155`，说明/规格使用 `#475569`，端口与辅助编号使用 `#64748b`；不再使用大面积青绿、深蓝或紫色填充。
- 动力与安全语义仍保留颜色：10kV 相色、保护/接地、机器人动力与 CAN、电源母线等不因“轻量化”而失去电气识别。
- `generic_component` 的 SVG 只保留一个 `CUSTOM COMPONENT` 标题头部；名称、规格与端口文字由现有独立标签/通用元件面板承担，避免同一信息在符号内部重复绘制。
- 端子排编号位于接点连线上方，避免连接线穿过数字。

## 2. 布局规则

- 位号标签默认位于图元上方 14px，名称标签默认位于图元下方 16px；标签节点高 20px。`meta.tagLabelDx/Dy`、`meta.nameLabelDx/Dy` 用于覆盖默认偏移。
- 标签属于其图元，不应压住相邻图元本体、端口或其他标签；长名称优先使用现有标签独立移动能力微调，不通过缩放图元掩盖问题。
- 分组框标签保持在框体顶部中央；组内首个图元的位号与组标签之间保留明显呼吸空间。柜内示例将 U1 下移 10px，并同步增加分组框高度。
- `generic_component` 内部端口文字不得与标题、边框或接点重叠；四边端口 id、电气类型、offset 与尺寸语义保持不变。
- 示例排版调整只改坐标、分组尺寸或标签偏移；不新增/删除设备、端口、导线，不改变网络连接。

## 3. P3-2 示例调整

| 示例                                            | 调整                                       | 结果                                             |
| ----------------------------------------------- | ------------------------------------------ | ------------------------------------------------ |
| `examples/10kv-secondary.elecanvs.json`         | `K1` 纵坐标 250 → 258                      | 消除 LP1 名称与 K1 位号的默认标签交叠            |
| `examples/cabinet-wiring.elecanvs.json`         | `U1` 纵坐标 170 → 180；`g1` 高度 237 → 249 | 增加组标签与 U1 位号间距，图元仍完整位于分组框内 |
| `examples/robotics-harness.elecanvs.json`       | 仅审计                                     | 首屏默认标签未发现交叠，无需改动                 |
| `examples/nested-control-cabinet.elecanvs.json` | 按 S1/S2/S3 分页审计                       | 默认标签未发现交叠，无需改动                     |

内置示例源同步调整了 `packages/ir/src/samples.ts` 与 `packages/ir/src/cabinetSample.ts`，确保顶栏内置示例与 `examples/` 导出的 JSON 使用一致布局。导线未显式保存折点，随端口位置自动重算，接线语义不变。

## 4. 交互变化与截图状态

本次改造覆盖 P0 的布局与导航修复、P1 的组件视觉升级、P2 的 Shell/命令面板/检查器，以及 P3 的默认图元与示例美学。以下变化应在 P3-4 截图中体现：

- **Shell**：左侧符号库、中央画布、右侧 Inspector 与顶栏采用统一表面/边框/悬停 token；sidebar 与画布交界处提供边缘箭头，可随时折叠/展开元件库；≤1024px 且无持久化选择时默认收起两侧面板，保留用户手动展开/收起选择。
- **新建图纸**：提供模板化新建对话框；已有图纸时创建空白图纸需确认，草稿恢复提示也可取消。
- **Symbol hover / detail**：符号卡悬停显示收藏与详情入口；详情浮层展示大预览、双语说明、标准、领域、别名与端口信息。
- **Command palette**：`⌘/Ctrl+K` 打开，支持分组过滤、方向键选择、Enter 执行、Esc 或点击遮罩关闭；可直接触发项目文件选择，其他弹窗打开时不会叠加命令面板。
- **Focus mode**：`⌘/Ctrl+\` 进入专注模式，自动收起两侧面板并记住之前的状态。
- **Inspector**：属性、追踪、ERC、端子排、AI 补丁、I/O 使用分段式标签栏；选中对象后展示对应上下文表单与计数。
- **Dark theme**：顶栏切换浅色/深色主题，选择写入 `localStorage` 的 `elecanvs-theme`，并通过 `data-theme` 驱动语义 token；`index.html` 在首屏渲染前预应用主题，避免闪白。深色模式下画布导线/标签/端口及符号库预览图自动适配高对比度显示（导出 SVG/PNG/PDF 保持工程图白底黑线）。
- **Canvas view controls & brand badge**：右下角「显示小地图」与缩放/适应/网格胶囊置于 `.canvas-stage` 内，不再遮挡底部 `SheetTabs` 右侧「新建图纸页 / 复制 / 移动」按钮；顶栏版本角标直接读取 `package.json`（`v0.3.0`）；符号库筛选栏重构为「全部分类」整行 +「全部标准」与收藏/最近按钮同行，避免窄侧栏截断为 `全…`。
- **History / autosave**：支持 IndexedDB 草稿恢复、手动与 20 秒自动快照、版本对比与回退；文档已同步真实快捷键。
- **Modal accessibility**：命令面板、新建图纸、符号详情、图纸删除确认、快捷键帮助与版本历史统一接入焦点陷阱、焦点恢复与 Escape 关闭；顶栏菜单支持方向键/Home/End 导航。

## 5. P3-4 截图清单

统一使用 1440×900（另补一张 1280×720 检查窄屏），关闭无关系统通知，固定浏览器缩放 100%。每张图保留足够上下文，不要只截局部控件。

| 编号 | 画面            | 取景与状态                                                                                           | 实际文件                                  |
| ---- | --------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 1    | Shell 总览      | 打开默认 `cabinet`（柜内端子接线图，94 符号），显示顶栏 `v0.3.0`、符号库、画布、Inspector 与图纸页签 | `docs/screenshots/ui-shell.png`           |
| 2    | Symbol hover    | 符号卡悬停显示收藏与详情快捷按钮                                                                     | `docs/screenshots/ui-symbol-hover.png`    |
| 3    | Symbol detail   | 打开 `220VAC 电源入口` 详情，确认双语说明、规格、别名与端口信息无叠压                                | `docs/screenshots/ui-symbol-detail.png`   |
| 4    | Inspector       | 选中 U1，展示属性页签、表单分组、锁定/旋转/缩放与端口信息                                            | `docs/screenshots/ui-inspector.png`       |
| 5    | Command palette | `⌘/Ctrl+K` 打开，保留高亮选中项与快捷键提示                                                          | `docs/screenshots/ui-command-palette.png` |
| 6    | Dark theme      | 选中 U1 后切换深色主题，确认导线、标签、符号缩略图、边框与悬停对比度充足                             | `docs/screenshots/ui-dark-theme.png`      |
| 7    | 窄屏回归        | 1280×720（重置为浅色主题）检查两侧面板、画布宽度、页签栏无遮挡与无横向溢出                           | `docs/screenshots/ui-compact-1280.png`    |
| 8    | 示例首屏回归    | 四个示例已完成几何审计；重点检查 LP1/K1、U1/分组框、机器人 CAN 标签、嵌套页签导航                    | 见第 3 节审计记录                         |

## 6. 验证记录

- `pnpm --filter @elecanvs/symbols test`：3 个测试文件、31 项测试通过。
- `pnpm --filter @elecanvs/symbols build`：通过。
- `pnpm --filter @elecanvs/ir test`：10 个测试文件、176 项测试通过。
- `pnpm --filter @elecanvs/ir build`：通过。
- `pnpm run build`：7 个 workspace 包与 Vite 生产构建通过。
- `pnpm --filter @elecanvs/editor typecheck`：通过。
- `pnpm run format:check`：通过。
- `pnpm run test`：6 个包、357 项测试通过；编辑器新增 `genericComponent` / `deviceLock` 12 项单元测试通过。
- `env -u CI pnpm exec playwright test --workers=1`：42 项生产预览 E2E 通过。
- `node packages/editor/scripts/verify-ui-redesign.mjs`：**44 项**视觉、响应式、暗色对比度、胶囊不遮挡与键盘验收全部通过（0 运行时错误）。
- `pnpm run docs:verify`：13 个 Markdown、139 个相对链接、69 条命令与 11 个工具名校验通过。
- 四个示例 JSON 均通过 `validateDocument` 导入校验；按实际页面与标签盒几何复查，默认标签之间及标签与其他图元本体之间的交叠计数为 0。

P3-4 生成截图后，应再次检查：标签不截断、图元不被浮层遮挡、深色模式对比充足、命令面板与 Inspector 在 1280px 宽度下仍可操作。
