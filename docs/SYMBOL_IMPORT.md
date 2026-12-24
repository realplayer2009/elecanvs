# 外部符号批量导入

elecanvs 内置 68 个 IEC 60617 / GB/T 4728 与机器人线束符号，但真实项目常常还要用到企业自有符号或其他开源符号库。本功能把 **QElectroTech `.elmt` 元件、独立 SVG 文件、symblr v1 JSON 符号包** 转换成 elecanvs 的自定义符号格式，并打包成一个 `elecanvs-symbol-pack` JSON，可直接在编辑器「符号库 → 导入自定义符号」中加载。

- 纯离线：CLI 只读本地文件，不访问网络。
- 纯开源：仅使用 Node 标准库与 `@elecanvs/symbols` 自身的校验逻辑。
- 可溯源：输出包里的每个符号都带有来源文件、原始 id/名称、SHA-256、许可证与来源 URL。

## 快速开始

```bash
pnpm install
pnpm --filter @elecanvs/symbols build

# 仓库自带示例（QET 0.100、QET 0.80 旧版、SVG、symblr v1 共 6 个符号）
pnpm run symbols:import -- examples/symbols --out examples/symbol-packs/demo-symbol-pack.json \
  --category "示例导入" --license "MIT (examples) / CC0-1.0 (symblr demo)"

# 一个目录 / 多个目录 / 单个文件都可以
node scripts/import-symbols.mjs ~/qelectrotech-elements/10_electric/91_en_60617 \
  --out qet-iec60617.elecanvs-symbols.json --license CC-BY-3.0 --category "QET IEC 60617"

# 追加到已有包（同 id 符号自动跳过）
node scripts/import-symbols.mjs ./my-svg-dir --out qet-iec60617.elecanvs-symbols.json --merge qet-iec60617.elecanvs-symbols.json
```

然后在编辑器左侧符号库底部点击 **导入自定义符号**（英文界面为 Import custom symbols），选择输出的 JSON。导入的符号出现在「自定义符号 / Custom symbols」分类下，可搜索、拖到画布、连线并随 `.elecanvs` 项目包一起保存。

### CLI 选项

| 选项 | 说明 |
| --- | --- |
| `<文件或目录...>` | 支持 `.elmt`、`.svg`、symblr v1 `.json`；目录递归扫描，自动跳过隐藏目录、`node_modules` 和与符号无关的 JSON |
| `-o, --out <file>` | 输出 `elecanvs-symbol-pack` JSON（必需，除非 `--list`） |
| `--license <spdx>` | 写入来源许可证（如 `CC-BY-3.0`、`CC0-1.0`、`MIT`） |
| `--source-url <url>` | 写入来源地址 |
| `--category <name>` | 符号库分类名，默认「导入符号」 |
| `--prefix <prefix>` | 自定义符号 id 前缀，默认按格式取 `qet` / `svg` / `symblr` |
| `--max-size <n>` | 导入后最长边（默认 160，最小 16；只缩小不放大） |
| `--discipline <a,b>` | 仅 symblr：只导入指定 discipline（如 `electrical`） |
| `--lang <zh\|en>` | QET 元件的首选显示名称语言（默认 `zh`，缺失回退 `en`） |
| `--limit <n>` | 最多读取 n 个文件（调试） |
| `--merge <pack.json>` | 合并进已有包；已存在的同 id 符号跳过 |
| `--strict` | 有任何文件被拒绝时退出码为 1（适合 CI 校验第三方库） |
| `--json` | 打印机器可读摘要（含前 50 条拒绝原因） |
| `--list` | 只列出将读取的文件，不写输出 |

退出码：`0` 成功；`1` 没有任何符号导入或 `--strict` 下存在拒绝；`2` 用法错误。

## 输出格式：`elecanvs-symbol-pack`

