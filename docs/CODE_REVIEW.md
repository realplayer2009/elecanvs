# elecanvs 整体代码 Review

> 审查日期：2026-12-25
> 审查基线：`main` @ `d9ca46b`（工作树干净）
> 审查方式：静态代码阅读、依赖与 import closure 分析、只读运行探针、工程门禁复跑；未修改业务代码，未运行真实模型或浏览器 E2E。
> 说明：本报告保留审查时的基线与发现；后续修复进度与证据见 [OPTIMIZATION_PLAN.md](OPTIMIZATION_PLAN.md) 和 [REVIEW_BACKLOG.md](REVIEW_BACKLOG.md)。

## 1. 总体结论

**综合质量：7/10；包级架构健康，editor 与持久化边界是当前主要风险。**

项目已经具备完整的电气领域底座：IR 单一事实源、Schema/语义校验、Patch/Diff、ERC/Netlist、项目包、导入导出、DSH 工具与编辑器都已成形。包依赖保持单向无环，浏览器/Node 运行时分离目前也有效，不需要推倒重写。

当前问题不是“代码风格”或“测试数量”，而是三类系统性风险：

1. **数据安全边界不完整**：非法 IR 可绕过统一校验进入写盘；本地文件夹保存可覆盖其他项目；多文件保存非原子。
2. **editor 状态与异步竞态复杂**：base/preview/effective 多套文档语义、state/ref 双源、ELK 旧结果可覆盖新工作。
3. **领域与运行时边界仍靠约定**：端子排双实现、桥接协议双份、DSH Client 未真正接入包装载链。

因此，后续工作应以“数据不丢、状态确定、领域一致、接口可验证”为目标，而不是继续优先堆功能。

## 2. 质量分项

| 维度             | 评价   | 说明                                                                        |
| ---------------- | ------ | --------------------------------------------------------------------------- |
| 领域建模与 IR    | 8/10   | 类型、Schema、语义校验、追踪、ERC、导出较完整；仍缺统一写边界。             |
| 包结构与依赖方向 | 7.5/10 | 7 包 DAG 无环、无未声明 workspace import；局部领域耦合偏高。                |
| editor 可维护性  | 5/10   | `App.tsx` 约 2,854 行，`useElecanvsGraph.ts` 1,046 行，状态所有权过度集中。 |
| 数据安全与持久化 | 4.5/10 | 存在跨项目覆盖、非原子多文件写、草稿静默失败等高风险路径。                  |
| 异步与状态正确性 | 5/10   | preview、undo、active sheet、layout 之间缺少统一事务/revision 约束。        |
| 测试与工程门禁   | 7.5/10 | 418 个单测与 CI 基础扎实；editor 单测未接入根链，关键状态机缺少回归。       |
| 性能             | 5/10   | ELK 已移入 Worker；X6 全量重建导致 2000 图元整图渲染约 37.4 秒。            |
| DSH 集成         | 5.5/10 | host 工具可用，但 package 未声明 `dsh.client`，Web 侧栏桥接不会自动装载。   |

## 3. 耦合情况

**总体耦合：中等；局部高。**

| 范围             | 评级  | 依据                                                                                                                 |
| ---------------- | ----- | -------------------------------------------------------------------------------------------------------------------- |
| 包级结构耦合     | 低—中 | `ir` 不依赖其他 workspace 包；symbols/importers/dsh-utils 单向依赖 ir；editor 作为组合根高扇出合理。                 |
| 领域语义耦合     | 中—高 | IR 旧端子 exporter 与 terminal-plugin 新引擎并存；同一文档在不同入口输出不同行/列语义。                              |
| editor 内部耦合  | 高    | App 同时拥有文档、撤销、preview、选择、项目 IO、草稿、历史、桥接与 UI 状态；ref 用于规避陈旧闭包，形成第二套状态源。 |
| 浏览器/Node 边界 | 中    | 当前 closure 无 `node:` 泄漏，但 root 与 `./dsh` 共用依赖图，缺少强制门禁。                                          |
| 协议耦合         | 中    | host/editor 各自实现 origin/session/requestId 校验，没有共享 contract test。                                         |

