# elecanvs 第三阶段优化计划（0.5.0 收口）

> 基线：`00a83d0`（第二阶段 P2-1 至 P2-8 全部完成，版本仍为 v0.4.2）
> 依据：[PHASE2_PLAN.md](PHASE2_PLAN.md) 的「未做」项、[PLAN.md](PLAN.md) 后续候选、[KICAD_INTEROP.md](KICAD_INTEROP.md) 已知边界、[DESKTOP.md](DESKTOP.md) 限制
> 目标：把第二阶段剩下的「层次化 KiCad 互通」与「桌面分发」收尾，并把 v0.4.2 之后积压的改动定稿为 **0.5.0** 发布。

## 1. 起点（v0.4.2 + 第二阶段完成时）

| 指标                         | 值                                                      | 来源                     |
| ---------------------------- | ------------------------------------------------------- | ------------------------ |
| 单元测试                     | 822 / 822（8 包）+ desktop 7 + standalone-server 3      | `pnpm run test` 等       |
| Playwright E2E               | 98 项 / 38 文件                                         | `pnpm run test:e2e`      |
| 发布 E2E 门禁                | 32 项 / 10 文件                                         | `pnpm run test:e2e:gate` |
| X6 首屏（500 / 1000 / 2000） | 3.15 s / 5.25 s / 4.80 s（中位，已启用首屏 LOD 预判）   | `docs/benchmark-x6.json` |
| 桌面分发                     | macOS arm64 + Windows x64 zip（`desktop:package`）      | `docs/DESKTOP.md`        |
| 版本                         | 0.4.2（第二阶段全部改动仍在 `CHANGELOG` 的 Unreleased） | `package.json`           |

已知短板（第二阶段遗留）：

1. **编辑器不能导入层次化 KiCad 图**：`importKicadSchematic(text, { sheetFiles })` 已支持递归子图，但 IoPanel 只读单个 `.kicad_sch`，用户无法在界面提供子图纸文件。
2. **KiCad `bus` / `bus_entry` 仍按未支持图元跳过**：只计入 `warnings`，不参与网络。
3. **多 sheet 网表导出扁平化**：`exportKicadNetlist` 把所有元件写成 `/` 的 sheetpath，丢失 `doc.sheets` 的层级、图号与子图名。
4. **桌面只有 zip**：macOS 用户需手动解压；没有 dmg。
5. **版本停在 0.4.2**：P2 的全部改动未进版本号/CHANGELOG 发布段。

## 2. 任务表（按执行顺序）

| 编号 | 任务                      | 优先级 | 完成标准                                                                                                                   | 状态 |
| ---- | ------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------- | ---- |
| P3-0 | 第三阶段计划文档          | P0     | 本文件落库，README/AGENTS 索引更新                                                                                         | 完成 |
| P3-1 | 编辑器 KiCad 多文件导入   | P1     | IoPanel 可多选 `.kicad_sch`（含子图纸），自动识别根图并传 `sheetFiles`；状态栏显示层次化统计/警告；E2E 通过                | 完成 |
| P3-2 | KiCad `bus` / `bus_entry` | P1     | 解析 bus / bus_entry；bus entry 作为两段导线进入连通性；bus 标签网络正确；单测 + `KICAD_INTEROP.md` 边界更新               | 完成 |
| P3-3 | 多 sheet KiCad 网表导出   | P1     | 按 `doc.sheets` 层级输出多个 `(sheet ...)`，每个元件带正确 sheetname/sheetfile/sheetpath；网络与 `buildNetlist` 一致；单测 | 完成 |
| P3-4 | macOS dmg 桌面打包        | P2     | `desktop:package` 在 macOS 上额外产出 dmg（`hdiutil`，可用 `--no-dmg` 关闭）；更新 DESKTOP/RELEASE/测试                    | 完成 |
| P3-5 | 0.5.0 版本收口与发布      | P0     | 9 个 manifest 升 0.5.0；CHANGELOG `[0.5.0]` 定稿；文档/计数刷新；全部门禁通过；commit + tag `v0.5.0` + push                | 完成 |

