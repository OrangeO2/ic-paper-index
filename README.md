# IEEE 集成电路与微波论文库 · IEEE IC & Microwave Paper Index

**[在线检索](https://orangeo2.github.io/ic-paper-index/)** · [下载离线版](https://github.com/OrangeO2/ic-paper-index/archive/refs/heads/main.zip)

截至 2026 年 12 月 12 日，本站收录 2000–2026 年 **72,930 条**公开题录，涵盖 8 个会议来源的 23,772 条记录和 7 个期刊来源的 49,158 条记录。默认显示 **71,433 条**，包括 302 条教程与短课、17 条主旨报告和 802 条在线优先出版记录。取消“隐藏非技术与重复项”可查看其余 1,497 条。

A searchable, offline index of 72,930 bibliographic records from 15 IEEE conference and journal collections. Download the repository, extract it and open `index.html` to search locally.

## 收录范围

| 来源 | 年份 | 全部题录 | 默认显示 | 默认显示的短课 | 默认显示的在线优先 | 默认显示中缺单位 | 本次新增 |
|---|---|---:|---:|---:|---:|---:|---:|
| ISSCC | 2000–2026 | 6,021 | 6,020 | 234 | 0 | 0 | 5 |
| CICC | 2000–2026 | 3,591 | 3,583 | 68 | 0 | 0 | 2 |
| VLSI | 2022–2026 | 1,211 | 1,211 | 0 | 0 | 0 | 0 |
| VLSI-C | 2000–2021 | 2,290 | 2,277 | 0 | 0 | 0 | 0 |
| VLSI-T | 2000–2021 | 1,923 | 1,913 | 0 | 0 | 2 | 1 |
| RFIC | 2000–2026 | 3,137 | 3,064 | 0 | 0 | 0 | 0 |
| ESSERC | 2000–2026 | 3,481 | 3,478 | 0 | 0 | 0 | 0 |
| A-SSCC | 2005–2025 | 2,118 | 2,115 | 0 | 0 | 0 | 0 |
| JSSC | 2000–2026 | 8,329 | 7,883 | 0 | 138 | 0 | 11 |
| OJ-SSCS | 2021–2026 | 207 | 187 | 0 | 18 | 0 | 0 |
| TCAS-I | 2000–2026 | 9,390 | 9,212 | 0 | 119 | 1 | 4 |
| TCAS-II | 2000–2026 | 9,563 | 9,465 | 0 | 128 | 5 | 2 |
| TMTT | 2000–2026 | 13,058 | 12,594 | 0 | 155 | 0 | 3 |
| MWCL | 2000–2026 | 8,056 | 7,926 | 0 | 238 | 1 | 2 |
| JMW | 2021–2026 | 555 | 505 | 0 | 6 | 1 | 0 |
| **合计** | **2000–2026** | **72,930** | **71,433** | **302** | **802** | **10** | **30** |

- ISSCC 和 CICC 收录独立教程与短课。CICC 在 2015 年后下一卷为 2017 年。A-SSCC 自 2005 年开始收录。
- VLSI-C 与 VLSI-T 代表 2000–2021 年独立的电路卷与技术卷。VLSI 代表 2022 年起的合卷。ESSERC 包括 2000–2023 年的 ESSCIRC，2020 年论文会议延期。
- MWCL 包括 2000 年的 MGWL、2001–2022 年的 MWCL 和 2023 年起的 MWTL。TCAS-I、TCAS-II 按 2004 年前后的刊名分别生成引文。OJ-SSCS 与 JMW 自 2021 年起收录。

## 检索与统计

顶部的论文、统计和收藏共用同一批题录。搜索框支持括号、隐式 AND、OR、NOT、排除词、引号短语、词尾通配及正则表达式。按 `?` 查看快捷键与查询样例。

| 检索式 | 范围 |
|---|---|
| `venue:TCAS-I` | 仅 TCAS-I，默认 9,212 条 |
| `venue:JSSC` | 仅 JSSC，默认 7,883 条 |
| `venue:VLSI` | 合卷，默认 1,211 条 |
| `venue:VLSI-all` | 合卷及两个历史分卷，与“VLSI 系列”分组一致 |
| `venue:MWTL` | 2023 年起的微波快报。历史名 MGWL、ESSCIRC 也限定对应年份 |
| `(title:"wireless power" OR tag:WPT) AND title:rectif*` | 题名包含无线供电或带 WPT 标签，且题名含整流相关前缀 |
| `proc:GAA year:>=2022` | 2022 年起明确有环绕栅标签的记录 |
| `doi:10.1109/JSSC.2004.824703` | 指定 DOI。也可使用 IEEE 文档号查询 |

- `author:`、`aff:`、`topic:`、`tag:`、`proc:` 分别限定作者、第一作者单位、主题、细分方向和工艺。题名检索可识别重音、希腊字母和单位变体，如 `65-nm` 和 `65 nm`。带引号的 `title:"PA"` 按完整短词匹配。
- 统计页提供年度趋势、15 个主题的年度矩阵、多刊对比及作者、单位、方向和工艺排行。标签允许交叉，不能将各标签数量相加作为论文总量。
- 详情页列出已知的卷期、页码、署名、来源和关联题录。支持 CSV、JSON、BibTeX 和 IEEE 引文。勾选后再改筛选，批量导出仍覆盖原勾选项。
- 收藏、阅读状态与笔记保存在当前浏览器的本地存储中，键名为 `ieee_ssc_explorer_v1`。可导出 JSON 备份并在另一浏览器中合并恢复。

## 2026 年 12 月校订

本次校订保留已有 72,900 个索引标识，另收 30 条。新增 5 条 ISSCC 课程、1 篇 [VLSI-T 2011 论文](https://graphsearch.epfl.ch/en/publication/1c41b5c8-9ff7-4a23-8ca3-d5a333f5aa16)、2 条 CICC 题录、2 篇 MWCL 历史论文、12 条期刊在线优先记录、6 条社论与 2 条纪念文章。正式卷目录、出版登记和当届议程分开核对。

校正了题名错配、单位和指数缺失、部分作者次序及 8,120 个误用 DOI 尾号的内部 IEEE 文档号。例见 [JSSC 蓝牙收发机](https://doi.org/10.1109/JSSC.2004.824703)、[TMTT 2010 年正式卷期](https://jglobal.jst.go.jp/detail?JGLOBAL_ID=201002223005285064)和 [CICC 2014 课程介绍](https://www.youtube.com/watch?v=8AJnuG79B6w)。

**统计口径**　全量按出版标识计数。VLSI 2021 的两组联合场次、CICC 同题跨年重收、两组同卷同页同署名题录及一组已有正式版的在线优先记录，默认各计一次。其他同题且卷页不同的记录保留原始信息。关注声明、撤稿通知、已撤稿原文等分别标注。全部 806 条在线优先记录中，4 条按文献类型或出版关系不在默认结果中。

**标识与来源**　71,799 条有 DOI，1,128 条以 IEEE 文档号标识，另有 3 条以 EPFL 或 OpenAlex 馆藏标识定位。无 DOI 条目导出时将 DOI 留空，并提供题录链接。校订依据包括 IEEE Xplore、[Crossref](https://www.crossref.org/)、[OpenAlex](https://openalex.org/)、[DBLP](https://dblp.org/)、会议原始目录及作者机构书目。

## 局限

[A-SSCC 2026](https://www.a-sscc2026.org/oral-sessions) 目前仅核到议程，另有 5 项较早会议议程未在相应出版目录中找到。它们未计入题录。在线优先记录会随正式编卷更新。默认结果有 10 条首位作者单位尚未确证，相关线索仅供查阅。部分历史题录的出版来源存在差异，详情页保留相应说明。主题和工艺标签以题名为主要依据，属于检索辅助信息。

## 离线使用和构建

解压后保留根目录 `index.html` 和相邻的 `data/` 文件夹。前端按来源加载 `manifest.js` 所列的 15 个脚本分片。检索无需后端或联网，访问外部题录、登记和机构书目链接时才需要网络。公开仓库仅提供题录和代码，不存放论文 PDF、摘要或全文。

使用 Node.js 和 npm 重建前端并检查题录。以下命令在仓库根目录的 PowerShell 中执行。

```powershell
Set-Location src_app
npm ci
npm run build
Copy-Item -LiteralPath dist/index.html -Destination ../index.html -Force
Set-Location ..
node scripts/check_index.mjs
```

已有发布分片可直接用于检索和检查。若另有逐刊规范化 JSONL 源表，可用 Python 3.10 或更新版本重新生成数据。源表和采集资料保存在公开仓库之外。

```powershell
python -B scripts/build_data.py --input-dir ./data_canonical --out-dir ./data --audit
node scripts/check_index.mjs
```

构建器默认读取源表的主题。可选参数 `--reclassify` 会重算尚未经人工判定的主题。每条题录保留原有索引标识，IEEE 文档号、正式卷期及日期单独保存。

## 致谢

感谢原始固态电路题录整理者、各会议及期刊的出版团队和公开书目维护者。

### 开源字体与前端 UI 组件致谢

- 字体：`STIX Two Text`、`Inter`、`JetBrains Mono`（均通过 `@fontsource-variable/*` 离线内联）。
- 前端界面基于以下 **15 个 Framer Marketplace 组件**组装（完整 SHA-256 溯源见 `src_app/src/vendor_dakota/provenance.json`）：

| ID | 组件名称 (Component) | 原作者 (Author) | 复用方式 | 用途 |
|---|---|---|---|---|
| `#0007` | Dot Grid Background | Aakash Mangla | Direct re-export | 顶部点阵背景 |
| `#0035` | Stats Section | Periphi Studio | Adapted (clamp) | 顶部实时 KPI 计数条 |
| `#0373` | AK FAQ | Khalid Abukotsh | Controlled adapter | 虚拟滚动论文行与行内展开 |
| `#0693` | Commit Grid | Filip Banasiak | Controlled adapter | `15 主题 × 27 年份` 热力矩阵 |
| `#0941` | Smart Toggle Switch | Russet Supply | Controlled adapter | 刊物分组/密度/图表面板分段开关 |
| `#0974` | Morphing Dock Navbar | Matt | Controlled adapter | 顶部 3 栏液态变形导航栏 |
| `#1007` | Download Picker | Nostromo Studio | Controlled adapter | 顶栏分裂式导出与备份菜单 |
| `#1821` | Copy Field | BuiltByKern | Controlled adapter | 详情抽屉完整 DOI / IEEE 链接一键复制 |
| `#1869` | CaseMetricCard | Spyridon Merkouris | Controlled adapter | 统计页概览卡片 |
| `#2266` | MultiSelectCombobox | Francisc Toth | Controlled adapter | 方向/工艺/单位多选搜索下拉 |
| `#2321` | Drawer Popup | Francisc Toth | Controlled adapter | 侧滑论文详情抽屉 |
| `#2583` | Typewriter Search | FROM NICO STUDIO | Controlled adapter | 居中搜索栏与动态占位提示 |
| `#2782` | CMS Filter Tabs | Matija Bogdanovic | Controlled adapter | 快捷方向预设、主题与短课标签 |
| `#2861` | Bar Chart Diagram | Francisc Toth | Controlled adapter | 多刊年度对比堆叠柱图与水平排行 |
| `#3048` | Range Navigator | Savva Sicevs | Controlled adapter | 2000–2026 双柄年份趋势滑块 |

*如任何组件原作者对本非商业学术索引中的署名或使用方式有疑问，欢迎通过 GitHub Issue 联系处理。*
