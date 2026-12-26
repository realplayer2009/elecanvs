# RFC 0001：本地 MCP 服务器与 JSON CLI

- 状态：`accepted`
- 作者：elecanvs 维护者
- 创建：2026-12-26（回填示例）
- 最近更新：2026-12-26
- 关联文档：[MCP.md](../MCP.md)
- 替代：无

> **示例说明**：本文是 RFC 流程的第二个已完成示例，回填仓库中已经实现的本地 MCP 服务器设计；不代表实现与 RFC 曾同时提交。

## 摘要

将 `@elecanvs/ir` 与端子排的读图、ERC、追踪、原子 Patch、导出及端子变更能力暴露为本地 MCP 服务器，使不运行 DeepSeek Harness 的 Agent 也能使用同一份电气 IR。服务器同时提供 stdio、Streamable HTTP 与 JSON CLI 三个入口，共用 operations 与安全规则。

## 动机

编辑器与 dsh 插件已经使用同一份 `ElecanvsDocument`，但其他 MCP 客户端无法直接调用这些能力。若每个客户端各自解析文件或实现 Patch，会复制校验、ERC 门禁、路径沙箱与错误语义，导致同一操作在不同客户端得到不同结果。

## 目标

- 任意支持 MCP 的客户端可以读图、诊断、追踪、预览 Patch、显式写入并导出。
- 默认本地运行；HTTP 只绑回环地址，root 沙箱防止越界读写。
- 只读与写入行为可测试，错误返回结构化 JSON，不把协议日志写入 stdout。
- CLI 与 MCP 共用实现，脚本和 CI 无需模型即可完成确定性校验。

## 非目标

- 不提供多租户用户系统、云端托管或远程协作。
- 不在当前版本实现 MCP 写入审批、审计日志、resources / prompts 或速率限制。
- 不提供多租户身份系统或把共享 Bearer token 当作细粒度授权。

## 设计

### 入口与传输

- `stdio`：默认模式，由 MCP 客户端拉起子进程；stdout 只承载协议消息。
- `Streamable HTTP`：默认 `127.0.0.1:7331`，`POST /mcp`，`GET /healthz`；可选 Bearer token，请求体上限 5 MiB。
- `cli`：命令与参数通过 `node:util.parseArgs` 解析，stdout 输出 JSON；成功退出码 0，操作失败 1，用法错误 2。

### 工具面

当前提供 22 个工具：8 个只读工具、4 个通用变更 / 交付工具、10 个端子工具（含查询、创建、配置、追加、桥接、短接、自动重编号与导出）。工具返回 `content[0].text` 中的 JSON，并提供 `structuredContent`；失败使用 `isError:true` 与结构化错误。

### 安全写路径

1. 所有文件路径相对 `--root` 解析，拒绝 `..` 与符号链接逃逸。
2. `--read-only` 拒绝所有写操作。
3. `elecanvs_apply_patch`、`terminal_shorting` 及端子变更工具默认 `write:false`，只返回预览。
4. 写入前校验 schema / integrity，运行 ERC；存在 error 时默认拒写。
5. `expectedHash` / `expectedRevision` 防止覆盖并发修改；同目录临时文件加 rename 原子落盘。

### 兼容性

工具名与既有必需参数在已发布 minor 内保持稳定；新增可选参数属于兼容扩展。删除工具、重命名参数、改变默认写行为或错误码含义属于破坏性变更，必须按 [COMPATIBILITY.md](../COMPATIBILITY.md) 执行弃用与版本升级。

## 替代方案

### 仅提供 dsh 插件

复用现有工具最少，但把用户锁定在单一宿主，无法服务其他 MCP 客户端，也会重复推动 dsh 内部契约。

### 直接暴露 IR 文件读写

实现简单，但绕过 schema、ERC、Patch 原子性、沙箱与并发控制，不适合作为模型可调用的写接口。

### 每个入口独立实现

可针对传输优化，但很快就会在 CLI、HTTP 与 stdio 之间产生行为漂移；因此选择共用 operations。

## 影响

- 新增 `packages/mcp-server`，复用 `@elecanvs/ir`、`symbols`、`importers` 与 `terminal-plugin`。
- 需要维护工具清单、参数 schema、错误码、CLI 帮助、客户端配置示例与传输测试。
- HTTP token 是共享密钥，不是多租户边界；部署文档必须警告不要直接暴露公网。

## 验收标准

- [x] 22 个工具的 `tools/list`、参数 schema、JSON 返回与错误码有测试。
- [x] stdio 与 HTTP 传输校验通过，健康检查与 Bearer 鉴权行为符合文档。
- [x] 只读模式零写入；默认 Patch 预览不改磁盘；ERC error 默认拒写。
- [x] root 越界、符号链接逃逸、hash / revision 冲突和原子写失败有负例测试。
- [x] CLI 退出码 0 / 1 / 2 与三种入口的一致性有测试。
- [x] [MCP.md](../MCP.md) 记录安装、配置、安全边界与已知限制。

## 决策记录

- 2026-12-26：接受。设计已实现于 `@elecanvs/mcp-server`，本文作为治理流程示例回填。
