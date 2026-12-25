# 外部符号批量导入

elecanvs 内置 105 个 IEC 60617 / GB/T 4728 与机器人线束符号（含 9 个可自定义文字的单端点电源符号，其中有默认不带文字的通用「电源」符号，以及 1 个无图形、仅单端口的「单端点」元件），并附带 2 个一键安装扩展符号包（通用电气补充 28 个、工业控制与仪表 22 个，共 50 个，可在左侧符号库顶部直接安装），但真实项目常常还要用到企业自有符号或其他开源符号库。本功能把 **QElectroTech `.elmt` 元件、独立 SVG 文件、symblr v1 JSON 符号包、KiCad `.kicad_sym` / `.kicad_symdir` 符号库** 转换成 elecanvs 的自定义符号格式，并打包成一个 `elecanvs-symbol-pack` JSON；除了在「符号库 → 导入自定义符号」中加载打包后的 JSON，编辑器现在也**直接接受 `.kicad_sym`、`.elmt`、`.svg` 单文件**（在浏览器内即时转换，无需先跑 CLI）。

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

# KiCad 符号库（仓库自带的 MIT 示例：2 个 .kicad_sym，共 7 个符号）
pnpm run symbols:import -- examples/symbols/kicad --out examples/symbol-packs/kicad-demo-pack.json \
  --license "MIT (examples)" --category "KiCad 示例" --prefix kicad

# 整个 KiCad 官方 Device 库（531 个顶层符号 → 721 个单元符号，含 3 单元运放、74LS00 等）
node scripts/import-symbols.mjs ~/kicad-symbols/Device.kicad_sym \
  --out kicad-device.elecanvs-symbols.json --license CC-BY-SA-4.0 \
  --source-url https://gitlab.com/kicad/libraries/kicad-symbols --category "KiCad Device"