```jsonc
{
  "format": "elecanvs-symbol-pack",
  "formatVersion": 1,
  "generator": "elecanvs-symbol-import/0.3.0",
  "generatedAt": "2026-12-24T15:00:00.000Z",
  "license": "CC-BY-3.0",
  "sourceUrl": "https://github.com/qelectrotech/qelectrotech-elements",
  "symbols": [
    /* 与 packages/symbols/src/customSymbols.ts 的 CustomSymbol 完全相同的结构：
       id, name, nameEn, category, domain, standard, width, height, accent,
       svgBody, ports[{ id, label, side, offset, electricalType }],
       descriptionZh?, descriptionEn?, keywords?, aliases?, defaultTagPrefix? … */
  ],
  "provenance": [
    {
      "symbolId": "qet_coil_b59ed3eb",
      "format": "qet-elmt",
      "file": "examples/symbols/qet/coil.elmt",
      "originalId": "coil",
      "originalName": "Relay coil",
      "sha256": "83da8476…",
      "license": "CC-BY-3.0",
      "sourceUrl": "https://…"
    }
  ],
  "rejected": [{ "file": "…", "originalId": "…", "code": "QET_NO_GRAPHICS", "message": "…" }],
  "warnings": ["…"]
}
```

- `symbols` 与 `provenance` 按索引一一对应；`rejected` 不会让整个批次失败，其余符号照常输出。
- 每个符号在写入前都经过 `normalizeCustomSymbol` 校验（id 规则 `^[a-z][a-z0-9_]{1,63}$`、svgBody 大小与安全白名单、端口数量/偏移等）。
- 编辑器导入时只读取 `symbols` 数组（也兼容单个符号对象或裸数组），因此这个文件可以直接喂给「导入自定义符号」。

## 各格式的转换规则

### 1. QElectroTech `.elmt`（0.80 旧版与 0.100 新版）

| QET | elecanvs |
| --- | --- |
| `<names><name lang="zh">` / `en` | `name`（按 `--lang` 选择，默认中文）与 `nameEn` |
| `width` `height` `hotspot_x/y` | 符号宽高（超 `--max-size` 等比缩小），图元整体 `translate(hotspot_x hotspot_y)` |
| `line` `rect` `ellipse` `polygon` `polyline` `path` | 同名 SVG 图元；`closed="false"` 的 `polygon` 转成 `polyline` |
| `arc`（`start` / `angle`，Qt 角度：0° 指向 3 点方向、逆时针为正） | SVG `<path>` 圆弧；`\|angle\| ≥ 359.5` 转成 `<ellipse>` |
| `text` | `<text>`（字号取 `font` 属性第二段，`color` 取 `color` 属性） |
| `dynamic_text` | **忽略**（运行期变量没有静态值，避免把 `%1` 之类占位符画出来） |
| `style="line-style:…;line-weight:…;filling:…;color:…"` | `stroke`、`stroke-width`、`stroke-dasharray`、`fill`；颜色表：black→`#0f172a`、red→`#dc2626`、green→`#16a34a`、orange→`#d97706`、gray/lightgray/brun 等 |
| `<terminal name x y orientation>` | 端口 id `T` + 规范化名称（如 `a1` → `Ta1`）；`orientation` 支持 `n/s/e/w` 与旧版数字 `0/1/2/3`（0=上、1=右、2=下、3=左）；`offset` 由坐标按所在边归一化到 0–1 |
| 没有 `<terminal>` | 回退为左右两个默认端口 `P1`/`P2`，并写一条 warning |
| 无 `<terminal>` 之外的图形（只有 dynamic_text/terminal） | 拒绝：`QET_NO_GRAPHICS` |

**符号 id**：`qet_<文件名 slug>`；当输入路径包含目录（常见于整库导入）时追加 8 位 djb2 路径哈希，例如 `qet_coil_99c9f4ec`，因为上游集合中约 11% 的 `.elmt` 文件基本名重复（不同子目录同名）。