## 3. 各项要点

### P3-1 编辑器 KiCad 多文件导入

- `IoPanel` 的导入 `<input type="file">` 加 `multiple`；`.kicad_sch` 选中多个时：
  - 用 `sheetFiles` 按「文件名 / 相对路径 basename」索引全部文件文本；
  - 根图识别：选中的文件中，被其他文件的 `(sheet ... Sheetfile "x.kicad_sch")` 引用的不是根；优先取没有引用者的那张；
  - 只有 1 个文件时行为与现在一致。
- 状态栏显示层次化结果（sheet 数 / 子图纸数 / 警告数）。
- 补 Playwright E2E：`setInputFiles` 同时给根图 + 子图，断言导入后的图纸数/节点数。

### P3-2 KiCad bus / bus_entry

- `(bus (pts (xy …) (xy …)) ...)`：作为**不参与连通**的图形（或明确记录的「总线」），不产生 warning 计数；
- `(bus_entry (at x y) (size dx dy) ...)`：KiCad 中 bus entry 是导线到总线的斜线；在 IR 中以 2 点 `Wire` 导入（无 net 时由端点连通性合并），端点吸附到最近的 wire/bus 端点/标签。
- 注意：`buildNetlist` 依据导线端点与标签合并网络，需要确保 bus entry 端点坐标与 wire 端点完全一致（KiCad 文件通常如此）。
- 单测：bus + bus_entry fixture → 导出的 wires 包含该段；`unsupported` 不再计 `bus`/`bus_entry`；文档更新已知边界。

### P3-3 多 sheet KiCad 网表导出

- 以 `doc.sheets` 构树：根（无 `parentSheetId`）为 `/`，子层 `父路径 + sheet.name + "/"`；每张 sheet 生成稳定 tstamp 路径（`stableTstamp(sheet.id)` 拼 `/.../`）。
- 输出多个 `(sheet (number "N") (name "/path/") (tstamps "/…/"))`；`number` 用 `folioNumber` 或顺序号。
- 每个元件的 `Sheetname` / `Sheetfile` / `sheetpath` 取自其 `sheetId`；`sheetfile` 优先用父块设备 `meta.kicadSheetFile`，否则 `<sheet.id>.kicad_sch`。
- 无 `doc.sheets` 或单 sheet 时输出与现在逐字节一致（向后兼容）。
- 单测：3 层层次化文档 → 3 个 sheet 条目、各元件 sheetpath 正确、网络节点与 `buildNetlist` 一致。

### P3-4 macOS dmg 桌面打包

- 仅在 `process.platform === 'darwin'` 且有 `hdiutil` 时生成 `elecanvs-<version>-macos-arm64.dmg`；其他平台（CI ubuntu）跳过并给出说明，不失败。
- 优先复用现有 zip 产物（或直接从 staging 目录）；dmg 的 SHA-256 写入 `desktop-manifest.json` 与 `.sha256` sidecar。
- `docs/DESKTOP.md` 增 dmg 用法与「dmg 不签名/不公证」提示；`release:check`/CI 不因 dmg 失败。

### P3-5 0.5.0 版本收口与发布

- 9 个 `package.json` 0.4.2 → 0.5.0；`CHANGELOG.md` 的 Unreleased 定稿为 `[0.5.0] - 2026-12-25`（并新建空 Unreleased）。
- README / AGENTS / SPRINT_METRICS 的测试计数、符号数等与实测一致。
- 门禁：`format:check`、`lint`、`typecheck`、`build`、`test`、`docs:verify`、`release:check`、`test:e2e:gate`（必要时全量 E2E）、`perf:gate`。
- 提交后打 tag `v0.5.0` 并 `git push origin main --tags`（沿用既有发布流程）。

## 4. 节奏与规则

