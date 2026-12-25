# Sprint 工程质量指标记录

> 每个里程碑/Sprint 收尾时追加一行；数字必须来自当次实际命令输出，不复制历史值。
> 记录失败/环境异常，不把 swap 或 runner 问题记成业务回归。

## 当前基线（2026-12-25）

| 指标                                      | 当前值                                   | 采集方式                                              |
| ----------------------------------------- | ---------------------------------------- | ----------------------------------------------------- |
| 单元测试                                  | 814 / 814（83 文件，8 包）               | `pnpm run test`                                       |
| Playwright E2E                            | 98 / 98（38 文件）                       | `env -u CI pnpm run test:e2e`                         |
| 发布 E2E 门禁                             | 32 / 32（10 文件）                       | `pnpm run test:e2e:gate`                              |
| 核心算法 + X6 首屏                        | PASS（X6 中位 3154 / 5253 / 4797 ms）    | `pnpm run perf:gate`                                  |
| 交互墙钟（edit/undo/preview/cancel/切页） | 68 / 65 / 72 / 62 / 305 ms               | `packages/editor/e2e/interaction-performance.spec.ts` |
| 架构检查                                  | PASS（9 项自测）                         | `pnpm run arch:test && pnpm run arch:check`           |
| 格式 / 文档                               | PASS                                     | `pnpm run format:check && pnpm run docs:verify`       |
| 发布预检                                  | 11 pass / 0 fail / 1 warning（脏工作区） | `pnpm run release:check`                              |
| Lint                                      | 0 error / 0 warnings（3 处带说明的豁免） | `pnpm run lint`                                       |
| 覆盖率（8 包门禁）                        | 编辑器 70.76 / 63.97 / 73.23 / 72.84%；最低包 dsh-plugin 74.85% | `pnpm run test:coverage`（V8，门禁 PASS）              |

## 每 Sprint 记录模板

