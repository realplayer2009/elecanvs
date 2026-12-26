# create-elecanvs

一条命令创建并启动本地 Elecanvs 电气接线图编辑器。生成的工作区自带编辑器构建与独立服务器，**不需要 `npm install`**，数据保存在本机。

## 使用

需要 Node.js **22.13+**：

```bash
npx create-elecanvs my-diagrams
npx create-elecanvs my-diagrams --template 10kv --port 5200
npx create-elecanvs my-diagrams --no-open
```

模板：`starter`（默认）、`10kv`、`robot`。目标目录必须不存在或为空，已有文件绝不会被覆盖。

之后进入工作区：

```bash
cd my-diagrams
npm start
```

图纸位于 `projects/`，运行时位于 `.elecanvs/`（已加入 `.gitignore`）。服务器默认监听 `127.0.0.1:5190`，`Ctrl+C` 停止。

## English

Requires Node.js 22.13+. `npx create-elecanvs <dir>` creates a dependency-free workspace and starts the editor. Templates: `starter` (default), `10kv`, and `robot`. Use `--no-open` on headless machines, `--no-start` to scaffold only, and `--port` / `--host` to change the listener. Later run `npm start` inside the generated directory. Existing non-empty directories are never overwritten.