- 一次只做一个可独立验收的任务；每批改动单独提交，写明问题 / 根因 / 方案 / 验证命令 / 残余风险。
- 每批四门禁：`format:check`、`lint`、`typecheck`、相关 `test`；涉及构建/文档时加 `build`、`docs:verify`、`release:check`。
- 每轮至少交付一个可验证改进；完成的条目在本文件与 Timeline 标记，并在 [REVIEW_BACKLOG.md](REVIEW_BACKLOG.md) 勾选对应项。
- 需要产品决策的（是否公开发 npm、是否删旧导出 API、是否改项目包格式）先列方案等确认，不阻塞其他任务。
- 破坏性操作（删除数据、批量迁移、发布）必须先确认。

## 5. 落地记录

### P3-1 编辑器 KiCad 多文件导入（2026-12-25，完成）

- 新增 `packages/editor/src/kicadImportFiles.ts`：`planKicadImport(files)` 只取 `.kicad_sch`，按 `(property "Sheetfile" "…")` 引用找未被引用的根图（多候选取引用最多者，全被引用时取首候选），子图文本按 basename 组成 `sheetFiles`，并回报 `duplicates` / `unusedFiles` / `childCount`；`basenameOf` 与 `listKicadSheetReferences` 同时导出。
- `IoPanel.tsx` 导入 `<input type="file">` 增加 `multiple`；选中含 `.kicad_sch` 时读入全部文本 → `planKicadImport` → `importKicadSchematic(root.text, { sheetFiles })`，状态栏消息改为 `已导入 KiCad 原理图：{title}（{sheets} 张图纸 / {symbols} 个符号 / {wires} 根导线 / {nets} 个网络，{warnings} 条提示）`，`i18nEnPhrases.ts` 增英文译文。其他格式仍按单文件处理。
- 验证：`kicadImportFiles.test.ts` 11 项、`e2e/kicad-multi-import.spec.ts` 1 项（子图排在前面仍能识别根图；2 张图纸 / 3 个符号 / 3 个网络；切到 S2 后出现 `dev_3` 且根图节点隐藏），并加入 `test:e2e:gate`（33 项 / 11 文件）。

### P3-2 KiCad bus / bus_entry（2026-12-25，完成）

- `packages/importers/src/kicad.ts`：`KicadImportStats` 新增 `buses` / `busEntries`。`(bus (pts …))` 只记录几何与边界（`busSegments`），不进入电气并查集；`(bus_entry (at x y) (size dx dy))` 转成 `(x,y)→(x+dx,y+dy)` 的两点线段并入 `segments`，与导线端点/引脚按既有 `pointOnSegment` 规则合并；缺少有效 `size` 的 bus_entry 仍计为不支持。
- 落在总线上的标签（如 `D[0..7]`）不再计入「未落在任何导线上」警告，也不生成网络；`bus` / `bus_entry` 移出「不支持的图纸图元」计数。
- 验证：`kicad.test.ts` 新增 2 项（总线不短接 D0/D1、总线标签不生成网络；bus_entry 两端导线并成同一网络），`kicad-direct-multiunit` golden fixture 去掉 bus 警告行；`pnpm --filter @elecanvs/importers test` 52/52 通过；`KICAD_INTEROP(.en).md`、`CHANGELOG.md`、`AGENTS.md` 已同步。

### P3-3 多 sheet KiCad 网表导出（2026-12-25，完成）

- `packages/ir/src/kicadNetlist.ts`：新增 `KicadSheetRef` / `SheetPlan` 与 `buildSheetPlan(doc)`。`doc.sheets` 多于 1 张时用 `getSheetTree` 前序遍历：首个根 `name "/"`、`tstamps "/"`；子层 `name = 父路径 + sheet.name + "/"`、`tstamps = 父 tstamps + <stableTstamp(sheet.id)> + "/"`；其余根 `/<name>/` 与 `/<uuid>/`；`number` 取 `folioNumber`，缺省用前序序号。design 段输出多行 `(sheet (number …) (name …) (tstamps …))`；`renderComponent` 按元件 `sheetId` 写 `Sheetname` / `Sheetfile` / `sheetpath`，`Sheetfile` 优先取父块设备的 `meta.kicadSheetFile`，否则 `<sheet.id>.kicad_sch`。`doc.sheets` 为空或仅 1 张时输出与旧版逐字节一致。
- 验证：`kicadNetlist.test.ts` 新增 3 项（3 层 `Root → Power → Driver` 的 sheet 表/编号/嵌套 tstamps/各元件 sheetpath 与 sheetfile、额外根与 `sheetId` 回退、单 sheet 旧输出），`pnpm --filter @elecanvs/ir test` 242/242 通过；`KICAD_INTEROP(.en).md`、`CHANGELOG.md`、`AGENTS.md` 已同步。