**领域 / 标准推断**：路径包含 `10_electric` → `domain: "power-secondary"`，否则 `hybrid`；路径包含 `en_60617` → `standard: "IEC 60617"`，否则 `CUSTOM`。

**拒绝码**：`QET_INVALID_XML`（根不是 `<definition>`）、`QET_MISSING_DIMENSIONS`（width/height 缺失或非正数）、`QET_NO_GRAPHICS`（没有任何可绘制的图元）。

### 2. 独立 SVG 文件

- 根元素必须有 `viewBox`（或数值 `width`/`height`）；`<title>` 作为符号名称；`<desc>`/`<metadata>`/`<style>`/`<script>`/注释被剥离，`on*` 事件属性与外部引用被移除，`javascript:` URL 被替换。
- 根元素的呈现属性（`fill`、`stroke`、`stroke-width`、`stroke-linecap`、`stroke-linejoin`、`stroke-dasharray`、`opacity`、`fill-rule`、`clip-rule`）会被继承到包裹 `<g>` 上；子元素自身的属性优先。
- `viewBox` 原点不为 0 时自动 `translate(-minX -minY)`；超 `--max-size` 等比缩小。
- **SVG 没有端口信息**：默认在左/右中点各放一个端口 `P1`/`P2` 并写 warning；需要精确端口时在代码中调用 `importSvgSymbol(content, { svgPorts: [{ id, label?, side, offset }] })`（`offset` 0–1），CLI 暂未暴露该选项。
- 符号 id：`svg_<文件名 slug>`。
- 拒绝码：`SVG_INVALID`（没有 `<svg>` 根或根未闭合）、`SVG_MISSING_VIEWBOX`、`SVG_EMPTY`（剥离后没有可绘制内容）。

### 3. symblr v1 JSON 符号包