| 日期       | 轮次/里程碑 | 单测    | E2E               | 覆盖率变化 | 性能门禁             | 架构/格式/文档     | Lint error/warn | 主要风险/备注                                                                                         |
| ---------- | ----------- | ------- | ----------------- | ---------- | -------------------- | ------------------ | --------------- | ----------------------------------------------------------------------------------------------------- |
| 2026-12-25 | R-15B/R-19  | 586/586 | 58/58             | 未重采     | PASS（交互预算见上） | PASS / PASS / PASS | 0 / 41          | App/x6Adapter 集成覆盖与 DSH 真实 Web 闭环待补                                                        |
| 2026-12-25 | R-20C hooks | 586/586 | 58/58（复跑）     | 未重采     | 未重采               | PASS / PASS / PASS | 0 / 32          | 清 7 条 setState-in-effect + 2 条有说明的误报豁免；余 App 32                                          |
| 2026-12-25 | R-20D refs  | 586/586 | 58/58（单跑复验） | 未重采     | 未重采               | PASS / PASS / PASS | 0 / 17          | App 渲染期 ref 赋值改 useEffect 同步，32→17（16 preserve-manual-memoization + 1 set-state-in-effect） |
| 2026-12-25 | R-20E deps  | 586/586 | 58/58 | 未重采 | 未重采 | PASS / PASS / PASS | 0 / 0 | 补齐 8 个 useCallback 的 setter 依赖；App 高亮端子 effect 加说明豁免；lint 清零；localStorage 自定义符号镜像改同步写入（修复 IndexedDB 慢时 reload 读到空） |
| 2026-12-25 | R-20F dsh-patch | 586/586 | 58/58 | 未重采 | 未重采 | PASS / PASS / PASS | 0 / 0 | 新增 `pnpm run dsh:patch` 可移植 patch 生成器；生成结果 DSH 0.3.0-rc.5 `--dump-config` 通过；新增 `docs/DSH_INTEGRATION.md` 兼容矩阵与未验证项 |
| 2026-12-25 | R-21 真实 Web 侧栏 | 588/588 | 58/58（前次） | 未重采 | 未重采 | PASS / PASS / PASS | 0 / 0 | 补齐 `dsh.client.inject`、右栏 `guide` 入口与 hello 重试；真实 DSH 0.3.0-rc.5 Web 中打开 Elecanvs tab、iframe 加载并完成 hello/ready 握手；AI 预览/批准/写回闭环仍未验证 |
| 2026-12-25 | R-22 真实模型写闭环 | 588/588 | 58/58（前次） | 未重采 | 未重采 | PASS / PASS / PASS | 0 / 0 | 真实模型调用 `elecanvs_summary` 与 `elecanvs_apply_patch`：write=false 预览 → DSH 审批卡“允许一次” → 落盘（`dev_X1.name` 更新、revisionNumber=1）→ 再次写入“拒绝”后 hash/内容不变；测试副本与审计备份已清理 |
| 2026-12-25 | Round 3（R-16/R-17/R-04/R-10/R-19/Track3/Track4） | 646/646（71 文件） | 定向 13/13（Batch A 3 + Batch B 10） | 未重采 | 主入口 JS 3351→1893 kB（-43.5%）；gzip 989→537 kB（-45.7%） | PASS / PASS\* / PASS | 0\* / 0 | `dsh` 子代理驱动完成；`App.tsx` 3283→2261 行（预算收紧 3400→2400）；DSH 工具 22→24（KiCad 导入/网表）；\*注：工作区存在并发外部改动（`i18n.tsx`/`extensionPacks.test.ts`/`SymbolPalette.tsx`）引起格式、1 条 unused-import 与 1 条 TS 类型报错，均不在本轮改动范围内 |
| 2026-12-25 | Round 3 Step 2（Track 3 X6 渲染与 LOD） | 32/32 定向（`graphCellDiff` 8 + `x6Adapter` 24） | — | 未重采 | 真实 Chrome 159 实测：500/1000/2000 档 3470/10631/37417 → **2525/6024/20612 ms**（**-27.2% / -43.3% / -44.9%**，含新增锁定角标节点） | 定向 PASS（仅 4 隔离文件） | 0 / 0（自有 4 文件） | 仅修改 `graphCellDiff.{ts,test.ts}` 与 `x6Adapter.{ts,test.ts}`，零触碰并发元件修复会话；CDP 热点显示剩余瓶颈主要在 X6 内部 `lodash` `baseMerge`/`baseClone`/`isPlainObject`（>40%）与 SVG `getBBox`（7.8%） |
| 2026-12-25 | Round 3 Step 3（eval 14 条 + `benchmark-x6` 刷新） | `orchestrator.test.ts` 45/45 | 端口标签 6/6（前次） | 未重采 | `perf:gate` **PASS**：500/1000/2000 中位 **2974.7 / 5972.9 / 19904.75 ms**；JS 堆 118.3→**66.58 MB** (1k) / 130.68→**80.64 MB** (2k) | `arch:test` 9/9、`arch:check` PASS、`docs:verify` PASS | 0 / 0（本轮改动） | `eval/instructions.json` 10→14 条，顺带修复 `orchestrator.ts` `cad` 子串误命中 `KiCad`；修正 `benchmark-x6.mjs` 节点数断言 `×3 → ×4` 并刷新 `docs/benchmark-x6.json` |
| 2026-12-25 | Round 3 收口合并 | **715/715**（75 文件，8 包） | **75/75**（`--workers=2`，1.2 m） | 未重采 | `perf:gate` **PASS** | 全绿（PASS / PASS / PASS） | 0 / 0 | 修复 4 eslint error / 3 warning 与 15 文件格式；补回 `fed4ebd` 的 `electric_lock` 执行器 SVG 与单测；更新 2 处 `unitPitch: 70` 与 `draftStore` 时序测试；清理 4 个旧本地分支引用 |
| 2026-12-25 | Round 3 Step 4（`viewportLod` + `overview` LOD + 跨平台 `standalone-server`） | **735/735**（78 文件，8 包）+ 14 node:test | **76/76**（`--workers=2`，1.2 m） | 未重采 | Chrome 159 `perf:gate` **PASS**：1k/2k 中位 **4271 / 14586 ms**（较原始基线 **-59.8% / -61.0%**）；DOM 节点 **-35.8%**；JS 堆 500/1k/2k **30.36 / 56.60 / 77.00 MB**（**-51.4% / -52.2% / -41.1%**） | `arch:check` PASS | 0 / 0 | `x6Adapter.ts` 降至 **1075 行**；`standalone-server.mjs` 支持 macOS/Windows/Linux 打开浏览器与 `--help` |
| 2026-12-25 | 端子字号/文字注释/电源标识与外部端口标签收口 | **752/752**（79 文件，8 包）+ 14 node:test | **81/81**（`--workers=2`，1.3 m） | 未重采 | 交互墙钟 68 / 65 / 72 / 62 / 305 ms | 全绿（PASS / PASS / PASS） | 0 / 0 | 端子排字号可配置并随节距自动缩放（`stripSpec.ts` / `fontSize` 8–48px）；顶栏常驻「文字」注释按钮（字号预设 + 白底卡片）；合并 8 个单端电源标识（**102 内置符号**）；修复外部端口标签 `outside` 布局、`labelBg` 对齐、`power_bus` 标签及测试 `<image>` 点击目标 |
| 2026-12-25 | v0.4.2 发布 | **793/793**（8 包）+ 14 node:test | **98/98**（38 文件） | 未重采 | `perf:gate` PASS | 全绿（PASS / PASS / PASS） | 0 / 0 | 0.4.2 版本：导线方向箭头与颜色、线号标签默认隐藏、动态视口 LOD、发布 E2E 门禁 `test:e2e:gate`（28 项）；tag v0.4.2 |
| 2026-12-25 | 第二阶段 P2-1–P2-3（大图首屏 LOD + 滞后带 + 门禁阈值） | **800/800**（83 文件，8 包） | **98/98**（38 文件，未改动） | 未重采 | `perf:gate` PASS：X6 中位 **3154 / 5253 / 4797 ms**（预算 6000 / 11000 / 10000） | 全绿（PASS / PASS / PASS） | 0 / 0 | 首屏 LOD 预判 `estimateFitScale`；overview 端口标签 no-op 布局（跳过 X6 每端口 `defaultsDeep`，profile 约 7 s）；>400 设备需 scale ≥100% 才回 full；滞后带 45%→overview / 50%→full；X6 2000 档 12464 → 4797 ms |
| 2026-12-25 | 第二阶段 P2-5（DSH 集成可靠性：可移植 patch + orchestrator 边界 + eval） | **814/814**（83 文件，8 包） | **98/98**（38 文件，未改动） | 未重采 | 未重采（沿用 X6 中位 3154 / 5253 / 4797 ms） | 全绿（PASS / PASS / PASS） | 0 / 0 | `cordis.patch.yml` 相对入口 + `!!js` rootDir（两版 DSH `--dump-config` 通过）；`planWorkflow` 未知 mutation → `unsupported`、复合意图 → `clarify`；`orchestrator.test.ts` 45→59，`eval/instructions.json` 14→18 条 |
| 2026-12-25 | 第二阶段 P2-6（画布 DOM 集成 Harness） | **814/814**（83 文件，8 包） | **98/98**（38 文件，未改动） | 未重采 | 未重采 | 全绿（PASS / PASS / PASS） | 0 / 0 | 新增 `harness.html` + `src/testHarness.tsx` 真实 X6 画布入口与 `e2e/graph-harness.spec.ts` 4 项（DOM 契约 / 原地重渲染 / 删除清理 / LOD 切换 / 卸载重挂）；发布门禁 28 项 → **32 项 / 10 文件（19.0 s）** |

## 复采命令

```bash
pnpm run test
env -u CI pnpm run test:e2e
pnpm run perf:gate
pnpm run arch:test && pnpm run arch:check
pnpm run format:check && pnpm run docs:verify
pnpm run release:check
pnpm run lint
```

## 说明

- 交互墙钟是 Playwright 驱动端到端往返（含 CDP/帧），预算宽松（1.5s–2.5s），只用于数量级回归检测。
- `release:check` 的 warning 在脏工作区属预期；干净提交应复核为 0 warning。
- 若本机 swap 压力导致 Vitest worker / Playwright `page.goto` 超时，记录为环境问题并复跑，不直接改预算。