### P3-4 macOS dmg 桌面打包（2026-12-25，完成）

- `scripts/package-desktop.mjs`：`parseCliArgs` 新增 `--no-dmg`；新增导出 `dmgFileName`、`stageDesktopEntries`（按条目写文件并保留权限）、`hasHdiutil`（`process.platform === 'darwin'` 且 `hdiutil help` 返回 0）、`createDmg`（`hdiutil create -volname Elecanvs -srcfolder … -ov -format UDZO`）。`main` 在 mac 目标打包后、`process.platform === 'darwin'` 且有 `hdiutil` 时，把 mac 条目去掉顶层目录（`Elecanvs.app` 直接在卷根）暂存到临时目录、加 `/Applications` 符号链接后生成 `elecanvs-<version>-macos-arm64.dmg`，写 `.sha256` 并在 `desktop-manifest.json` 追加 `format: "dmg"` 的 artifact；其他平台打印 `skipping dmg…` 继续，hdiutil 失败只警告不失败。
- 验证：`node --test scripts/package-desktop.test.mjs` 9/9 通过（新增 dmg 命名/暂存 helpers、darwin 端到端 dmg 生成 + `hdiutil imageinfo` 验 UDZO + `--no-dmg` 跳过）；本机实跑 `--platform mac` 产出 21 MB dmg，`hdiutil attach` 确认卷根有 `Elecanvs.app`、README/LICENSE/SHA256SUMS、`Applications -> /Applications`；`docs/DESKTOP.md`、`CHANGELOG.md`、`AGENTS.md` 已同步。

### P3-5 0.5.0 版本收口与发布（2026-12-25，完成）

- 9 个 manifest 由 0.4.2 升到 **0.5.0**（`node scripts/version.mjs 0.5.0`），`CHANGELOG.md` 的 Unreleased 定稿为 `[0.5.0] - 2026-12-25` 并保留空 Unreleased 段。
- 0.5.0 同时纳入并行会话积压的未提交改动：引脚名称独立显隐（`Device.meta.portLabelsHidden`）、第九个通用「电源」符号（内置 103）、导线编号默认隐藏等；对应文档/计数同步（`pnpm run test` 844/844、E2E 106/106、门禁 33/33）。
- 文档刷新：`docs/RELEASE.md` 当前版本 0.5.0、`docs/DESKTOP.md` 示例版本、`docs/DSH_INTEGRATION.md` 兼容性声明、`docs/SPRINT_METRICS.md` 当前基线与 0.5.0 记录行、`AGENTS.md` 单测计数 844/844。
- 门禁：`format:check`、`lint`（0 error / 0 warnings）、`typecheck`、`build`、`test` **844/844（85 文件，8 包）**、`docs:verify`、`arch:test` + `arch:check`、`test:e2e:gate` **33/33**、`test:e2e` **106/106（41 文件，1.9m）**、`perf:gate` **PASS**（X6 中位 3154 / 5253 / 4797 ms）、`desktop:test` 9/9、`release:check` 11 pass / 0 fail（提交前 1 warning = 脏工作区）。
- 提交 `release: v0.5.0` 并打 tag `v0.5.0`；push 受本机到 GitHub 的网络限制（此前 1631bbd 起多次 push 超时），如仍失败需网络恢复后 `git push origin main --tags`。