结论：**“包与包之间”不严重，“editor 内部”和“领域语义”较严重。** 优先拆状态所有权与统一写边界，收益远大于按行数机械拆文件。

## 4. 工程基线复跑

在干净提交 `d9ca46b` 上执行：

| 命令                     | 结果                                                         |
| ------------------------ | ------------------------------------------------------------ |
| `pnpm run format:check`  | 通过                                                         |
| `pnpm run lint`          | 0 error / 29 warning，均为 editor hooks/ref 相关             |
| `pnpm run typecheck`     | 通过                                                         |
| `pnpm run build`         | 7 包通过；前端主 chunk 3,305.72 kB（gzip 976.52 kB）         |
| `pnpm run test`          | 6 包 418/418 通过                                            |
| `pnpm run docs:verify`   | 13 Markdown / 141 links / 69 commands / 11 tool names 全通过 |
| `pnpm run release:check` | 11 passed / 0 failed / 0 warning，工作树干净                 |

说明：Playwright 43 项、无头 Chrome 核验、真实模型 E2E 本次未重跑；性能数字引用仓库既有基准。

## 5. 关键发现

### P0：数据安全与状态正确性

#### RV-01 IR 校验未形成统一写边界

- 证据：[`packages/ir/src/patch.ts:587–598`](../packages/ir/src/patch.ts#L587-L598) 的 `applyPatchAtomic` 只检查 operation errors；[`packages/dsh-plugin/src/index.ts:406–434`](../packages/dsh-plugin/src/index.ts#L406-L434) 与 [`packages/terminal-plugin/src/dsh.ts:88–99`](../packages/terminal-plugin/src/dsh.ts#L88-L99) 直接写回。
- 实测：以 10 kV 示例为输入，`applyPatchAtomic` 添加只有 `id` 的设备时返回 `issues.length===0`、设备数从 13 变为 14，但结果 `validateDocumentSchema(...).valid===false`。
- 同类缺口：[`packages/ir/src/validate.ts:13–206`](../packages/ir/src/validate.ts#L13-L206) 只检查形状、ID 与坐标，不检查 wire/bridge/harness/sheet/interface 的悬空引用。
- 影响：schema-invalid 或语义断裂文档可进入磁盘、preview 或项目包；`atomic` 只保证 Patch 操作回滚，不保证结果文档合法。
- 建议：建立统一 `commitDocument`/`applyPatchValidated` 与 `validateDocumentIntegrity`，所有写入口强制 schema + 引用完整性校验。

#### RV-02 本地文件夹保存未绑定文档身份，且三文件非原子

- 证据：[`packages/editor/src/App.tsx:1768–1838`](../packages/editor/src/App.tsx#L1768-L1838)；[`packages/editor/src/localProject.ts:193–227`](../packages/editor/src/localProject.ts#L193-L227)。
- 场景：打开项目 A → 导入 B/新建模板 → “保存到当前文件夹”，仍覆盖 A 的 `project.elecanvs` 与 `document.json`。
- 影响：跨项目数据覆盖；manifest 写成功后正文失败会留下不一致项目。
- 建议：目录句柄与 document/project identity 绑定；保存前校验；临时文件 + 备份 + 提交标记/失败回滚。

#### RV-03 ELK 自动布局异步结果可覆盖新编辑或复活已拒绝 preview

- 证据：[`packages/editor/src/App.tsx:1586–1591`](../packages/editor/src/App.tsx#L1586-L1591)。
- 场景：布局期间继续编辑、切页/示例，或 preview 可见时布局后立即拒绝；旧结果返回仍整档 `commitDoc`。
- 建议：捕获 documentId/revision/previewRevision，仅完全匹配时应用；busy guard；preview 存在时先要求应用/拒绝；`finally` 复位并提示失败。

#### RV-04 写授权、覆盖保护与 CAS 未形成运行时边界

- 证据：[`packages/dsh-plugin/src/index.ts:736–740`](../packages/dsh-plugin/src/index.ts#L736-L740) 只注册工具，没有注入 system prompt、orchestrator、`tools/pre-execute` ask 或 runtime guard；[`packages/dsh-plugin/src/index.ts:428–434`](../packages/dsh-plugin/src/index.ts#L428-L434) 对 `write=true` 直接写盘且不强制 ERC 阻断；[`packages/dsh-utils/src/atomic.ts:96–158`](../packages/dsh-utils/src/atomic.ts#L96-L158) 的 hash/revision 检查与 rename 分离。
- 影响：提示词中的“预览→确认→写入”和 ERC 阻断不是运行时保证；import/export 的 `outPath` 可静默覆盖既有甚至同源文件；两个并发 writer 可同时通过 CAS 检查后 last-writer-wins；部分 patch/configure 失败仍以 `ok:false` 的成功 JSON 返回，Agent 可能继续后续流程。
- 建议：建立统一 WriteGateway，所有 mutation 强制 expectedHash、审批/确认、锁或真正 CAS、备份与审计；导出默认拒绝覆盖，显式 `overwrite: true` 才允许；编辑器示例/模板替换增加 dirty 检查与草稿 flush。

#### D-01 KiCad 直接脚对脚导线被丢弃，且测试锁定错误行为

- 证据：[`packages/importers/src/kicad.ts:1177–1237`](../packages/importers/src/kicad.ts#L1177-L1237) 收集 direct pair 后直接 `continue`，不生成 wire；[`packages/importers/src/kicad.test.ts:382–390`](../packages/importers/src/kicad.test.ts#L382-L390) 明确期望直连后 `wires.length===0`；[`packages/ir/src/netlist.ts:206–214`](../packages/ir/src/netlist.ts#L206-L214) 只靠 wire 合并端口。
- 影响：R1.2 与 R2.1 直接一根导线、无 label/转点时，IR 丢物理导线，netlist 将两脚拆成两个网络，trace/BOM/KiCad netlist/ERC 全部失真。
- 建议：保留物理 wire，或引入显式 connection 模型并让 netlist/ERC/导出共同消费；把测试改为网络等价性断言，而不是固定丢线行为。

### P1：领域一致性与运行时集成

#### RV-05 端子排领域逻辑双实现

- 证据：[`packages/ir/src/exporters.ts:194–280`](../packages/ir/src/exporters.ts#L194-L280) 与 [`packages/terminal-plugin/src/engine.ts:477–564`](../packages/terminal-plugin/src/engine.ts#L477-L564)。
- 实测：`10kv-secondary` 旧 5 行/新 3 unit；`cabinet-wiring` 8/4；`nested-control-cabinet` 12/10。旧 CSV 与新 CSV 列语义也不同。
- 影响：AI 工具、editor CSV/Excel、terminal 工具对同一文档给出不同“真相”。
- 建议：只保留一个 terminal domain service；IR 旧 exporter 删除或委托；跨入口 golden test。

#### RV-06 DSH Client 未接入真实装载链

- 证据：[`packages/dsh-plugin/package.json:7–25`](../packages/dsh-plugin/package.json#L7-L25) 只有 `./client` export，没有 `dsh.client`；[`cordis.patch.yml:7–15`](../cordis.patch.yml#L7-L15) 只挂 host。
- 影响：host 工具可调用，但 Web 会话右侧栏/iframe/postMessage 不会自动出现；orchestrator 也未接入 runtime；`cordis.patch.yml` 硬编码绝对路径并让两个插件共享全局 `examples` rootDir，不可移植且无会话隔离。
- 建议：按当前 DSH client manifest/build contract 产出 `__ModuleLoader__.load` 模块，使用真实 Sidebar 注册类型；注入提示词与编排；rootDir 绑定 Session workspace；补 clean-clone 与真实 Web/headless 集成 CI。

#### RV-07 桥接协议双份实现

- 证据：[`packages/dsh-plugin/src/bridge.ts`](../packages/dsh-plugin/src/bridge.ts) 与 [`packages/editor/src/hooks/useDshBridge.ts`](../packages/editor/src/hooks/useDshBridge.ts)。
- 影响：origin/session/requestId 校验容易漂移，回归。
- 建议：抽零依赖 bridge-protocol 包，共享类型、validators、错误码，并做双向契约测试。

#### RV-08 端子不变量仍分散，短接/编号/参数校验会破坏既有数据

- 证据：[`packages/editor/src/components/panels/TerminalPanel.tsx:315–323`](../packages/editor/src/components/panels/TerminalPanel.tsx#L315-L323) 调用 `clearTerminalShortings`；[`packages/terminal-plugin/src/engine.ts:1337–1348`](../packages/terminal-plugin/src/engine.ts#L1337-L1348) 直接清空 `dev.bridges`。
- 同类问题：`add` 会整体替换 bridges 并吞掉未映射 legacy/其他桥；`autoRenumber` 只改显示编号，不改 port.id、wire 端点与 bridges；带前缀编号 append 可能生成重复 ID；create/configure 对越界 unitCount、非法 enum 静默归一化；未知 export format 静默降级 Markdown。
- 影响：电气连接静默丢失、ID 冲突、引用错位，且调用方看到“成功”。
- 建议：把编号、port ID、wire 端点、bridges、短接组集中为单一不变量服务；add 只增量合并，set/clear 明确 scope；工具边界严格拒绝非法参数；补混合旧文档与 property-based tests。

### P1：IR/领域语义专项

#### D-02 netlist、ERC、trace 对连通性使用不同事实源

- 证据：[`packages/ir/src/netlist.ts:206–233`](../packages/ir/src/netlist.ts#L206-L233) union wire/bridge/hierarchy；[`packages/ir/src/erc/rules.ts:28–72`](../packages/ir/src/erc/rules.ts#L28-L72) 走独立 connMap 并自动穿透端子；`:104–130` 的 dc-short 只看直接 wire；`:217–290` 的 dangling/CT-open 只看 wires.length。
- 同类问题：`doc.nets`/`netId` 在 netlist 中只用于选名字/类型，不参与 union；两个不相连片段共享 netId 会被拆开且无告警。
- 影响：桥接短路漏报、跨层或桥接引脚误报开路；显式网络声明被静默否定；netlist 与 ERC 互相矛盾。
- 建议：建立唯一连通性内核，明确 `netId`、terminal、bridge、hierarchy 的优先级与冲突规则；ERC/trace/BOM/导出共同消费同一结果。

#### D-03 QET 端子 ID 全局映射会跨元件误接，多 folio 只导入第一页

- 证据：[`packages/importers/src/qet.ts:282–333`](../packages/importers/src/qet.ts#L282-L333) 用全局 `terminalOwner` Map，以本地 `terminal.attrs.id` 为键，后写覆盖；`:397–406` 导线解析忽略 `element1/element2`；`:261–278` 只取 `diagrams[0]`。
- 影响：两个元件各有本地端子 `id=1` 时会被静默重接；多页 QET 的其余页元件/导线完全不进入 IR。
- 建议：以 `(elementUuid, terminalId)` 联合解析并优先使用 conductor 的 element 字段；遍历所有 diagram 或显式返回 unsupported/warnings，禁止静默截断。

#### D-04 KiCad 多单元同 reference 被拆成重复 tag 设备

- 证据：[`packages/importers/src/kicad.ts:941–1044`](../packages/importers/src/kicad.ts#L941-L1044) 每个 placed symbol 独立生成 `dev_N`，不按 reference 聚合；[`packages/ir/src/entities.ts:44–59`](../packages/ir/src/entities.ts#L44-L59) 重复 tag 时返回首个。
- 影响：U1 unit 1 与 U1 unit 2 导入为两个 U1，AI、跳转和按 tag 查找目标不确定，IR 层已丢多单元身份。
- 建议：按 project/sheet/reference 聚合为多单元设备或显式 unit 模型，并校验 tag 在作用域内唯一。

#### D-05 History 回退不是精确回退

- 证据：[`packages/ir/src/patchBuilder.ts:103–110`](../packages/ir/src/patchBuilder.ts#L103-L110) 忽略 nets、数组顺序与 optional absent/empty；`:112–228` 无 remove_net/reorder；[`packages/ir/src/history.ts:70–110`](../packages/ir/src/history.ts#L70-L110) 完全依赖 buildPatch。
- 影响：快照与当前仅 nets/顺序不同，或删除中间 wire 后重建时，restore 返回 `ok=true` 但文档不与 snapshot 深度相等。
- 建议：历史回退直接原子替换已校验 snapshot，或补齐完整 patch 代数；增加深度相等性质测试。

#### D-06 按页过滤会丢跨页 wire，并留下悬空 harness 引用

- 证据：[`packages/ir/src/sheets.ts:60–98`](../packages/ir/src/sheets.ts#L60-L98) 只保留两端都在当前页的 wire，不过滤/重映射 harnesses 与 nets。
- 影响：源在 S1、目标在 S2 的 wire 在 S1/S2 都消失；过滤结果中的 harness 仍引用已移除 wire。
- 建议：定义 wire 的 owner sheet 或跨页 continuation；过滤时同步裁剪/重映射 harness/net，并对结果执行完整性校验。

### P1：editor 可维护性、性能与测试

#### RV-09 App/Graph hook 过度集中，state/ref 双源

- 证据：[`packages/editor/src/App.tsx`](../packages/editor/src/App.tsx) 约 2,854 行；[`packages/editor/src/hooks/useElecanvsGraph.ts`](../packages/editor/src/hooks/useElecanvsGraph.ts) 1,046 行；render 期手动同步 doc/base/preview/selection ref。
- 建议：以状态所有权拆分 document/history/preview、selection、project IO、bridge、canvas interactions；用 reducer/external store 消除 render 期 ref 同步。

#### RV-10 每次文档/preview 变化全量重建 X6

- 证据：[`packages/editor/src/x6Adapter.ts:644–665`](../packages/editor/src/x6Adapter.ts#L644-L665)；[`docs/PERFORMANCE.md`](PERFORMANCE.md) 记录 2002 图元整图中位约 37.4 秒。
- 建议：稳定 Graph 生命周期，cell diff/局部更新；preview 使用 overlay 或事务层；建立 500/1000/2000 图元交互性能门禁。

#### RV-11 undo/redo 后 active sheet 与 selection 未归一化

- 证据：[`packages/editor/src/App.tsx:971–1028`](../packages/editor/src/App.tsx#L971-L1028)、[`packages/editor/src/App.tsx:1445–1479`](../packages/editor/src/App.tsx#L1445-L1479)。
- 场景：新建/复制页后 Ctrl+Z，文档撤销但 `activeSheetId` 指向已删除页，画布空白。
- 建议：undo 后统一 reconcile active sheet、selection、trace、terminal highlight。

#### RV-12 preview 期间各写入口语义不一致

- 证据：属性面板基于 base doc 修改并清空 preview；添加符号/文字等入口基于 effective doc，可能连同 preview 一起应用。
- 建议：preview 期间统一只读或显式“应用后编辑”；所有写入口共用 guard 与 document resolver。

#### RV-13 草稿/历史/自定义符号持久化缺少可靠性与配额治理

- 证据：[`packages/editor/src/draftStore.ts`](../packages/editor/src/draftStore.ts) 单槽、防抖未 flush、失败静默；[`packages/editor/src/historyStore.ts`](../packages/editor/src/historyStore.ts) 全表扫描、无全局配额；自定义符号 localStorage 失败被吞掉。
- 建议：按 documentId 分槽、pagehide flush、失败可见、历史索引与全局预算、符号存储迁移 IndexedDB。

#### RV-14 editor 单测未接入根验证链

- 证据：[`packages/editor/package.json:8–14`](../packages/editor/package.json#L8-L14) 无 `test` script；根 `test`/`test:coverage` 不包含 editor。
- 建议：优先覆盖文件夹覆盖、写失败、layout 竞态、preview、undo 页、混合短接，再接入根 CI。

### P2：长期治理

#### RV-15 自定义符号 registry 为进程级全局状态

- 证据：[`packages/symbols/src/index.ts:2248–2370`](../packages/symbols/src/index.ts#L2248-L2370)；打开项目只追加、不清除旧项目符号，保存时打包全局 customSymbols。
- 影响：项目 B 继承项目 A 符号，保存 B 可能夹带 A；多实例/测试互相污染。
- 建议：project-scoped `SymbolRegistry`，内置库冻结，通过 context/参数注入。

#### RV-16 Schema/类型/版本与 ID 生成多源

- 证据：TS 类型、TS schema mirror、JSON Schema 三份；`schemaVersion` 多处硬编码；多个入口用 `Date.now()` 生成 ID。
- 建议：canonical schema 生成类型/版本常量；统一 `createId`；X6 label options 移出 IR。

#### RV-17 浏览器/Node 包边界缺少 CI 强制

- 建议：拆 terminal-core/terminal-dsh 或至少分离 tsconfig；CI 增加依赖图、跨包相对导入、browser closure `node:` 检查。

#### RV-18 文档与路线图存在失真

- 证据：[`docs/PLAN.md`](PLAN.md) 标记 Phase 2 拆分完成，但 App 已重新增长到 2,854 行；`docs/SESSION_HANDOFF.md` 仍含“下一步做 3.4/3.5”的过期描述。
- 建议：每次 Sprint 收口同步 PLAN/HANDOFF，增加“已知风险”和“性能真实状态”，避免完成度高于实际工程成熟度。

## 6. 已做好的部分

- 7 个 workspace 包依赖 DAG 健康，无循环、无未声明 import、无跨包 deep import。
- IR 作为事实源基本落实，导入器、editor、AI 工具没有直接操作像素/SVG。
- terminal-plugin 与 dsh-plugin 的双入口当前没有把 Node 模块泄漏进浏览器入口。
- Patch/Diff、项目包、SHA-256、迁移、Schema、ERC、Netlist 已具备，缺的是统一执行边界而非从零建设。
- strict TS、ESLint、覆盖率门禁、原子写工具、ELK Worker、动态 import 等工程基础不错。

## 7. Review 目标

1. **数据完整性**：任何非法 IR 不得进入 state、preview、项目包或磁盘；任何保存失败不得破坏上一版本。
2. **无静默数据丢失**：跨项目覆盖、未保存替换、外部桥接删除、导入丢线/误接、草稿失败都必须有明确阻止或提示。
3. **状态确定性**：undo/redo、history restore、preview、active sheet、selection、layout 在并发下结果可预测且可复现。
4. **领域一致性**：同一文档在 AI、editor、terminal 工具中的端子/网络/导出语义一致。
5. **集成可验证**：DSH host 与 Web client 都通过真实装载与端到端测试，而非只验证函数可调用。
6. **可维护性**：App/大 hook 按状态所有权拆分，关键模块有行数/复杂度/依赖边界门禁。
7. **性能达标**：大图首屏与普通编辑可交互，preview 不再触发整图销毁重建。
8. **回归默认执行**：editor 核心状态机测试进入根 `test`/CI，高风险 E2E 成为发布门禁。

详细任务、依赖与验收标准见 [REVIEW_BACKLOG.md](REVIEW_BACKLOG.md)。

## 8. 建议优先级

1. **先做数据安全**：RV-01～RV-04、RV-08、D-01。
2. **再统一领域与集成**：RV-05～RV-07、D-02～D-06。
3. **再重构 editor 内核与渲染**：RV-09～RV-13。
4. **最后做长期治理**：RV-14～RV-18，并把门禁固化到 CI。

不建议在 P0 数据安全项未闭环前继续大规模增加交互功能；否则新功能会继续放大现有状态与持久化风险。