# 追加到已有包（同 id 符号自动跳过）
node scripts/import-symbols.mjs ./my-svg-dir --out qet-iec60617.elecanvs-symbols.json --merge qet-iec60617.elecanvs-symbols.json
```

然后在编辑器左侧符号库底部点击 **导入符号文件**（英文界面为 Import symbol file），选择输出的 JSON，或直接选择 KiCad `.kicad_sym`、QElectroTech `.elmt`、独立 `.svg` 文件。导入的符号统一收在「自定义与扩展 / Custom & extensions」分组下（按规范分类分小节），可搜索、拖到画布、连线；自定义符号保存在浏览器 IndexedDB 并随 `.elecanvs` 项目包一起保存。仍被画布设备使用的自定义符号不能移除。

### CLI 选项

| 选项                         | 说明                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<文件或目录...>`            | 支持 `.elmt`、`.svg`、symblr v1 `.json`、`.kicad_sym` 及 `.kicad_symdir` 目录；目录递归扫描，自动跳过隐藏目录、`node_modules` 和与符号无关的 JSON |
| `-o, --out <file>`           | 输出 `elecanvs-symbol-pack` JSON（必需，除非 `--list`）                                                                                           |
| `--license <spdx>`           | 写入来源许可证（如 `CC-BY-3.0`、`CC0-1.0`、`MIT`）                                                                                                |
| `--source-url <url>`         | 写入来源地址                                                                                                                                      |
| `--category <name>`          | 符号库分类名，默认「导入符号」                                                                                                                    |
| `--prefix <prefix>`          | 自定义符号 id 前缀，默认按格式取 `qet` / `svg` / `symblr` / `kicad`                                                                               |
| `--max-size <n>`             | 导入后最长边（默认 160，最小 16；只缩小不放大）                                                                                                   |
| `--discipline <a,b>`         | 仅 symblr：只导入指定 discipline（如 `electrical`）                                                                                               |
| `--kicad-units <all\|first>` | 仅 KiCad：多单元符号（运放 A/B、74LS00 的 A–E 等）默认 `all`，每个单元生成一个独立符号；`first` 只保留第一个单元                                  |
| `--lang <zh\|en>`            | QET 元件的首选显示名称语言（默认 `zh`，缺失回退 `en`）                                                                                            |
| `--limit <n>`                | 最多读取 n 个文件（调试）                                                                                                                         |
| `--merge <pack.json>`        | 合并进已有包；已存在的同 id 符号跳过                                                                                                              |
| `--strict`                   | 有任何文件被拒绝时退出码为 1（适合 CI 校验第三方库）                                                                                              |
| `--json`                     | 打印机器可读摘要（含前 50 条拒绝原因）                                                                                                            |
| `--list`                     | 只列出将读取的文件，不写输出                                                                                                                      |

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
      "sourceUrl": "https://…",
    },
  ],
  "rejected": [{ "file": "…", "originalId": "…", "code": "QET_NO_GRAPHICS", "message": "…" }],
  "warnings": ["…"],
}
```

- `symbols` 与 `provenance` 按索引一一对应；`rejected` 不会让整个批次失败，其余符号照常输出。
- 每个符号在写入前都经过 `normalizeCustomSymbol` 校验（id 规则 `^[a-z][a-z0-9_]{1,63}$`、svgBody 大小与安全白名单、端口数量/偏移等）。
- 编辑器导入时只读取 `symbols` 数组（也兼容单个符号对象或裸数组），因此这个文件可以直接喂给「导入自定义符号」。

## 各格式的转换规则

### 1. QElectroTech `.elmt`（0.80 旧版与 0.100 新版）

| QET                                                               | elecanvs                                                                                                                                                      |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<names><name lang="zh">` / `en`                                  | `name`（按 `--lang` 选择，默认中文）与 `nameEn`                                                                                                               |
| `width` `height` `hotspot_x/y`                                    | 符号宽高（超 `--max-size` 等比缩小），图元整体 `translate(hotspot_x hotspot_y)`                                                                               |
| `line` `rect` `ellipse` `polygon` `polyline` `path`               | 同名 SVG 图元；`closed="false"` 的 `polygon` 转成 `polyline`                                                                                                  |
| `arc`（`start` / `angle`，Qt 角度：0° 指向 3 点方向、逆时针为正） | SVG `<path>` 圆弧；`\|angle\| ≥ 359.5` 转成 `<ellipse>`                                                                                                       |
| `text`                                                            | `<text>`（字号取 `font` 属性第二段，`color` 取 `color` 属性）                                                                                                 |
| `dynamic_text`                                                    | **忽略**（运行期变量没有静态值，避免把 `%1` 之类占位符画出来）                                                                                                |
| `style="line-style:…;line-weight:…;filling:…;color:…"`            | `stroke`、`stroke-width`、`stroke-dasharray`、`fill`；颜色表：black→`#0f172a`、red→`#dc2626`、green→`#16a34a`、orange→`#d97706`、gray/lightgray/brun 等       |
| `<terminal name x y orientation>`                                 | 端口 id `T` + 规范化名称（如 `a1` → `Ta1`）；`orientation` 支持 `n/s/e/w` 与旧版数字 `0/1/2/3`（0=上、1=右、2=下、3=左）；`offset` 由坐标按所在边归一化到 0–1 |
| 没有 `<terminal>`                                                 | 回退为左右两个默认端口 `P1`/`P2`，并写一条 warning                                                                                                            |
| 无 `<terminal>` 之外的图形（只有 dynamic_text/terminal）          | 拒绝：`QET_NO_GRAPHICS`                                                                                                                                       |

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

### 4. KiCad `.kicad_sym` / `.kicad_symdir`（KiCad 6–10 的 S-expression 格式）

KiCad 的符号库是 S-expression 文本（不是 XML）。解析器自带小型 S 表达式读取器（支持 `;` 注释、引号转义、`hide` 与 `(hide yes)` 两种写法），不依赖 KiCad 本体。

