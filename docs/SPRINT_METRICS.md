# Sprint 工程质量指标记录

> 每个里程碑/Sprint 收尾时追加一行；数字必须来自当次实际命令输出，不复制历史值。
> 记录失败/环境异常，不把 swap 或 runner 问题记成业务回归。

## 当前基线（2026-12-25）

| 指标                                      | 当前值                                   | 采集方式                                              |
| ----------------------------------------- | ---------------------------------------- | ----------------------------------------------------- |
| 单元测试                                  | 588 / 588（8 包）                        | `pnpm run test`                                       |
| Playwright E2E                            | 58 / 58                                  | `env -u CI pnpm run test:e2e`                         |
| 核心算法 + X6 首屏                        | PASS                                     | `pnpm run perf:gate`                                  |
| 交互墙钟（edit/undo/preview/cancel/切页） | 71 / 58 / 66 / 63 / 230 ms               | `packages/editor/e2e/interaction-performance.spec.ts` |
| 架构检查                                  | PASS（9 项自测）                         | `pnpm run arch:test && pnpm run arch:check`           |
| 格式 / 文档                               | PASS                                     | `pnpm run format:check && pnpm run docs:verify`       |
| 发布预检                                  | 11 pass / 0 fail / 1 warning（脏工作区） | `pnpm run release:check`                              |
| Lint                                      | 0 error / 0 warnings（3 处带说明的豁免） | `pnpm run lint`                                       |
| 编辑器覆盖率                              | 见 `pnpm run test:coverage`              | V8                                                    |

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
