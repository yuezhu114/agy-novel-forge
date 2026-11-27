# agy-novel-forge · 小说锻炉（Antigravity 版）

面向 **Antigravity (AGY)** 的中文长篇写作工程插件。它不是「提示词合集」，而是把**一致性、落盘门禁、账本追踪、机审审计**全部做进工具层与数据层：模型负责动笔，插件负责把写坏、写歪、写穿的地方拦在落盘之前。

> 本项目移植自开源项目 [`dsh-novel-forge`](https://github.com/huangziyuan-general/dsh-novel-forge)，完整保留其 `lib/` 核心引擎、24 个 `novel_*` 工具与 `/novel` 写作技能，并针对 Antigravity 适配了插件清单、零依赖 MCP 接入与独立的 Sidecar 侧栏工作台。

[插件组成](#插件组成) ｜ [安装方式](#安装方式) ｜ [工作流与侧栏分工](#会话与侧栏工作台的分工) ｜ [硬约束表](#ai-写作通病与硬约束) ｜ [24 个工具](#24-个工具) ｜ [排障 FAQ](#排障-faq)

---

## 插件组成

| 模块 | 路径 | 说明 |
| --- | --- | --- |
| 插件清单 | `plugin.json`、`assets/logo.svg` | Antigravity 插件元信息与图标 |
| MCP 服务 | `mcp_config.json` → `mcp/server.mjs` | 通过 `${PLUGIN_ROOT}` 零依赖暴露 24 个 `novel_*` 工具，无需额外 `npm install` |
| 写作技能 | `skills/novel/SKILL.md` + `references/` | `/novel` 工作流纪律与 6 篇按需读取的写作技法语料 |
| 侧栏工作台 | `sidecars/novel_forge/` | Antigravity 右侧 Aux Pane 图形界面（驾驶舱、九阶段看板、大纲/细纲、人物卡、世界书 CRUD、在线稿纸与听书、账本/伏笔、提案三路合并、机审体检） |

## 它能干什么（30 秒）

- **建书与阶段推进**：`novel_project init` 一句话建书，九阶段状态机引导 立意→设定→人物→大纲→分卷→细纲→正文，缺什么列什么。
- **硬门禁写章**：`novel_write_chapter` 走多道落盘门禁（机审/账本冲突/内容门禁/细纲契约/3 次熔断），写坏写穿拦在落盘前，旧版永不覆盖。
- **账本与伏笔追踪**：事实账本（同章改值拒绝）、人物关系线、单人物弧线、认知边界（「谁知道/不知道什么」）、伏笔埋设与回收校验。
- **全书体检与平台审稿**：`novel_audit` 纯本地零 token 计算——死人复活/账本矛盾/伏笔逾期/章号缺口一次列全，内置起点/番茄/晋江/七猫/飞卢五平台审稿表与敏感自查。
- **八维去 AI 味扫描**：`novel_noai_scan` 纯本地结构性检测，支持本书文风白名单与写法规则台账。
- **长篇检索**：`novel_search` 本地检索前文段落，百章后仍能找回细节。
- **侧栏工作台**：在 Antigravity 右侧 Aux Pane 直观管理书库、审阅/应用修订提案、查看体检报告、在线阅读与听书，并一键生成符合门禁纪律的标准 Prompt 发送到对话。

## 为什么不是又一个「提示词合集」

> **代码强制 > 提示词自觉。** 凡是「靠模型自觉」的约束都会失效；一致性、门禁、审计必须是工具层与数据层的硬约束。

- **同章改值 → 冲突拒绝**，不静默覆盖设定或境界。
- **隐藏人物 → 档案不进上下文**，正文出现其名直接被内容门禁拦下。
- **细纲未批准 / 漏写必写场景 → 拒稿**，同章连续驳回 3 次触发熔断。
- **模型无法自批提案**：修订走 `novel_propose` 登记提案，由作者在侧栏面板确认「应用」后生成新版本，旧稿永不覆盖。
- **审计零 token**：机审、去 AI 味扫描、平台审稿、一致性校验、账本时点推演全部纯本地计算。

---

## 安装方式

**前提**：已安装 Antigravity 与 Node.js（建议 Node ≥ 22；Node ≥ 20 可运行核心功能，22.19+ / 24+ 启用内置 sqlite 检索索引）。

### 第 1 步 · 克隆到 AGY 插件目录

**Windows (PowerShell)：**

```powershell
git clone -b agy https://github.com/yuezhu114/agy-novel-forge.git "$env:USERPROFILE\.gemini\config\plugins\novel-forge"
```

**macOS / Linux：**

```bash
git clone -b agy https://github.com/yuezhu114/agy-novel-forge.git ~/.gemini/config/plugins/novel-forge
```

### 第 2 步 · 启用插件

在 Antigravity 的 **Customizations / Plugins** 页面确认启用 **小说锻炉（`novel-forge`）**，即可：
1. 在对话中直接输入 `/novel` 或调用 24 个 `novel_*` 工具；
2. 在右侧 Aux Pane 打开「小说锻炉」侧栏工作台。

### 第 3 步 · 配置统一书库目录（推荐）

- **侧栏工作台默认书库目录**：`~/Documents/Novel`（Windows 为 `C:\Users\<用户名>\Documents\Novel`）。
- **MCP 服务默认目录**：未设置 `NOVEL_FORGE_ROOT` 时跟随当前工作区目录（`process.cwd()`）。

为确保 **MCP 工具与侧栏工作台始终读写同一个书库目录**，推荐设置系统环境变量 `NOVEL_FORGE_ROOT`，或在插件目录的 `mcp_config.json` 中显式配置 `env`：

```json
{
  "mcpServers": {
    "novel-forge": {
      "command": "node",
      "args": ["${PLUGIN_ROOT}/mcp/server.mjs"],
      "env": {
        "NOVEL_FORGE_ROOT": "/你的小说书库绝对路径"
      }
    }
  }
}
```

可选环境变量：
- `NOVEL_FORGE_ROOT`：书库根目录（一本书对应其下的一个子目录）。
- `NOVEL_FORGE_LIB`：自定义核心引擎 `lib/` 路径（默认自动解析本插件内置的 `../../lib/`）。

### 更新插件

```powershell
cd "$env:USERPROFILE\.gemini\config\plugins\novel-forge"
git pull origin agy
```

---

## 会话与侧栏工作台的分工

- **对话里（Agent + `/novel` + `novel_*` 工具）**：执行所有创作与落账动作——建书、大纲、细纲、写前简报、写章、账本更新、审计与提案登记。
- **侧栏工作台（Aux Pane「小说锻炉」）**：浏览驾驶舱与九阶段进度、查阅/编辑人物卡与世界书、阅读与听书、审阅并应用修订提案（支持三路合并）、运行全书体检与黄金三章诊断、管理书卡，以及通过快捷按钮生成标准任务 Prompt 发入对话。

典型创作闭环：

```text
novel_project init → novel_project phase（九阶段看板，按提示补齐入场条件）
→ novel_outline save_book → novel_character save（建语言基因卡）
→ novel_worldbook add（固化核心设定）→ novel_project phase stage:outline/volume
→ 逐章循环：
    novel_outline save_chapter + approve
    → novel_scene save（出场人物 / 隐藏人物 / 禁项）
    → novel_briefing（组装写前上下文包）
    → 按细纲成稿 → novel_write_chapter（门禁 / 机审 / 账本 / 内容门禁 / 细纲契约 / 熔断 / 版本化落盘）
    → novel_noai_scan + novel_audit（出确定性证据）
    → 发书前：novel_audit platform:qidian|fanqie|jjwxc|qimao|feilu + novel_audit censor:true
    → 修订：novel_propose → 作者在侧栏确认应用 → 生成 v2（旧版永不覆盖）
```

---

## AI 写作通病与硬约束

先看最核心的 5 条，完整对照表见下方折叠区：

| 常见痛点 | 硬约束 | 落点 |
| --- | --- | --- |
| 设定/战力崩坏 | 事实账本：同章改值 = 冲突拒绝 | `novel_ledger` |
| 模型看不见前文 | 写前简报按预算组装上下文包，四维台账反查相关历史章节 | `novel_briefing` / `novel_search` |
| 悬念提前泄底 | 隐藏人物档案不进上下文，正文出现其名 = 门禁拦下 | `novel_scene` |
| AI 味太重 | 八维结构性扫描（纯本地，零模型费用） | `novel_noai_scan` |
| 多角色千人一腔 | 语言基因卡结构化注入，审稿核对禁忌词 | `novel_character voice` |

<details>
<summary>展开查看完整硬约束表</summary>

| AI 写作通病 | 本插件的硬约束 | 落点 |
| --- | --- | --- |
| 口头跳阶段 | 细纲未批准，`novel_write_chapter` 直接拒绝 | `novel_outline approve` |
| 跨章复读/水文 | 8 字 shingle 与前文重复检测，超阈值拒绝保存 | `novel_write_chapter` 机审 |
| 章节字数失控 | 默认 **2000–4000 字**（支持按书自定义或按平台口径），写前简报带字数目标 | `novel_write_chapter` / `novel_briefing` |
| 章末无钩子 | 章末钩子启发式检测，缺失给出告警 | `novel_audit` |
| 偷偷覆盖正文 | 修订走提案 → 作者确认 → 生成新版本，旧版永不覆盖 | `novel_propose` |
| 审稿放水 | 机审与模型审分离：审计产出确定性数字，润色引文逐字硬校验 | `novel_audit` / `novel_polish` |
| 写偏/漏写细纲 | 细纲契约段（必写场景 / 禁止偏离项）由代码算覆盖率，命中禁项拒写 | `novel_write_chapter` |
| 长篇上下文爆炸 | 有场景契约时只注入出场人物卡，世界书按白名单取 | `novel_briefing` |
| 设定没定就写大纲 | 九阶段状态机由代码判定入场条件，缺项直接列出 | `novel_project phase` |
| 第一章字数撑不够 | 细纲按「场景数 + 拍数」估算容量，不足即驳回 | `novel_outline` |
| 同一章反复写不对 | 熔断：同章连续驳回 3 次即拒写，改完细纲/契约自动解除 | `novel_write_chapter` |
| 不合平台口味 | 内置起点 / 番茄 / 晋江 / 七猫 / 飞卢五平台审稿表 | `novel_audit platform` |
| 踩平台红线 | 敏感自查七类，命中给行号与改法 | `novel_audit censor` |

</details>

---

## 24 个工具

| 工具 | 职责 | 关键约束 |
| --- | --- | --- |
| `novel_project` | 建书 / 状态 / 九阶段看板 / 体检 / 故事承诺书 / 平台与字数口径 / 偏好 | 偏好须用户明确确认，不可削弱硬门禁 |
| `novel_outline` | 全书大纲 / 第 N 章细纲 / 批准（含死人/过期关系预检） | 写章门禁的钥匙 |
| `novel_character` | 人物卡 + 语言基因卡（句长/口头禅/禁忌词/语域） | 写章独立注入，审稿核对禁忌词 |
| `novel_worldbook` | 世界书 CRUD / 导入导出 + 世界规则台账 | 支持双键触发（主键+次级键），防泛词误激活 |
| `novel_scene` | 场景契约（出场人物 / 隐藏人物 / 世界书白名单 / 禁项） | 隐藏人物不进上下文且正文禁出现其名 |
| `novel_briefing` | 写前上下文包组装（细纲/承诺/契约/人物/账本/伏笔/世界书/样稿/历史章） | 按预算与场景契约裁剪 |
| `novel_write_chapter` | 写章落盘 + 同步落账（事实/证据/认知） | 多道门禁 + 细纲契约 + 3 次熔断 + 版本化 |
| `novel_ledger` | 事实账本 / 时点推演（`status_at`/`timeline`）/ 伏笔 / 认知账本 / 叙事契约 / 样稿库 / 情感节拍 / 进度阶梯 | 同章改值拒绝；伏笔回收须有已写章证据 |
| `novel_relation` | 人物/组织间关系状态线（`update`/`query`/`status_at`/`timeline`） | `(A,B)` 自动归一；旧关系写法触发告警 |
| `novel_arc` | 单人物弧光维度推进与停走诊断 | 连续 ≥15 章未推进自动记 major 质量债 |
| `novel_quality` | 书级质量债查看、趋势分析与结清 | 区分 minor / major / hard 三级口径 |
| `novel_noai_scan` | 八维去 AI 味扫描 + 句式腔调检测 + 写法规则计数 | 纯本地零费用，自动应用文风白名单 |
| `novel_audit` | 章节审计 / 全书一致性 / 语言基因核对 / 五平台审稿 / 敏感自查 | 确定性数字证据，不调模型 |
| `novel_style` | 文笔六维基线 + 氛围光谱 12 轴 + 文风白名单 + 写法规则 | 纯本地计算，按书隔离 |
| `novel_propose` | 登记/查看修订提案 | 模型只提不批，作者在面板应用 |
| `novel_import` | 本地导入（`.md`/`.txt`/`.docx`）与门禁回补 | 自动切章、版本化落盘 |
| `novel_export` | 导出整本为 Markdown / TXT + 统计 | 输出到 `书/导出/` |
| `novel_diagnose` | 黄金三章四维诊断（钩子/开场/冲突/灌输） | 纯本地确定性指标 |
| `novel_polish` | 段落病灶定位与润色提案提交（支持引文逐字校验） | 走提案制，永不覆盖旧稿 |
| `novel_search` | 长篇本地检索（`build`/`query`/`annotate`/`status`） | 索引为派生物（`.novel/index.db`），可随时重建 |
| `novel_library` | 外部书库拆书与风格分析 | 与本书语料隔离，不污染一致性 |
| `novel_extract` | 从旧稿抽取人物卡与世界书候选 | 强制原文证据，以待批提案落盘 |
| `novel_glossary` | 术语表管理 | 随简报注入，防专有名词漂移 |
| `novel_clone_project` | 整书设定克隆为新书模板 | 保留人物/世界书/账本结构，清空进度与熔断 |

> 工具参数均使用标量与分隔行格式（如 `实体|键|值|备注`），对不同规格模型都友好。

---

## 数据布局

一本书 = 书库根目录下的一个普通文件夹，纯文本与 JSON 存储，可直接用 Git / Obsidian 管理；卸载插件不影响任何书稿数据：

```text
我的书/
├─ novel.json                  # 九阶段状态、章节索引、提案索引、熔断计数
├─ 大纲/全书大纲.md
├─ 大纲/细纲/第3章.md
├─ 人物/角色名.md               # 人物卡
├─ 设定/世界书.json             # 设定条目、术语表、场景契约、语言基因、故事承诺书
├─ 正文/第3章-标题-v2.md        # 版本化正文，永不覆盖
├─ 账本/                       # facts / 伏笔 / relations / arcs / cognition / pledges / 样稿
└─ .novel/                     # audit.jsonl、index.db、annotations、proposals 等运行态文件
```

---

## 排障 FAQ

| 症状 | 处理 |
| --- | --- |
| 侧栏看不到「小说锻炉」面板 | 检查插件目录是否位于 `~/.gemini/config/plugins/novel-forge`，并在 Customizations / Plugins 中启用；确认本机 `node` 已在 `PATH` 中 |
| 侧栏能看到书，但对话里的 `novel_*` 工具看不到（或反之） | 侧栏默认读 `~/Documents/Novel`，MCP 未设 `NOVEL_FORGE_ROOT` 时读当前工作区——在环境变量或 `mcp_config.json` 中统一设置 `NOVEL_FORGE_ROOT` |
| 写章被拒「细纲未批准」 | 先执行 `novel_outline approve` 批准该章细纲 |
| 写章被拒「第 N 章熔断中」 | 同章连续驳回 3 次触发；回去修改细纲或场景契约后计数自动清零 |
| 机审说「章末钩子未检出」或「对话占比 0」 | 章末钩子需以裸 `？`/`！`/`……` 结尾；正文引号请使用中文弯引号 `“”` `‘’` |
| 同一长对话写了几十章后上下文接近上限 | 新开一个对话，用 `novel_project status` + `novel_briefing` 无缝续写下一章（全部状态均已落盘，不依赖旧对话记忆） |

---

## 致谢与 License

- 本插件核心引擎、门禁系统、账本与写作技能移植自 [huangziyuan-general/dsh-novel-forge](https://github.com/huangziyuan-general/dsh-novel-forge)。
- 遵循原仓库开源协议：[Apache-2.0](./LICENSE)（版权声明见 [NOTICE](./NOTICE)）。
