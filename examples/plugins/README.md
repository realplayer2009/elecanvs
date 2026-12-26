# 外部插件示例：community-demo-plugin

这个示例模拟**仓库外的第三方包**：只依赖公开的 `@elecanvs/plugin-sdk`，不导入 `packages/editor` 内部文件。它注册 symbolPack、templatePack 和 exporter 三类扩展，并附带一个可离线校验安装的市场 fixture。

## 运行

在仓库根目录执行：

```bash
pnpm install
pnpm --filter @elecanvs/plugin-sdk build
pnpm --filter @elecanvs/symbols build
pnpm --dir examples/plugins setup
pnpm --dir examples/plugins test
pnpm --dir examples/plugins demo
```

预期测试 3 条通过；demo 输出插件 id、三种注册钩子、1 个符号、1 个模板及 SHA-256。

## 结构

- `manifest.json`：外部插件清单，入口留在插件目录内。
- `src/plugin.ts`：`definePlugin` 声明扩展；数据与执行函数分离。
- `src/demo.ts`：模拟宿主完成「清单校验 → 市场索引/包校验 → 安装 → 加载/激活」。
- `marketplace/index.json` / `marketplace/community-pack.json`：索引与内联内容，内容 hash 固定。
- `plugin.test.ts`：独立包测试，不依赖 monorepo 私有源码入口。

宿主必须自己实现模块解析、持久化和数据校验。示例 loader 仅注入已导入的插件工厂，不代表 SDK 会自动执行任意入口文件。

`setup.mjs` 与 Vitest alias 仅用于 monorepo 内直接运行；发布到 npm 后第三方只需正常安装 `@elecanvs/plugin-sdk` 与 `@elecanvs/symbols`。
