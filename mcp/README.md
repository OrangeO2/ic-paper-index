# 集成电路与微波论文库 MCP 服务

服务通过 stdio 运行。启动时读入清单所列的所有分片，后续请求复用内存索引。检索、统计、引文和分享链接沿用[网页](https://orangeo2.github.io/ic-paper-index/)的实现。只有 `enrich_openalex` 访问网络。

## 安装和测试

使用 Node.js 22 或更新版本。在仓库根目录打开 PowerShell，执行以下命令。

```powershell
Set-Location mcp
npm install
node test_mcp.mjs
```

测试会启动独立的 MCP 进程，用模拟的 OpenAlex 响应验证缓存和断网行为。客户端直接运行 `node` 和入口文件，工作目录不限。下例使用 Windows 绝对路径，其他机器请替换为本地路径。若客户端找不到 `node`，可用 `(Get-Command node).Source` 取得可执行文件路径。

## 接入客户端

### [Codex](https://developers.openai.com/codex/mcp/)

任选一种方式。命令行注册后可用 `codex mcp list` 查看。

```powershell
codex mcp add ic-paper-index -- node "D:/ICProjects/ic-paper-index/mcp/server.mjs"
```

也可以在 `~/.codex/config.toml` 中加入以下配置。

```toml
[mcp_servers.ic-paper-index]
command = "node"
args = ["D:/ICProjects/ic-paper-index/mcp/server.mjs"]
env_vars = ["IC_PAPER_INDEX_CACHE_DIR", "OPENALEX_API_KEY"]
```

### [Claude Code](https://code.claude.com/docs/en/mcp)

```powershell
claude mcp add --transport stdio --scope user ic-paper-index -- node "D:/ICProjects/ic-paper-index/mcp/server.mjs"
```

### [Cursor](https://cursor.com/docs/context/mcp) 和 [Antigravity](https://antigravity.google/docs/cli/mcp/)

Cursor 使用 `~/.cursor/mcp.json`。Antigravity 可在 MCP Servers 中选择 Manage MCP Servers，再打开 View raw config。将下列服务合并到已有的 `mcpServers`，保存后重新加载客户端。

```json
{
  "mcpServers": {
    "ic-paper-index": {
      "command": "node",
      "args": ["D:/ICProjects/ic-paper-index/mcp/server.mjs"]
    }
  }
}
```

## 工具和参数

| 工具 | 调用参数示例 | 结果 |
|---|---|---|
| `search_papers` | `{"query":"10b SAR ADC","packs":["ic"],"limit":5}` | `total` 为全部命中数，`papers` 为当前页 |
| `get_paper` | `{"id":"10.1109/JSSC.2016.2517119"}` | 完整题录、IEEE 引文、BibTeX 和单篇链接 |
| `related_papers` | `{"id":7403843}` | 最多 4 篇，共同署名和题名关键词随结果返回 |
| `analyze_trends` | `{"packs":["rf"],"venues":["TMTT"],"subtags":["SAR ADC"],"year_min":2020}` | 全部命中的年度、刊物、主题、第一作者单位、细分方向、工艺和作者统计 |
| `enrich_openalex` | `{"dois":["10.1109/JSSC.2016.2517119"]}` | 最多 50 个 DOI，返回公开摘要、被引次数、主主题、参考文献数和开放获取链接 |
| `export_reading_list` | `{"ids":[7403843,1278574],"format":"markdown"}` | `content` 为清单文本，`publicLink` 为站内清单链接。格式可选 `markdown`、`bibtex`、`csv`、`json` |

检索和统计共用 `query`、`packs`、`venues`、`topics`、`subtags`、`procs`、`year_min`、`year_max`、`include_non_tech` 和 `record_scope`。省略 `packs` 时检索全库，传入 `["rf"]` 时仅检索射频 / 微波。多选字段使用网页标签数组，年份含两端。默认隐藏非技术和重复项，收录范围可选 `all`、`published` 或 `agenda`。统计排除会议议程，排除数见 `excludedAgenda`。

检索默认每页 20 条，`limit` 为 1–100，`offset` 从 0 起。可用 `sort_by` 指定 `relevance`、`year`、`venue`、`title`、`authors`、`aff`、`topic` 或 `pages`。`sort_dir` 可选 `asc` 或 `desc`，相关度仅支持降序。单篇参数 `id` 和清单中的各项都接受 DOI、IEEE 文档号、doi.org 或 IEEE Xplore 完整网址、本站单篇链接和检索结果中的 `recordId`。清单按输入顺序去重，直接返回文本。

## OpenAlex 缓存

每个 DOI 缓存 30 天。Windows 默认使用 `%LOCALAPPDATA%\ic-paper-index-mcp`，macOS 和 Linux 默认使用 `~/.cache/ic-paper-index-mcp`。可向服务进程传入 `IC_PAPER_INDEX_CACHE_DIR` 指定仓库外目录，或传入 `OPENALEX_API_KEY` 使用[个人 API 密钥](https://help.openalex.org/api/authentication/)。

## 局限

[OpenAlex 公开字段](https://help.openalex.org/data/works/attributes/)可能缺失。结果按 DOI 去重，`source` 标明联网获取（`openalex`）、缓存命中（`cache`）或未收录（`not-found`）。网络异常时，有旧数据的条目标记为 `stale-cache` 并保留 `fetchedAt`，无缓存的条目标记为 `error` 并说明原因。开放获取链接仅作为元数据返回。