| KiCad                                                                                                                  | elecanvs                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 顶层 `(symbol "NAME" …)`                                                                                               | 一个符号；多单元符号按 `NAME_<unit>_<style>` 子符号拆成多个独立符号（`kicad_<slug>`、`kicad_<slug>_u2`…），名称追加 `(unit 2/3)`                                                                                             |
| `(extends "BASE")`                                                                                                     | 继承 BASE 的 `property`、图形与引脚（子符号中同编号子符号覆盖，新增子符号合并）；BASE 可以来自同一次导入的同一目录 / 同一 `.kicad_symdir` 的另一个 `.kicad_sym`，或同一个 `.kicad_sym` 里的另一个符号                        |
| `property "Reference"/"Value"/"Description"/"ki_keywords"/"ki_fp_filters"`                                             | `defaultTagPrefix`、`name`/`nameEn`、`descriptionEn`（`Description` 是英文）、`keywords`（自动加 `kicad`、`imported`）；`descriptionZh` 为「从 KiCad 符号库导入：NAME」                                                      |
| `(symbol "NAME_0_1")` 公共图形 + `(symbol "NAME_1_1")` 单元图形                                                        | 单元符号 = 公共图形 + 该单元图形；`*_0_1` 不单独成符号                                                                                                                                                                       |
| `polyline` / `rectangle` / `circle` / `arc` / `bezier` / `text`                                                        | 同名 SVG 图元（`arc` 由三点外接圆转 SVG 弧线；`bezier` 转三次贝塞尔 `path`；`text` 保留旋转角，`~` 转空格）                                                                                                                  |
| `(fill (type none                                                                                                      | outline                                                                                                                                                                                                                      | background))` | `fill="none"` / `#0f172a`（outline）/ `#fef3c7`（background，与内置符号底色一致） |
| `(stroke (width …) (type solid                                                                                         | dash                                                                                                                                                                                                                         | dot           | dash_dot                                                                          | dash_dot_dot))` | `stroke-width` 与 `stroke-dasharray`；`width 0` 用 KiCad 默认 0.254 mm |
| `(pin <type> <style> (at x y angle) (length L) (name …) (number …) (hide yes))`                                        | 端口 `T<编号>`，标签取引脚名（`~`、空名时取编号）；`pinNumber` 保留原始编号；`side`/`offset` 由引脚外端点 `(x,y)` 相对符号外框计算（引脚线从外端点到 `(x,y)` 向符号体内部延伸）。隐藏引脚（如 LM2904 的 V+）跳过并写 warning |
| 坐标单位 mm，Y 轴向上                                                                                                  | 自动取所有图形（含引脚外端点）的包围盒，等比缩放到 `--max-size`（默认 160 px，短边至少 8 px）；外层 `<g transform="scale(s) translate(-minX maxY) scale(1 -1)">` 翻转 Y 轴                                                   |
| 线宽 mm → px                                                                                                           | 图形线宽钳制到 1.2–2.2 px、引脚线钳制到 1.0–1.8 px（否则 GND 这类小符号的线会粗到糊成一团）                                                                                                                                  |
| 电气类型 `input/output/bidirectional/tri_state/passive/power_in/power_out/open_collector/open_emitter/no_connect/free` | `electricalType` 统一为 `generic`（与 QET/symblr 一致），`pinNumber` 保留编号；`pinType` 暂不映射到 ERC 规则                                                                                                                 |

**符号 id**：`kicad_<NAME 的 slug>`；同一库内若两个不同名称 slug 后相同（如 `D_Bridge_+AA-` 与 `D_Bridge_-AA+`），后出现的追加 8 位哈希后缀 `kicad_<slug>_<hash>`。

**拒绝码**：`KICAD_LEGACY_FORMAT`（旧版 `EESchema-LIBRARY` 文本格式）、`KICAD_INVALID_SEXPR`（括号/引号不匹配）、`KICAD_INVALID_LIBRARY`（不是 `(kicad_symbol_lib …)`）、`KICAD_NO_SYMBOLS`、`KICAD_EMPTY_SYMBOL`（没有可绘制的图形也没有引脚）、`KICAD_EXTENDS_CYCLE`、`KICAD_UNRESOLVED_EXTENDS`（基符号不在同目录/同库文件中，提示先导入基符号所在的 `.kicad_sym` 或整个 `.kicad_symdir`）。

**溯源**：`format: "kicad-sym"`、`originalId` 为顶层符号名、`originalName` 为含 `(unit x/y)` 的显示名、`sha256` 为所在 `.kicad_sym` 文件内容哈希、`license`/`sourceUrl` 取 `--license` / `--source-url`。KiCad 官方库采用 CC-BY-SA-4.0（含 KiCad 例外条款），分发时请如实署名。

### 5. 批量去重与不支持的格式

- 多个文件产生相同符号 id 时，后出现的以 `DUPLICATE_ID` 拒绝（`message` 里带首次出现的文件）。
- 未知扩展名 → `UNSUPPORTED_FORMAT`；单文件超过 4 MB（`.kicad_sym` 为 32 MB）跳过并记 warning。
- KiCad 库中 `(extends …)` 的子符号解析失败不会让整库失败：其余符号照常输出，仅该子符号以 `KICAD_UNRESOLVED_EXTENDS` 拒绝。

## 示例

仓库内 `examples/symbols/` 是一组最小可读的示例源文件，覆盖了四种格式的主要分支：