[symblr](https://github.com/ml-rust/symblr) 的 v1 格式是一个纯数据 JSON：`manifest` + `symbols[]`，每个符号用 `geometry.markup`（SVG 片段字符串）与 `ports[{ id, x, y, nx, ny }]` 描述。

- 校验 `manifest` 对象 + `symbols` 数组；`manifest.schema_version.major` 只接受 `1`（其他 → `SYMBLR_UNSUPPORTED_VERSION`）。
- 支持 `--discipline electrical,hydraulic` 过滤；`discipline: "electrical"` → `domain: "power-secondary"`，其他 → `hybrid`。
- `geometry.view_box` 原点平移；缩放 `scale = min(maxSize / 最长边, 4)`；`geometry.default_stroke_width`（0.25–16，默认 1.5）与 `stroke="#0f172a"`、`fill="none"`、圆角线帽统一包在 `<g>` 上。
- 端口：按法线 `(nx, ny)` 判断边（左/右/上/下），法线为零时取最近边；`offset` 取所在边的切向坐标（左右取 `y`，上下取 `x`）；端口 id 为 `T` + 规范化原 id，重复自动加后缀；无端口时回退 `P1`/`P2` 并 warning。
- 元数据：`standards` 写入 `standardReference`，含 `IEC 60617` 时 `standard: "IEC 60617"`；`category` 变为「分类名 · 原 category」；`tags` 写入 `keywords`；`description` → `descriptionEn`。
- 符号 id：`symblr_<原 id 的 slug>`（点号展平，如 `demo.electrical.fuse` → `symblr_demo_electrical_fuse`）。
- 溯源：`packId`、`packVersion`、`publisher`、`license`（取 `manifest.data_license`，否则 `--license`）、`standards`，`sha256` 为整个 pack 内容哈希。
- 拒绝码：`SYMBLR_INVALID_JSON`、`SYMBLR_INVALID_PACK`、`SYMBLR_UNSUPPORTED_VERSION`、`SYMBLR_INVALID_SYMBOL`（单条符号无效，不影响其他符号）。

### 4. 批量去重与不支持的格式

- 多个文件产生相同符号 id 时，后出现的以 `DUPLICATE_ID` 拒绝（`message` 里带首次出现的文件）。
- 未知扩展名 → `UNSUPPORTED_FORMAT`；单文件超过 4 MB 跳过并记 warning。
- **KiCad 符号库（`.kicad_sym`）不在本功能范围内**，已明确推迟。

## 示例

仓库内 `examples/symbols/` 是一组最小可读的示例源文件，覆盖了三种格式的主要分支：

| 文件 | 覆盖点 |
| --- | --- |
| `examples/symbols/qet/ground.elmt` | 新版 0.100、单个 `n` 方向端子、中文/英文/法文名称、纯路径图元 |
| `examples/symbols/qet/coil.elmt` | `rect` + 斜线 + 虚线、`dynamic_text` 被忽略、两个 `n`/`s` 端子 |
| `examples/symbols/qet/lamp-0.80.elmt` | 旧版 0.80、数字方向端子 `0`/`2`、`arc`、`closed="false"` 的 `polygon`、静态 `text` |
| `examples/symbols/svg/changeover-switch.svg` | `viewBox`、`<title>`、待剥离的 `<style>`、根呈现属性继承、默认端口回退 |
| `examples/symbols/symblr/demo-pack.json` | symblr v1 两符号包（electrical / hydraulic 两个 discipline，测试 `--discipline` 过滤） |

运行 CLI 生成的成品是 `examples/symbol-packs/demo-symbol-pack.json`（6 个符号，9.4 KB，0 拒绝，1 条警告：SVG 使用默认端口）。在编辑器中导入它即可看到「继电器线圈」「保护接地」「指示灯」「Changeover switch (SPDT)」「Fuse」「Hydraulic pump」六个符号。

## 许可证与溯源

- **QElectroTech 元件库**采用 CC-BY-3.0（其条款禁止把该库内容用作机器学习训练样本）。通过本工具导入时请在 `--license CC-BY-3.0 --source-url <仓库地址>` 中如实标注；生成的 `provenance[]` 会保留每个符号的来源文件与原始名称，便于在衍生作品里署名。是否分发、如何分发由使用者自行负责。
- **symblr pack** 自带 `manifest.data_license`（例如 CC0-1.0），会逐符号写入 `provenance[].license`。
- 独立 SVG 的许可证由你自行填写 `--license`。
- 本工具不做任何联网抓取或自动下载；输入文件从何而来由使用者负责。

## 已知边界

- QET 的 `dynamic_text`、外部图片、动态仿真行为不导入；只转换静态几何与静态文本。
- SVG 只做静态转换：动画、脚本、外链字体/图片、滤镜不会被保留（脚本与外链按安全规则移除）。
- 端口的 `electricalType` 统一为 `generic`（QET/symblr 均无电气类型语义）；需要更精确的引脚类型请在导入后编辑符号 JSON。
- SVG 没有端口元数据，默认端口只是可连线的起点；精确端口请用 `importSvgSymbol` 的 `svgPorts` 选项或在编辑器里用通用可配置元件补齐。
- 导入后的符号仍受编辑器自定义符号上限（单符号 `svgBody` ≤ 24000 字符）约束；过大的 QET 元件会被 `normalizeCustomSymbol` 拒绝并在 `rejected[]` 中说明。
- 导入的符号保存在浏览器 localStorage 的「自定义符号」里，并随 `.elecanvs` 项目包一起保存；清除浏览器站点数据前请先保存项目。

## 相关文档

- [用户手册 · 符号库](./USER_GUIDE.md#5-符号库)
- [`.elecanvs` 项目包格式](./PROJECT_FORMAT.md)
- [发布流程](./RELEASE.md)
- [性能基准](./PERFORMANCE.md)
- [API：`packages/symbols/src/bulkImport.ts`](../packages/symbols/src/bulkImport.ts)

English version: [SYMBOL_IMPORT.en.md](./SYMBOL_IMPORT.en.md)
