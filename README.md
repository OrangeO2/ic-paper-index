# IEEE 固态电路论文库 · IEEE SSC Paper Index (2000–2026)

> **在线访问 / Live Demo**：**[https://orangeo2.github.io/ic-paper-index/](https://orangeo2.github.io/ic-paper-index/)**
>
> 面向集成电路研究者的 **100% 纯静态、离线可用** 文献题录索引，覆盖 **ISSCC / CICC / JSSC（2000–2026）** 共 **17,923** 条去重 DOI 公开题录记录。默认隐藏 452 条社论、勘误、评论与撤稿声明，首屏显示 **17,471** 篇技术论文（含 **297** 篇官方 Tutorial / Short Course 与 **128** 篇 JSSC 2026 Early Access），可一键切回全量 **17,923** 条。
>
> A fast, zero-backend, offline-ready interactive bibliographic index for **IEEE ISSCC, CICC, and JSSC (2000–2026)** with **17,923** deduplicated DOI metadata records. Works both on GitHub Pages and via direct double-click `file://` in any modern browser.

| 刊物 / 会议 | 年度主卷 (Annual) | 官方短课 (Tutorial / Short Course) | 合计 (Total) | 说明 / Notes |
|---|---:|---:|---:|---|
| **IEEE ISSCC** | 5,787 | 229 | **6,016** | 含 1 条撤稿声明（2004） |
| **IEEE CICC** | 3,521 | 68 | **3,589** | **2016 年 CICC 未举办（0 篇，非缺失）**；含 6 条撤稿声明 |
| **IEEE JSSC** | 8,318 | 0 | **8,318** | 含 128 篇 2026 Early Access、445 条社论 / 勘误 / 评论 |
| **总计 / Total** | **17,626** | **297** | **17,923** | **17,471** 篇技术论文 + **452** 条非技术条目 |

---

## 1. 主要功能 / Features

顶部采用简洁的 **3 栏导航**（**论文 · 统计 · 收藏**）：

- **论文（Papers）**：
  - **智能 IC 布尔搜索**：支持 `(括号)` 分组、空格/大写 `AND`、`OR` / `|`、`NOT` / `-排除`、中英文引号 `"..."` / `“...”` 精确短语、前缀通配 `rectif*`、字段前缀（`title:`/`t:`、`author:`/`au:`、`aff:`/`org:`、`doi:`、`venue:`/`v:`、`year:2022-2026`/`year:>=2024`、`topic:`、`tag:`、`proc:`）与 `.*` 正则表达式。
  - **IC 领域归一化与缩写整词匹配**：
    - 欧文重音自动归并（如 `Beigne` → `Beigné`、`Poppelmann` → `Pöppelmann`、`Gelaschus` → `Geläschus`、`Ruschlikon` → `Rüschlikon`）；
    - 希腊字母、单位与连字符统一（`uW` ↔ `μW`、`ΔΣ` ↔ `ΣΔ` ↔ `delta-sigma` ↔ `sigma-delta`、`65nm` ↔ `65 nm` ↔ `65-nm`、`38 Gb/s` ↔ `38Gbps`、`0.18um` ↔ `180nm`、`0.13um` ↔ `130nm` 等 9 组微米/纳米节点等价）；
    - 同步索引 77 篇含原始 LaTeX `$...$` 标题的规范数学排版文本（如 `8λ`、`38 Gb/s`、`3.2 W/mm`）；
    - 1–3 字母纯英文缩写（`PA`、`RAM`、`SC`、`RF`、`LDO`、`WPT` 等）按整词边界匹配（含复数 `s`），避免 `PA` 误匹配 `capacitor` / `paper`；`<mark>` 高亮同步支持重音、单位与缩写边界（支持行内展开与侧滑详情抽屉）。
  - **相关度排序**：输入搜索词时自动按 **相关度** 排序（手动改选排序后保持尊重，清空搜索词自动恢复原排序）。
  - **多维筛选与防冲突 UX**：工具栏提供 `隐藏社论与勘误 (452)`、**`会议短课 (297)`**（展开子类型条：`ISSCC Tutorial 162` / `CICC Tutorial 68` / `ISSCC Short Course 62` / `早期 Short Course 5`）与 `仅 Early Access (128)`；`更多筛选` 支持 **刊物多选对比**（如 `ISSCC + JSSC`）、`任一 / 同时` 逻辑切换（41 个细分方向、43 个工艺节点、1,397 个标准单位）与 14 个主题分类（勾选非技术类型或 `编辑部 / 更正` 主题时自动取消隐藏）；无结果时提供带精确 `+N 篇` 计数的 1 键放宽建议。
- **统计（Statistics）**：统计概览卡、2000–2026 年度发文趋势双柄滑块（标注 `2016 年 CICC 未举办`）、`14 主题 × 27 年份` 热力矩阵（支持 `篇数 / 年占比 %` 切换与点击筛选）、各刊年度对比柱图（分组/堆叠）与多维发文排行（单位 / 作者 / 细分方向 / 工艺，Top 15 / 30）。
- **收藏（Saved）**：按 DOI 保存在本地浏览器 `localStorage`（键名 `ieee_ssc_explorer_v1`），支持星标、4 种阅读状态（`未读 / 想读 / 精读中 / 已读`）、个人笔记与 JSON 备份导出 / 按 DOI 合并恢复。
- **学术排版与一键导出**：离线内联 `STIX Two Text Variable` + `Inter Variable` + `JetBrains Mono Variable`（零 Google Fonts / 外网 CDN 请求）；侧滑详情抽屉支持完整 DOI 一键复制与 `BibTeX / IEEE 引文 / JSON` 引用格式切换；顶栏支持导出 `.csv`（UTF-8 BOM + 公式注入防护）、`.bib` 与 `.json`。
- **快捷键**：`/` 或 `Ctrl+K` 搜索 · `↑`/`↓` 或 `j`/`k` 移动 · `Enter` 详情 · `←`/`→` 翻篇 · `b` 收藏 · `Esc` 关闭 · `?` 快捷键与可点击搜索语法示例。

---

## 2. 仓库结构与本地离线使用 / Repository Layout & Offline Use

```text
ic-paper-index/
├── index.html              # 生产单文件入口（~1.28 MiB，可直接双击 file:// 打开）
├── data/
│   └── papers_data.js      # 离线题录数据库（window.PAPERS_DB，~4.00 MiB）
├── scripts/
│   └── build_data.py       # Excel 题录表 -> papers_data.js 构建与校验脚本
├── src_app/                # React + Vite 独立前端源码（npm run build 自包含）
│   ├── package.json
│   ├── vite.config.js
│   ├── index.html
│   └── src/
├── .nojekyll               # GitHub Pages 静态直出标记
└── README.md
```

**直接离线打开**：下载本仓库后，使用 Chrome / Edge / Firefox / Safari 直接双击根目录 `index.html` 即可 100% 离线运行（通过经典同步 `<script src="./data/papers_data.js">` 加载，无 CORS 限制）。仅当主动点击某篇论文的 **DOI / IEEE Xplore** 外链时才会访问 `https://doi.org/<doi>`。

---

## 3. 本地开发与数据更新 / Development & Rebuild

### 重建前端单文件 (`src_app/`)

需要 Node.js 18+：

```bash
cd src_app
npm install
npm run build
cp dist/index.html ../index.html
```

Windows PowerShell：

```powershell
Set-Location .\src_app
npm install
npm run build
Copy-Item -LiteralPath .\dist\index.html -Destination ..\index.html -Force
```

### 从本地 Excel 题录重新生成 `data/papers_data.js`

源 `.xlsx` 表格不包含在本仓库中。如本地持有同结构三份核验修订版 Excel，可运行（需 Python 3.9+ 与 `openpyxl`）：

```bash
python scripts/build_data.py --input-dir ./path/to/workbooks --output ./data/papers_data.js
```

可选 `--audit` 或 `--audit-out audit.txt` 输出主题/工艺/单位归并核验报告。脚本严格只读 `.xlsx` 原件，刷新 `index.html` 即可生效且自动保留原有 `localStorage` 收藏与笔记。

---

## 4. 数据合规、致谢与组件来源 / Compliance & Attribution

### 隐私与版权声明（Metadata Only）

- 本仓库**仅收录公开文献题录元数据**（标题、作者、第一作者公开单位、刊物/年份/页码、主题分类与 DOI 链接），**不包含**任何受 IEEE 版权保护的论文 PDF、全文正文或摘要。
- **零追踪、零外网资源**：无 Cookie、无统计脚本、无第三方 API 或 CDN 字体请求；收藏、阅读状态与笔记仅保存在访问者本机浏览器 `localStorage`。
- **CICC 2016 说明**：IEEE Custom Integrated Circuits Conference (CICC) 于 **2016 年未举办**，对应年份 `0` 篇为真实历史记录，非数据缺失。

### 数据致谢

- 感谢原始固态电路 Excel 论文总览整理底表贡献者；本版在此基础上结合 **IEEE Xplore** 公开题录完成逐年交叉核验、DOI 去重、会议短课（Tutorial / Short Course）与 Early Access 补全、作者与单位规范化及工艺/方向标签抽取。

### 开源字体与前端 UI 组件致谢

- 字体：`STIX Two Text`、`Inter`、`JetBrains Mono`（均通过 `@fontsource-variable/*` 离线内联）。
- 前端界面基于以下 **15 个 Framer Marketplace 组件**组装（2 个零改直接复用，13 个保留核心交互/物理动效并做受控 React 与纯浅色离线适配；完整 SHA-256 溯源见 `src_app/src/vendor_dakota/provenance.json`）：

| ID | 组件名称 (Component) | 原作者 (Author) | 复用方式 | 用途 |
|---|---|---|---|---|
| `#0007` | Dot Grid Background | Aakash Mangla | Direct re-export | 顶部点阵背景 |
| `#0035` | Stats Section | Periphi Studio | Direct re-export | 顶部实时 KPI 计数条 |
| `#0373` | AK FAQ | Khalid Abukotsh | Controlled adapter | 虚拟滚动论文行与行内展开 |
| `#0693` | Commit Grid | Filip Banasiak | Controlled adapter | `14 主题 × 27 年份` 热力矩阵 |
| `#0941` | Smart Toggle Switch | Russet Supply | Controlled adapter | 刊物/密度/图表面板分段开关 |
| `#0974` | Morphing Dock Navbar | Matt | Controlled adapter | 顶部 3 栏液态变形导航栏 |
| `#1007` | Download Picker | Nostromo Studio | Controlled adapter | 顶栏分裂式导出与备份菜单 |
| `#1821` | Copy Field | BuiltByKern | Controlled adapter | 详情抽屉完整 DOI 一键复制 |
| `#1869` | CaseMetricCard | Spyridon Merkouris | Controlled adapter | 统计页概览卡片 |
| `#2266` | MultiSelectCombobox | Francisc Toth | Controlled adapter | 方向/工艺/单位多选搜索下拉 |
| `#2321` | Drawer Popup | Francisc Toth | Controlled adapter | 侧滑论文详情抽屉 |
| `#2583` | Typewriter Search | FROM NICO STUDIO | Controlled adapter | 居中搜索栏与动态占位提示 |
| `#2782` | CMS Filter Tabs | Matija Bogdanovic | Controlled adapter | 快捷方向预设、主题与短课标签 |
| `#2861` | Bar Chart Diagram | Francisc Toth | Controlled adapter | 三刊年度对比柱图与水平排行 |
| `#3048` | Range Navigator | Savva Sicevs | Controlled adapter | 2000–2026 双柄年份趋势滑块 |

*如任何组件原作者对本非商业学术索引中的署名或使用方式有疑问，欢迎通过 GitHub Issue 联系处理。*