| 文件                                          | 覆盖点                                                                                                                                             |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `examples/symbols/qet/ground.elmt`            | 新版 0.100、单个 `n` 方向端子、中文/英文/法文名称、纯路径图元                                                                                      |
| `examples/symbols/qet/coil.elmt`              | `rect` + 斜线 + 虚线、`dynamic_text` 被忽略、两个 `n`/`s` 端子                                                                                     |
| `examples/symbols/qet/lamp-0.80.elmt`         | 旧版 0.80、数字方向端子 `0`/`2`、`arc`、`closed="false"` 的 `polygon`、静态 `text`                                                                 |
| `examples/symbols/svg/changeover-switch.svg`  | `viewBox`、`<title>`、待剥离的 `<style>`、根呈现属性继承、默认端口回退                                                                             |
| `examples/symbols/symblr/demo-pack.json`      | symblr v1 两符号包（electrical / hydraulic 两个 discipline，测试 `--discipline` 过滤）                                                             |
| `examples/symbols/kicad/passives.kicad_sym`   | KiCad 9/10 格式：Resistor（`fill background` 的 rectangle + 两条 pin）、Capacitor_Polarized、Thermistor_NTC（`text "t°"`）                         |
| `examples/symbols/kicad/opamp-dual.kicad_sym` | 多单元：OpAmp_Dual（A/B 运放单元 + 纯电源引脚单元 3，`polyline` 三角形、`fill background`、`+`/`-` 文本）与 OpAmp_Single（5 引脚：输入/输出/电源） |

运行 CLI 生成的成品有两个：`examples/symbol-packs/demo-symbol-pack.json`（QET + SVG + symblr，6 个符号，9.4 KB，0 拒绝，1 条警告：SVG 使用默认端口），导入编辑器即可看到「继电器线圈」「保护接地」「指示灯」「Changeover switch (SPDT)」「Fuse」「Hydraulic pump」六个符号；`examples/symbol-packs/kicad-demo-pack.json`（KiCad，7 个符号，12.7 KB，0 拒绝 0 警告），导入后可见 Resistor、Capacitor_Polarized、Thermistor_NTC、OpAmp_Single 以及 OpAmp_Dual 的三个单元（两个运放 + 一个电源单元）。

## 许可证与溯源

- **QElectroTech 元件库**采用 CC-BY-3.0（其条款禁止把该库内容用作机器学习训练样本）。通过本工具导入时请在 `--license CC-BY-3.0 --source-url <仓库地址>` 中如实标注；生成的 `provenance[]` 会保留每个符号的来源文件与原始名称，便于在衍生作品里署名。是否分发、如何分发由使用者自行负责。
- **symblr pack** 自带 `manifest.data_license`（例如 CC0-1.0），会逐符号写入 `provenance[].license`。
- 独立 SVG 的许可证由你自行填写 `--license`。
- 本工具不做任何联网抓取或自动下载；输入文件从何而来由使用者负责。

## 已知边界

- QET 的 `dynamic_text`、外部图片、动态仿真行为不导入；只转换静态几何与静态文本。
- SVG 只做静态转换：动画、脚本、外链字体/图片、滤镜不会被保留（脚本与外链按安全规则移除）。
- 端口的 `electricalType` 统一为 `generic`（QET/symblr/KiCad 的引脚电气类型暂未映射到 ERC 规则）；需要更精确的引脚类型请在导入后编辑符号 JSON。
- KiCad：不导入 De Morgan 替代体式（`_1_1` 之外的第 2 体式，遇到时写 warning）；不导入 `(embedded_fonts)`、`(image …)` 位图与 KiCad 专有属性；旧版 `.lib` 文本格式拒绝并提示升级；`extends` 基符号必须与子符号位于同一目录或同一个 `.kicad_symdir` 中一起导入；隐藏引脚不生成端口（warning）；多单元符号每个单元是独立符号，画布上不会自动关联位号（如 U1A/U1B 需自行命名为 `U1A`、`U1B`）。
- SVG 没有端口元数据，默认端口只是可连线的起点；精确端口请用 `importSvgSymbol` 的 `svgPorts` 选项或在编辑器里用通用可配置元件补齐。
- 导入后的符号仍受编辑器自定义符号上限（单符号 `svgBody` ≤ 24000 字符）约束；过大的 QET / KiCad 元件会被 `normalizeCustomSymbol` 拒绝并在 `rejected[]` 中说明（KiCad 官方 Device 库 721 个单元全部通过，最大 `svgBody` 约 9.4 KB、最多 22 个引脚）。
- 导入的符号保存在浏览器 localStorage 的「自定义符号」里，并随 `.elecanvs` 项目包一起保存；清除浏览器站点数据前请先保存项目。

## 相关文档

- [用户手册 · 符号库](./USER_GUIDE.md#5-符号库)
- [`.elecanvs` 项目包格式](./PROJECT_FORMAT.md)
- [发布流程](./RELEASE.md)
- [性能基准](./PERFORMANCE.md)
- [API：`packages/symbols/src/bulkImport.ts`](../packages/symbols/src/bulkImport.ts)

English version: [SYMBOL_IMPORT.en.md](./SYMBOL_IMPORT.en.md)
