# 公开线路图测试集（circuit corpus）

17 份面向布局与交互测试的典型电气线路图，覆盖配电、电机控制、工业控制、电子电路、照明与机器人场景。
所有图纸由 `packages/editor/scripts/build-circuit-corpus.mjs` 从零生成（器件几何/端口取自 `@elecanvs/symbols`，导线逐条手写，网络用并查集推导），仅对照公开资料中的常见拓扑重新绘制，**不是施工图，也不含厂商图纸原文**。

## 清单

| id                      | 标题                                               | 器件 | 导线 |
| ----------------------- | -------------------------------------------------- | ---: | ---: |
| ats-changeover          | 双电源自动转换（ATS 单线示意）                     |    8 |    7 |
| bridge-rectifier        | 单相桥式整流电路（四只二极管 + 负载电阻）          |    7 |    8 |
| delayed-sequence-start  | 时间继电器延时顺序起动（两台电机）                 |   22 |   31 |
| distribution-board-bus  | 低压配电母线（进线开关 + 5 线母线 + 三条出线）     |   15 |   18 |
| dol-starter             | 三相异步电机直接起动（启保停）                     |   18 |   20 |
| estop-safety-relay      | 急停按钮 + 双通道安全继电器控制回路                |    9 |   17 |
| forward-reverse-starter | 三相异步电机正反转起动（按钮 + 接触器互锁）        |   24 |   33 |
| lighting-branch         | 照明分支回路（断路器 + 单控双灯）                  |    6 |    6 |
| npn-common-emitter      | NPN 三极管共射极放大电路（分压偏置）               |   11 |   12 |
| plc-io-wiring           | PLC 控制器数字量输入/输出接线（含接近开关）        |    9 |   15 |
| relay-self-hold         | 24V DC 继电器启保停与运行指示                      |    7 |    8 |
| robot-control-cabinet   | 机器人控制柜 CAN 总线（IPC → CAN HUB → 伺服/终端） |    9 |   17 |
| temperature-control     | 温控表 + 固态继电器 + PT100 加热回路               |    8 |   12 |
| traffic-light           | 交通信号灯控制（PLC 三个输出驱动红黄绿三灯）       |    8 |   11 |
| transformer-feeder      | 变压器馈线（高压进线 → 变压器 → 低压电机）         |   12 |   13 |
| two-way-stair-light     | 楼梯双控照明（两只转换开关）                       |    5 |    5 |
| vfd-wiring              | 变频器主回路与控制端子接线（QF + 变频器 + 电机）   |   12 |   13 |

参考资料见 `sources.json`（Wikipedia、教材 PDF、厂商手册的端子命名等，仅作拓扑对照）。

## 使用方式

1. 编辑器（`pnpm run dev` 或 preview 4173）→「导入导出」→ 选择 `导入 JSON`，打开本目录任一 `.elecanvs.json`。
2. 顶栏「更多操作」→「ELK 自动正交布局」，观察布局结果与走线质量。
3. 命令行校验（Node ≥ 22.13）：

```bash
node packages/editor/scripts/build-circuit-corpus.mjs   # 重新生成全部 17 份文件（确定性输出）
pnpm --filter @elecanvs/editor exec vitest run src/circuitCorpus.test.ts  # 校验语料仍是合法 IR 文档
```

## 布局质量审计

见 [docs/LAYOUT_CORPUS.md](../../docs/LAYOUT_CORPUS.md)：ELK 布局后的重叠、导线穿器件、交叉数与紧凑度基线，以及当前发现的走线问题。
