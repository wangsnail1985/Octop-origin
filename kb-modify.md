# Octop 知识库检索改造说明(kb-modify)

> 日期:2026-11-28(更新:2026-12-02)
> 分支:`octop-qingshan-kb`(自 `octop-qingai` @ `87999e0c` 切出,已推送 origin)
> 依据:`kb-1127.md`(锚点体系与多路融合检索设计)+ 追加需求(一般/高级双模式、扫描件 PDF
> 逐页 OCR 接入 Qwen、检索模式使用时选择、界面去上游化、全选择器部门共享)
> 配套补丁:`kb-modify.patch`(基线 `87999e0c` → `51fb9838` 工作区全量 diff,
> `--binary` 生成、含登录背景与吉祥物等图片资产;不含补丁与文档自身,防止递归膨胀)

---

## 1. 总览

本次改造将知识库检索从「单路向量 + 字符分块」升级为「**锚点地基上的四路融合检索**」,
并新增「**一般 / 高级检索**」双模式与「**扫描件 PDF 逐页 OCR**」能力:

| 能力 | 改造前 | 改造后 |
|------|--------|--------|
| 解析产物 | 扁平字符串 | `Page[]` 带页码/章节锚点 |
| 引用格式 | `片段:{ordinal}` | `第N页` / `§2.1 报销流程` / 存量兜底 `第N段` |
| 检索路 | 仅向量余弦 | 向量 + 词面 + 页索引树 + 图谱,RRF 名次融合 |
| 扫描件 PDF | 整本 OCR 成一个无锚点大块 | 逐页 OCR,保留页码,引用可定位 |
| 查询期 LLM | 无开关概念 | 一般模式零 LLM;高级模式可选小模型(选节点/实体链接) |
| 图谱抽取 | 逐 chunk(调用多) | 按页索引树节点(调用降一个量级) |
| 计数类问题 | 模型数检索片段(易错) | `count_occurrences` 工具本地逐字精确计数 |

### 提交列表

| Commit | 内容 |
|--------|------|
| `26f8d0ac` | 阶段1 锚点地基——解析产物带页码/章节锚点 |
| `108b0f81` | 阶段2 词面检索路 + 双路 RRF 融合 |
| `eedb4f44` | 阶段3 页索引树——标题层级树作为第三条检索路 |
| `5a4dbaa0` | 阶段4 图谱节点级抽取、图路第四路与全文计数工具 |
| `dafc4f98` | 一般/高级检索双模式(迁移 027 + API + 前端选择器) |
| `fe385246` | fix: csv/tsv 锚点使用上传文件名而非内部 ULID |
| `3c9c1c71` | 扫描件 PDF 逐页 OCR,接入 Qwen OCR 类视觉模型 |
| `da904a82` | UI:头像下拉菜单移除「帮助与反馈」「项目地址」(去上游化) |
| `2c4c48e9` | 检索模式改为对话中使用时选择(选择器每库 一般/高级 切换) |
| `f5057df6` | 技能包「谁可以使用」增加「本部门」选项 |
| `c08f0d60` | 全部「谁可以使用」选择器统一支持「本部门」 |
| `8a3a4931` | chore:忽略本地 .octop-data 快照目录 |
| `6e374093` | 登录页精简重设计 + 背景图与吉祥物图瘦身 |
| `b75b3422` | 存储后端可见性补齐「本部门/仅所有者」 |
| `639ab117` | 聊天页界测定制:千问风对话框、移除快速开始、折叠双箭头化 |
| `0ebda2aa` | UI:输入框加号菜单千问化(去双框、卡片对齐千问、错峰入场) |
| `3acf8a52` | UI:侧栏专家选择器化与列表收敛、导航分割线去折叠钮、用户管理文案部门化 |
| `464c0d61` | 专家页移除「添加云端专家」「新建托管专家」入口 |
| `40e5980c` | 专家页副标题文案更新 |
| `370c7464` | 专家页工具栏移除计数与筛选 |
| `79b1b259` | 专家页工具栏三处调整、发现专家更名专家广场 |
| `1740e811` | 知识库列表头部参照独立知识库服务改造 |
| `fe0d688f` | 技能页专家栏改造:下拉选专家+页签右置 |
| `33af8af0` | 知识库列表图标按钮阴影化 |
| `f26b71e4` | 技能发布广场 |
| `2db9df34` | 部门管理员权限矩阵——三级收口与邀请下线(§12.20) |
| `04d88fe8` | 顶栏与侧栏视觉统一:技能页签/自动化/技能包(§12.21-12.23) |
| `7643d98e` | 聊天「选择专家」按场景持久化(§12.25) |
| `205391ac` | 知识库列表与折叠对齐校级知识库(§12.26-12.27) |
| `362d1ebb` | 技能市场/个性化技能页改造(§12.28-12.31) |
| `752fc11a` | 通道页去掉 MQTT 卡片与「更多通道」(§12.32) |
| `92743329` | 管理页深链与「我的技能」下拉添加技能(§12.33) |
| `9d3ee711` | 个性化技能包页签:就地编辑/技能列表抽屉/卡片入口重构(§12.34) |
| `51fb9838` | 去掉智能体协作、专家栏统一、新版登录页、品牌图、去更新横幅、Coxwork 白标(§12.35-12.40) |

---

## 2. 阶段 1:锚点地基(`26f8d0ac`)

**新增模块/类型**

- `parse.py`:`Page(no, anchor, text)` 数据类、`parse_document_pages()`、`pages_to_text()`。
  各格式锚点规则:
  - PDF:逐页,`no=页码`;整本无文字层且未开 OCR → 原样返回空页(由上层兜底);
  - PPTX:逐幻灯片,`no=幻灯片号`,备注并入正文;
  - Markdown/HTML:按标题切,`§x.y 标题`(无阿拉伯编号降级 `§ 标题文本`);首个标题之前的
    前言为 `¶0`(避免与标题编号撞号);
  - docx:按标题样式(Heading N/标题 N)切,TOC 样式条目跳过;
  - csv/tsv/xlsx/xls:按工作表 × ~350 字符行块,锚点 `§工作表 第x-y行`;
    csv/tsv 的 sheet 名取上传文件名 stem(不暴露内部 ULID,见 `fe385246`);
  - json:按顶层键拆块;txt/rst:空行分段 `¶N`;图片:整图 `¶1`。
  - `parse_document()`(预览路径)**保留原始实现**,文本零变化。
- `chunk.py`:`ChunkSlice(text, page, anchor)` + `chunk_pages()`——块继承单元锚点且**绝不跨锚点**,
  超长单元切窗共享同一锚点;`chunk_text()` 保留兼容。

**索引存储(sidecar 自管,不走控制面迁移)**

- SQLite `index.sqlite` 与 PG `knowledge_chunks` 的 chunks 表新增 `page INTEGER`、`anchor TEXT`,
  各自在建表逻辑内**幂等 ALTER**(`_ensure_anchor_columns`),旧库零手工迁移;
- `Hit` 增加 `page`/`anchor`;跨库移动文档时锚点随 chunks 复制保留。

**引用与 i18n**

- `knowledge.retrieval.citation` 拆为三分支(zh/en 同步,过 parity 测试):
  `citation_page`(第N页 / p.N)、`citation_anchor`(§x.y)、`citation_chunk`(存量兜底);
- `KnowledgeCitation` payload 增加可选 `page`/`anchor` 字段,随 citations marker 附给前端。

存量库**不重建时行为零变化**(无锚点 → 走 `citation_chunk` 兜底)。

---

## 3. 阶段 2:词面检索路 + RRF 融合(`108b0f81`)

**新模块 `lexicon.py`**(纯函数,零查询期 LLM)

- `terms()`:中文 2-gram + 英文/数字词(小写化,≤8 个);
- `coverage()`:词项覆盖率;
- `rank_rows()`:LIKE/ILIKE 粗筛后的精排——覆盖率打分,**锚点命中 2 倍强信号**并豁免拒识,
  覆盖率 < 0.30 且无锚点命中的行丢弃(kb-test 实测阈值,防域外误命中);
- 双驱动索引新增 `lexicon_search()`(SQLite `LIKE` / PG `ILIKE`,通配符参数化转义)。

**新模块 `fuse.py`**

- `rrf_fuse()`:RRF 名次融合(k=60);去重键 `(doc_id, page|anchor|chunk_id)`;
  **每键只计跨引擎最佳名次**——kb-test v4.4 教训:按块累加票数会让语义路"弱而多的块"
  压过词面路强命中;同分按引擎传入顺序稳定排序(vector 优先)。

**检索管线(`retrieve.py`)**:向量 + 词面两路并行召回(同一 executor 块内顺序执行)→ RRF 融合
→ rerank(作用于融合后列表)→ 图谱占槽(阶段 4 改)→ 组装;词面路异常仅降级该路并记 warning。

---

## 4. 阶段 3:页索引树——第三条检索路(`eedb4f44`)

**新模块 `tree.py`**:从锚点产物零 LLM 建树——`§2.1` 编号路径直接推层级与父子;
无编号标题/`¶N` 段落/页锚平铺为叶子;空正文父节点聚合后代正文(≤1500 字符);
文首标题取正文首行截断作节点标题。

**新模块 `page_index.py`**(存储 + 检索,双驱动)

- 存储:SQLite 复用 `index.sqlite` 新表 `page_nodes`(与 chunks 同库同事务);PG 新表
  `public.knowledge_page_nodes`;`replace_doc_nodes` 单事务 DELETE+INSERT,失败保留旧树;
- `search_keyword()`:节点级打分(标题/锚点 3 倍权重 + 正文覆盖率 + 0.30 拒识);
- `search_llm()`:可选——节点目录交小模型选节点(JSON 数组输出),不可解析/模型故障自动降级 keyword;
- 实例级小模型设置:`knowledge_pageindex_llm_provider_id` / `knowledge_pageindex_llm_model`
  (建议便宜小参数对话模型),`get/set_pageindex_llm_settings` 校验就绪;
- `node_at(doc_id, position)`:供图谱节点级引用反查(阶段 4)。

**管线接入**

- `jobs.py`:索引成功后同顺序写树;树失败**不阻断文档**(记 warning,该文档树路为空);
- `retrieve.py`:三路 RRF(向量/词面/树);
- **事实类置顶**(`factroute.py`):双语正则(`第N页/章/条`、`第几页`、`Page N`、`how many times` 等)
  命中且树路有结果时,树路结果置顶 ≤2;开关 `knowledge_fact_boost`(默认开);
- 选节点 prompt 双语:`knowledge.pageindex.llm_prompt`。

---

## 5. 阶段 4:图谱节点级抽取 + 第四路 + 计数工具(`5a4dbaa0`)

**图谱改造**

- 抽取单位从 chunk 改为**页索引树节点**(标题 + 正文前缀 ≤300 字符)——节点数远小于 chunk 数,
  LLM 抽取调用降一个量级;无树文档回退 chunk 粒度;
- `graph_store` 文档状态表新增 `extract_unit` 列(chunk/node,幂等加列);启动恢复时对
  「已有树但图谱还是 chunk 粒度」的文档**自动重抽收敛**,无树文档保持旧图谱继续服务;
- 图路从「占槽补位」改为 **RRF 第四路**(配额 `k/2`);`GraphExpansion.node_docs` 区分
  节点/块两种引用语义,引用文本按对应来源拉取;facts 关系摘要块保留;
- **LLM 实体链接**(高级模式):`llm_query_entities()` 先经小模型从问题抽实体名(带 LRU 缓存),
  再进子串链接——缓解「换个说法图不触发」;失败回退原始子串匹配;prompt 双语
  `knowledge.graph.llm_link_prompt`。

**新工具 `count_occurrences`(`tools.py`)**

- 全文精确计数:树节点无重叠覆盖文档,`str.count` 逐节点精确统计,返回
  `{term, total, documents[{filename, total, sections[{anchor, title, count, excerpt}]}]}`;
  计数由代码完成,**总数不可能被模型虚构**;
- 无树文档按 chunk 近似计数并在 payload 标记 `approximate: true`;
- 工具名双语(`tools.count_occurrences`,dashboard 镜像同步);hint 中间件在未挂载
  知识库时同时隐藏 `search_knowledge` 与 `count_occurrences`。

---

## 6. 一般 / 高级检索双模式(`dafc4f98`)

> **修订(2026-11-28 晚)**:应用户要求,检索模式已从「库级设置」改为「**使用时选择**」——
> 模式不再在知识库编辑表单中设置(前端表单字段已删),而是在聊天输入框的知识库选择器中,
> 每个候选知识库一个「一般 / 高级」切换,随对话轮次生效。数据流:选择器 →
> 轮次 payload `knowledge_base_modes`(per-KB)→ turn meta → `configurable` →
> `search_knowledge` 工具 → `retrieve_context(knowledge_base_modes=…)`;
> 检索管线按轮次内的模式判定,**不再读取** `knowledge_bases.retrieval_mode` 列
> (列与 API 字段保留仅作兼容,已成为无效字段)。选择器偏好按专家存 localStorage
> (`octop:chat-kb-modes:<agentId>`);cron/团队/内部 MCP 等无模式入口一律按 basic 执行。

**存储**:迁移 `027_kb_retrieval_mode`(sqlite/pg 成对)——`knowledge_bases.retrieval_mode
TEXT NOT NULL DEFAULT 'basic'`;SQLite 侧经 `migrate.py::_ensure_knowledge_retrieval_mode_schema`
幂等加列;schema 版本断言更新为 27。

| 模式 | 检索路 | 查询期模型 | 适用 |
|------|--------|-----------|------|
| **basic 一般**(默认) | 向量 + 词面 + 关键词树 | 零调用 | 日常问答,消耗最低 |
| **advanced 高级** | 同上 + 图谱第四路 | 小模型选节点 + 图谱实体链接 | 定位精度优先,接受更高消耗 |

- 高级模式依赖实例配置的小模型(`knowledge_pageindex_llm_*`,经 `PUT /knowledge-bases/feature`
  的 `pageindex_llm_provider_id/model` 写入,capability 返回 `pageindex_llm` 状态);
  **未配置小模型时高级模式自动退化为一般检索**,不会报错;
- 模式是**库级属性**:`POST /knowledge-bases` 与 `PATCH /{kb_id}` 接受
  `retrieval_mode: Literal["basic","advanced"]`;检索时按库分别生效(混合选择时逐库判断);
- 前端:知识库创建/编辑抽屉新增「检索模式」Select(双语 tooltip 说明能力与消耗差异);
  实例设置抽屉新增「高级检索小模型」配置区(复用 graph-options 的 provider/model 数据);
- `KnowledgeBaseRow` 增加 `retrieval_mode` 字段(旧库缺列回退 basic)。

---

## 7. 扫描件 PDF 逐页 OCR + Qwen 接入(`3c9c1c71`)

**逐页 API 重构(`ocr.py`)**

- `_image_inputs` 产出 `(页码, 图像字节, media_type)`:PDF 经 pymupdf 逐页栅格化(1 起),
  图片文件页码为 `None`;新增 `OcrPageText`/`OcrPagesExtractor` 协议与
  `optional_ocr_page_extractor()`,本地(RapidOCR)/远程(视觉模型)两后端各实现
  `extract_pages`;原整文件接口保留为逐页结果的拼接(**预览路径行为不变**)。

**扫描件逐页回退(`parse.py::_pdf_pages`)**

- PDF 所有页都无文字层 → 逐页 OCR,产出 `Page(no=N, anchor=None)`;空页/拒答页跳过;
  引用可定位「第N页」;有文字层的 PDF **不触发** OCR;
- OCR 关闭时扫描件明确失败("no extractable text"),不再静默产出空文档。

**Qwen OCR 类模型接入**

- `is_vision_model` 增加 `ocr` 命名提示:`qwen-vl-ocr(-latest)`、`qwen*-ocr` 系列自动被识别
  为视觉模型,出现在「远程 OCR」后端选择(provider 体系,DashScope/OpenAI 兼容端点均可);
- **OCR 专用模型(model id 含 `ocr`)发送图像-only 消息**——qwen-vl-ocr 不支持自定义转录提示;
  通用视觉模型(qwen-vl-max、gpt-4o 等)仍带转录提示;
- 逐页拒答过滤(中英文"未收到图片/No image attached"类回复不入库)按页生效,部分可读的
  文档保留好页。

OCR 设置项不变:`knowledge_ocr_enabled / backend(onnx|remote) / model / provider_id`
(远程后端经 `PUT /feature` 的 `ocr_*` 字段配置)。

---

## 8. 文件清单

**新增(源码)**

| 文件 | 职责 |
|------|------|
| `infra/knowledge/lexicon.py` | 词面检索:取词/覆盖率/拒识/打分 |
| `infra/knowledge/fuse.py` | RRF 融合(每键最佳名次) |
| `infra/knowledge/tree.py` | 锚点建树(零 LLM) |
| `infra/knowledge/page_index.py` | 树存储双驱动 + keyword/LLM 检索 + 小模型设置 |
| `infra/knowledge/factroute.py` | 事实型查询识别(双语正则)+ 置顶开关 |
| `infra/db/migrations/027_kb_retrieval_mode.{sql,pg.sql}` | retrieval_mode 迁移 |

**新增(测试)**:`tests/unit/knowledge/{test_lexicon,test_fuse,test_tree,test_page_index,test_factroute}.py`

**修改(核心)**:`parse.py`、`chunk.py`、`index.py`、`pg_index.py`、`plane.py`、`jobs.py`、
`retrieve.py`、`citations.py`、`graph.py`、`graph_store.py`、`tools.py`、`hint.py`、`ocr.py`、
`service.py`、`model_flags.py`(vision 提示)、`db/repos/knowledge.py`、`db/migrate.py`、
`api/routers/knowledge_bases.py`、`i18n/{zh,en}.json`、`i18n/domains/tools.py`、
`dashboard/src/api/modules/knowledgeBases.ts`、`dashboard/src/pages/KnowledgeBases/index.tsx`、
`dashboard/src/locales/{zh,en}.json`。

---

## 9. 设置项速查(全部为实例级 settings 键)

| 键 | 说明 | 默认 |
|----|------|------|
| `knowledge_fact_boost` | 事实型查询置顶树路结果 | 开 |
| `knowledge_pageindex_llm_provider_id` / `_model` | 高级检索小模型(选节点/实体链接) | 空(高级退化 basic) |
| `knowledge_graph_llm_link`(未引入独立键) | 实体链接是否用 LLM 由「该库为 advanced + 小模型已配置」决定 | — |
| `knowledge_ocr_enabled / _backend / _model / _provider_id` | OCR 开关与后端(remote 选 qwen-vl-ocr 等) | 关 / onnx |

## 10. 测试与验证

- **单元/集成**:`tests/unit/knowledge` 全量 + i18n parity + db 迁移 + API + gateway +
  agent_manager + `tests/integration/test_knowledge_bases_api.py` → **577 passed, 2 skipped**
  (PG 专属用例本机跳过);新增约 90 个用例;
- **类型与风格**:`mypy --strict src/octop` 无错误;`ruff check/format` 全绿;
- **前端**:`npx tsc -b` 无错误;生产构建成功(PWA 产物正常);
- **端到端 mock**(`kb_mock_e2e.py`,仓库根目录,未提交,`uv run python kb_mock_e2e.py` 可复跑):
  **33 项断言全过**——mock 嵌入(确定性哈希向量)+ mock 图谱抽取器 + mock qwen-vl-ocr,
  走真实解析/分块/索引/树/融合/计数管线:
  1. 锚点与树产物(md/docx/pptx/csv 各格式);
  2. 图谱节点级抽取与引用;
  3. 检索五场景:语义+词面锚点引用、精确编号(纯词面)、PPTX 页码事实置顶、docx 标题树路、
     图谱第四路关系块;
  4. `count_occurrences` 精确计数(total=4 按锚点分布、术语不存在返回 0);
  5. 扫描件 PDF + Qwen:图像-only 消息、逐页调用、拒答页丢弃、第1/3页锚点落库、
     「第1页」引用、OCR 关闭时明确失败。

分支上另有 **12 个存量失败测试**(`tests/unit/db`、`test_system_archive`、`test_logging`、
`test_group_access` 等,多为 schema 版本断言滞后于 026),**与本次改动无关**——已用
`git stash` 对照验证;知识库相关测试不含它们。

## 11. 升级指引(存量实例)

1. **schema**:启动自动迁移到 v27(knowledge_bases.retrieval_mode,默认 basic),无手工步骤;
2. **锚点与树**:存量 chunks 无锚点,行为零变化;在知识库设置执行一次**「重建全部索引」**
   即可产生锚点并写树;
3. **图谱**:重建索引后,下次启动服务会自动把「已有树」文档的 chunk 粒度图谱按节点级重抽
   (无树文档保持旧图谱);也可手动重建;
4. **高级检索**:在知识库设置里先配置「高级检索小模型」(建议便宜小参数模型),然后在聊天
   输入框的知识库选择器里把对应库切到「高级」(见 §6 修订);
5. **扫描件**:确保 OCR 已启用(remote 后端选 Qwen OCR 类模型,如 `qwen-vl-ocr`;本地后端
   需安装 `knowledge-ocr` extra 提供 rapidocr/pymupdf),重新索引对应文档。

## 12. 后续追加改动(2026-11-28/29)

### 12.1 头像下拉菜单去上游化(`da904a82`)

移除「帮助与反馈」(octop.cloud)与「项目地址」(github.com/TencentCloud/Octop)两个
菜单项及其孤儿图标导入与双语文案;其余菜单项不变。

### 12.2 检索模式改为使用时选择(`2c4c48e9`)

见 §6 顶部修订注记。要点:聊天知识库选择器每个候选库一个「一般/高级」切换,偏好按专家存
localStorage(`octop:chat-kb-modes:<agentId>`),随轮次 payload `knowledge_base_modes`
透传至 `retrieve_context`;检索管线不再读取库级 `retrieval_mode` 列;KB 表单字段已删;
cron/团队/内部 MCP 等无模式入口一律按 basic。

### 12.3 「谁可以使用」全部支持「本部门」(`f5057df6`、`c08f0d60`)

与知识库同规则的部门共享覆盖全部 10 处选择器:知识库、技能包、连接器、桥接(创建/编辑)、
专家(编辑/托管/从专家创建/从 SkillHub 安装)、模型、存储后端(管理端)、插件(管理端)。

- 公共 helper `api/common/visibility.py::resolve_department_visibility`:
  department → 资源所有者(管理端资源为操作管理员)的角色同步组,按 groups 持久化;
  知识库/技能包路由的原有拷贝收敛为引用;
- 前端:各页 Gate/Fields/FormItem/Collapse 开启 `allowDepartment`;编辑回显把
  「指定分组且恰为本人角色同步组」显示为本部门;`SharedVisibilityMode`/`isSharedVisibility`
  过滤移除,相关 API 类型放宽;department 显示条件不再要求 allowOwner(支持无 owner
  的管理端资源);
- 「本部门」仅对有角色同步组(部门)的账号显示;权限判定复用现有 groups 机制。

### 12.4 存储后端可见性补齐「本部门/仅所有者」(`b75b3422`)

c08f0d60 漏交的 Python 端:存储后端创建/更新入口的 `visibility` 放宽为
`all/groups/owner/department`,接入 `resolve_department_visibility`
(`owner_user_id` 取当前操作用户),与知识库/技能包同规则。

### 12.5 登录页精简重设计与资产瘦身(`6e374093`)

- 登录页改版:样式抽离至新建 `Login.module.less`,新增 `login-bg.jpg` 背景图;
  忘记密码弹窗、滑块验证码、passkey 测试同步调整;
- 四张吉祥物图片压缩(约 2.3MB → 0.5MB),显著减小首屏加载;
- `.gitignore` 忽略本地 `.octop-data/` 快照目录(含真实密钥,`8a3a4931`)。

### 12.6 聊天页界测定制(`639ab117`)

- **移除欢迎页「快速开始」卡片**:删 `WelcomeQuickCards.tsx` 与
  `useWelcomeQuickCardsLayout.ts`,`WelcomeScreen` 只保留吉祥物/问候/技能工坊;
  语言包删 `promptSectionTitle`/`showMore`/`showLess`;
- **输入框对齐千问办公**:发送按钮改圆形,激活态黑蓝 `#1e3a8a`(hover `#172554`)、
  图标 ArrowUp、未激活淡黑蓝;工具按钮去边框去底色;按钮行去分隔线;聚焦光晕减弱;
- **折叠体系迁移与双箭头化**:历史侧栏折叠按钮从栏边缘垂直居中移至对话区标题栏
  左上角(`chatRailFoldBtn`,与右上角侧栏开关平齐,边缘保留分隔线与拖拽);
  全部折叠图标统一 `ChevronsLeft/Right`,方向随收合状态翻转(RailEdgeControl 按
  面板侧镜像;含品牌行 navFold、技能文件树收起/展开一对);hover 阴影沿用原
  边缘按钮的 `0 2px 8px` 12% 效果。

### 12.7 输入框加号菜单千问化(`0ebda2aa`)

聊天输入框「+」弹层对齐千问办公桌面端(样式取自 qwenwork.cn 真实 CSS:容器 240px/20px
圆角/白底 `qw-bg-popover-normal`、文字 `#000000eb`、悬停 `#0000000f`、打开时触发按钮
加号旋转 45° 呈 ×)。涉及 `ChatInputActionsRow.tsx`、`chatInputPickers.partial.less`、
`chatThemeOverrides.partial.less` 三个文件:

- **去双框(关键修复)**:`App.tsx` 全局 `prefixCls="octop"`,弹层外壳类名是
  `.octop-popover-*`,而 `.plusMenuPopover` 里旧 `.ant-popover-*` 规则从未匹配——外壳
  一直保留 antd 默认白底与 12px 内边距,与内部菜单卡套成「两个框」。按
  `contextUsagePopover` 惯例补齐 `.octop-*`/`.ant-*` 双选择器(外壳 padding 0、背景
  透明、无阴影)后,弹层只渲染一张菜单卡片;
- **容器对齐千问**:弹层容器(菜单卡与二级面板卡)圆角 12→20px、阴影加深;
  `plusFlyoutMenu` 固定 240px 宽(千问 `!w-60`);
- **菜单项中性化**:40px→36px 高、内边距改 10px、圆角 10px 悬停浅灰;文字 13px 灰调
  改 14px 主色(`#000000eb` 同调);悬停/选中弃品牌蓝改中性灰(选中 6% 主色叠加 +
  500 字重);meta(当前值/箭头)降为三号色;
- **错峰入场动画**:菜单项按 `qwenPlusItemIn` 淡入上移,25ms 起每项递进 22ms(对齐
  千问 `qw-menu-item-enter`);Popover 加 `destroyTooltipOnHide` 使每次打开重放;
- **打开态触发按钮**:新增 `secondaryBtnPlusOpen`——弹层打开时「+」图标旋转 45° 变
  ×、ink 加深(0.18s 过渡),对齐千问 `reference-attachment-trigger[data-state=open]`。

保留原有交互:点菜单项后主菜单保留、二级面板(专家/模型等)从右侧滑出;移动端仍是
原地面板 + 「‹ 返回」。验证:`npx tsc -b`、组件测试 19 例全绿,生产构建 + 浏览器
实测(菜单/面板渲染、外框消除、动画与打开态)。

### 12.8 侧栏专家选择器与文案定制(`3acf8a52`)

**侧栏专家选择器化**:聊天历史侧栏(与左侧栏内嵌记录窗格)的「创建专家/创建团队」
按钮升级为专家选择器——初始显示「请选择专家/请选择团队」;下拉列出用户自建的
专家/团队(`matchesChatNavScope` + `isOwnedExpert` 过滤),每项左侧带头像
(ExpertIcon),选中项高亮;「新建」固定末行(空列表时为唯一行),点击仍打开右侧
新建抽屉(专家=从「通用专家」新建,团队=创建专家团队)。触发框选中后显示
头像 + 专家名,名称超 5 个字取前 5 字加省略号(`truncateAgentName`,悬停看全名);
触发框去加号,文案居左、下拉箭头靠右并与边框留 1.5 字符。

**列表随选中收敛**:未选择时侧栏列表区不渲染任何内容;选中后仅显示该专家/团队
的会话历史(按 tab 独立记忆选中态),不再显示任何专家行。会话行完整保留
置顶/分叉/重命名/删除/共享操作,历史超长可「展开更多」。随列表收敛移除全部
死代码:专家卡片(Active/Inactive)、隐藏专家分组、排序入口、空态引导,以及
`unreadyExperts`/`onFetchAllSessions`/`onAgentSelect`/`onNewChat` 属性链
(SessionList 重写约 -500 行;MinimalAgentSessionNav 删文件夹树与折叠持久化,
保留按专家预载 + 展开更多供选中视图使用)。新组件 `ChatNavCreateDropdown`,
测试重写为选择器行为用例(`SessionList.navScope.test.tsx`、
`ChatNavCreateDropdown.test.tsx`,删 `ChatNavCreateButton`/emptyAgents 旧用例)。

**导航分割线去折叠钮**:全局导航右侧分割线上的 « 折叠按钮及其折叠功能移除
(MainLayout 的 `RailEdgeControl` 常置 `showToggle={false}`,仅保留分隔线;
`RailEdgeControl.expanded` 改为可选)。侧栏顶部的收起按钮仍可折叠。

**用户管理文案部门化**(zh.json):`colRoleName` 角色名称→部门(用户表列头)、
`formUserRole` 角色→部门(建/编用户抽屉字段)、`createSectionAccess`
角色与权限→权限(抽屉分组标题)。

验证:`npx tsc -b` 无错误;后端 i18n 校验 86 例全过;前端全量测试 1901 passed
(53 例失败均为与本次改动无关的存量/环境性失败,Chat 目录 35 例已用基线对照
确认);浏览器实测走通 选择器初始态→下拉头像列表→选中→仅显示该专家历史→
团队同构→分割线无折叠钮 全流程。

### 12.9 聊天页界面继续微调(`289e3570`)

**选择器箭头与专家名**:触发框下拉箭头由「距右边框 1.5 字符」改为 **0.7 字符**
(容器右内边距 10px→0.7em,箭头外边距清零);触发框删除加号后遗留的
「名称悬浮居中」(space-between)改为**紧跟头像**——名字 `margin-right:auto`
锚左、与头像间距 0.7 字符(补偿容器 gap 6px 与头像 -2px 边距),箭头保持贴右;
`truncateAgentName` 由「5 个字符」改为「**12 个可见字符**」截断,空格
(如「·」两侧)不占预算,不超 12 字显示全名(如「小青 · 日常助理」全显,
「政务智能体办公助手平台专家」→「政务智能体办公助手平台专…」)。

**标题栏去气泡图**:对话名前的聊天气泡图标(`SessionChannelIcon`)从聊天
标题栏移除,对话名左移至图标原左边缘(连带清理孤儿样式与 import;IM 渠道
图标一并去除)。

**侧栏两处中线对齐**(rail 布局):①底部搜索框垂直中线与左侧用户行中线对齐
(`.sessionList` 底内边距 10px→16px);②「专家/团队」切换行 + 选择专家框整块
的垂直中线与右侧聊天标题栏下边线对齐(rail 顶部内边距 12px→22px;标题栏高
58px,块中线 58px 对齐)。DOM 实测:块中线 58=标题栏下边 58;搜索框中线
896=用户行中线 896。

验证:选择器单测 9/9 通过(含 12 字截断新用例);`npm run build`(含 tsc)通过;
浏览器 DOM 测量复核上述全部数值。

### 12.10 顶部导航折叠图标左对齐(`66106b87`)

侧栏顶部「收起导航栏」折叠按钮(navFold)原贴 brandRow 右缘,与下方「收起对话
历史」按钮(chatRailExpandBtn,行内缩进更深)左边缘相差 14px。navFold 加
`margin-right: 14px`(补偿 brandRow 4px 与导航行 6px+一级缩进的差值),两图标
左边缘对齐。DOM 实测:两按钮 x 均 174,偏差 <0.5px。

### 12.11 「部门可见」开放给所有角色(`52484715`)

12.3/12.4 的「本部门」此前仅对自定义角色账号显示:内置 admin/user 角色不投影部门
分组,`audience.my_sync_group_id` 为空,前端隐藏该选项(管理员账号因此看不到)。
本改动让**所有角色(含内置)都投影部门分组**,任何账号在全部「谁可以使用」处都能
看到并使用「部门可见」:

- `infra/users/role_groups.py`:移除内置角色排除;懒投影首次建组时,把该角色全部
  存量用户回填为成员(`user_group_member`,repo upsert 幂等);`sync_user_membership`
  随角色变更同步内置角色成员;`resolve_department_group` 不再对内置角色报 400
  (仅角色不存在/分组被停用时仍 400);`disable_role_group` 保留内置守卫(内置角色不可删);
- `infra/db/repos/users.py` 新增 `user_ids_by_role()` 只读查询供回填;
- `GET /user-groups/audience` 对内置角色返回 `my_sync_group_id`,前端组件无需改动
  即显示第 4 个选项;文案「本部门」→「部门可见」(en "Department"),专家/技能包/
  连接器三处 visibilityHint 末尾补充「部门可见:与你同部门(相同角色)的用户可以使用。」;
- 权限判定复用 groups 机制,语义不变:部门可见 = 与资源所有者同角色(部门)的用户
  可以使用。快照库实测:首次调用投影出「管理员」「用户」两组,成员回填正确
  (admin→管理员、test2→教务处),原有「教务处」分组与成员不受影响;
- 测试:role_groups 用例按新语义更新并新增内置投影/回填用例;audience 集成测试
  按新响应(含 `my_sync_group_id`、同步组计入 `group_count`)更新。

### 12.12 专家页移除「添加云端专家」「新建托管专家」入口(`464c0d61`)

「我的专家」卡片工具栏的「添加云端专家」「新建托管专家 BETA」两按钮移除;空状态
引导页的 `extraAction`(云端专家)与 `moreActions`(托管专家)同步移除。清理随之
失效的 `openCloudCollab`/`canAddCloudExpert`/`managedOpen` 状态、`ManagedDrawer`
渲染块及 `useNavigate`/`useCurrentUser`/`navAllowed`/`BetaBadge`/`Cloudy`/`Cable`
等孤儿导入;`ManagedDrawer.tsx` 组件文件保留未引用,便于后续恢复。locale 文案键
未删(无渲染引用,无害)。

### 12.13 专家页副标题文案(`40e5980c`)

pageShell.experts.subtitle:「创建与管理你的 AI 专家,也可从模板一键新建」→
「创建与管理我的 AI 专家,也可从专家市场中选择模板,一键新建」(en 同步改写)。

### 12.14 专家页工具栏移除计数与位置筛选(`370c7464`)

「我的专家」「我的团队」工具栏左侧的「共 N 个专家」计数与「全部/本地/云端/共享」
筛选(Segmented)一并移除;`locationFilter` 改为常量 `all` 并删除
`ResourceAudienceFilter` 控件引用。表格视图分页器的「共 N 个专家」(showTotal)保留。

### 12.15 专家页工具栏三处调整(`79b1b259`)

「卡片/表格」视图切换从工具栏右侧移到左侧新 gridToolbarLeft,与专家卡片左边缘
对齐;移除「从专家市场新建」按钮(`experts.addFromMarket`,locale 键保留);
「发现专家」页签更名「专家广场」(en "Expert plaza")。空状态引导页的
「前往专家市场」(goToMarket)保留。

### 12.16 知识库列表头部参照独立知识库服务改造(`1740e811`)

/ knowledge-bases 列表头部对齐 kb-octop-1130(8100)的样式:原「知识库」标题行与
「创建知识库」主按钮行合并为一行——左侧「卡片/列表」图标 Segmented
(baseViewMode,localStorage `octop:knowledge-bases:base-view` 持久化),右侧
图标式创建/刷新按钮(新增 `listActionsEnd`/`listActionIconBtn` 样式)。列表体按
baseViewMode 分支:紧凑模式(头像+名称)/ 原有卡片行(头像+名称+共享徽章+ID+
操作菜单)。未移植 8100 的组织标签/共享管理门控(独立服务专属概念)。
新增 locale 键 `knowledgeBases.baseViewList`。

### 12.17 技能页专家栏改造:下拉选专家 + 页签右置(`fe0d688f`)

个性化 / 技能页专家栏从「横排 chips」改为对话页同款下拉触发按钮(头像+名称+
caret,菜单按组列出专家);「已安装技能 / 内置技能 / 技能市场 / 技能包」四个页签
从面板内提升到专家栏右侧(仅技能页生效,其余个性化页保持原 chips)。实现:
`AgentSelector` 新增 `dropdown` 变体;`PageShell` 新增 `agentBarContent` 插槽;
`SkillsTabs` 新增受控模式并导出 `buildSkillsTabs`(权限过滤逻辑共用),页签状态
提升至个性化页。技能抽屉(SkillCatalogDrawer)等原有使用方不受影响。

### 12.18 知识库列表图标按钮阴影化(`33af8af0`)

知识库列表头部的「创建知识库/刷新」图标按钮去掉 outlined 外框,改用对话页
sidebarToggleBtn 同款悬浮阴影(`0 2px 10px rgba(0,0,0,0.12)`)+ 8px 圆角矩形
(对话页原样式为圆形)。

### 12.19 技能分享:参照专家「用户分享」实现技能发布广场(`f26b71e4`)

用户自建技能可发布到实例内广场,所有登录用户可见并可一键安装到自己的专家
(发布即全员可见,与专家「用户分享」一致):

- 迁移 028(双方言)新表 `published_skills`(slug 唯一索引;source_agent_id +
  source_skill_slug 标识来源);技能文件快照存 `control_files` 表新命名空间
  `published_skill`(`snapshot_store` 函数参数化 namespace,专家调用点不变);
- 服务层 `infra/skills/published_skill_share.py`:publish(收集
  `skills/<slug>/` 全部文件→快照→建行;同源重复发布 409
  `PUBLISHED_SKILL_ALREADY_EXISTS`;slug 由名称 slugify 自动 -2/-3)/
  refresh(creator-or-admin + 源 agent owner 校验)/unpublish(creator-or-admin,
  不影响已安装副本)/install(materialize→`commit_skill_install` 写入目标专家
  工作区,同名默认 409、overwrite 覆盖);
- skills 路由五端点:`POST /agents/{aid}/skills/{name}/publish`、
  `GET /skills/published`、`POST /skills/published/{id}/install`(body
  `{target_agent_id, overwrite}`)、`POST …/refresh`、`DELETE …/{id}`;
  `GET /agents/{aid}/skills` 对 workspace 技能附 `published_skill_id`;
- 前端:「技能市场」页签新增来源切换「SkillHub 市场 / 用户分享」(仅 agent
  目标显示);用户分享区为 `PublishedSkillCard` 卡片(名称+描述+来自 xxx+安装),
  安装进当前专家,同名时确认覆盖;自建技能卡片新增发布按钮(未发布一键发布,
  已发布显示高亮上传钮,下拉刷新快照/下架);
- 测试:repo 单测 + HTTP 集成测试 10 例;`test_db_pool`/`test_repo_knowledge`
  版本断言 27→28。

### 12.20 用户权限:部门管理员矩阵与用户管理收口,邀请下线(`2db9df34`)

三类派生身份(不新增存储、无迁移):**系统管理员**(`role=admin`,绕过一切权限)、
**部门管理员**(自定义部门角色 + `users` 权限)、**普通用户**(其余全部):

- 创建矩阵:管理员只能创建**系统管理员**(admin 角色)或**部门管理员**(任选部门,
  后端强制注入 `users` 权限,请求体权限/策略被忽略);禁建内置 user 角色账户
  (patch 改派同禁);部门管理员仅能创建**本部门**普通用户(role 锁死,权限=
  部门模板剥离用户管理家族 `users/user_roles/user_groups`);
- 管理收口:`list/get` 按部门过滤;部门管理员对本部门用户仅可 **停用启用/
  重置密码/解锁登录**;**删除、MFA 重置、资料与头像编辑为管理员专属**;任何
  非管理员不可操作 admin 角色账户(此前部门管理员可重置内置 admin 密码直接
  接管实例,已堵);batch 批量端点按操作类型套用同一矩阵;
- 邀请用户下线:invites admin CRUD 路由删除(app 挂载移除),公开
  validate/redeem 保留(存量邀请为 0,自然失效);前端邀请入口/抽屉删除,
  invites api 模块仅留公开端点;
- 前端 Admin/Users:新建用户对话框按操作者变形(管理员「系统管理员/部门管理
  员」两模式;部门管理员部门锁死、无权限树);权限树与资源策略区隐藏;批量条
  与表格/卡片操作按身份门控(部门管理员只剩重置密码/停用启用/解锁);部门列
  显示派生身份标签(系统管理员/部门管理员/成员);部门下拉按内置 id 过滤
  (修复自定义角色丢失——后端 `system_role` 是 admin/user 二元标记,自定义
  角色也是 "user",不能用它过滤);去掉「专家模板」选择器(创建默认专家固定
  通用助手)与「已改写」漂移标签;
- 测试:`tests/support/auth.py` 两跳建户助手(部门角色→管理员→成员,脚手架
  管理员事后停用);新增权限矩阵集成测试 15 例(`test_user_permission_matrix`:
  跨部门 403/碰 admin 账户 403/部门管理员再造管理者 403/邀请路由已移除等);
  受影响既有测试适配(test_users_api/user_roles/invites/admin_providers/
  providers/envs/captcha/workspace/e2e_golden_path/auth_ldap)。

### 12.21 技能页专家栏页签:紧随下拉、等高居中、去墨条线(`04d88fe8`)

- 四个技能页签从最右贴边改为**紧随专家下拉**,与 30px 下拉**等高且垂直居中**
  (文字中线重合),隐藏激活页签底部墨条线;
- 根因修复:本 fork antd 前缀为 `octop-`,旧 `.ant-tabs` 选择器全部无效;真实
  病根是 AgentSelector 容器 `width:100%` 吸光 flex 空间把页签挤压溢出(触发
  折叠 more 菜单);`flex:none` + wrap `width:auto` + content-holder 隐藏 +
  四段类名压过 css-in-js 同权重规则(ink-bar 需 `!important`,同权重胜负随
  注入时机漂移);「专家」标签删除(showLabel=false,仅技能页)。

### 12.22 自动化页选择专家改下拉(`04d88fe8`)

`/tasks` 两处 PageShell 传入 `agentBarContent={<AgentSelector variant="dropdown"
showLabel={false} />}`,由 chip 条+「专家」标签改为个性化页同款下拉;`/acp`
未动。

### 12.23 技能包侧栏头部参照知识库(`04d88fe8`)

删除「技能包」标题行与红色主按钮行,合并为一行右上角 `listActionsEnd` 两个
`listActionIconBtn`(**+ 创建技能包** / **⾙ 技能市场**,32×32 悬浮阴影圆角,
与知识库页同款);未加卡片/列表切换(技能包侧栏仅单一列表形态)。

### 12.24 知识库侧栏左右同色(补回)(`04d88fe8`)

`.baseList` 与 `.splitDivider` 背景改 `--fn-bg-primary`(与右侧内容区同色,
拖动把手保留细线);该修复曾随远端合并丢失,本次补回。

### 12.25 聊天「选择专家」按场景持久化(`7643d98e`)

新增共享 hook `usePickedByScope`(localStorage
`octop:chat:picked-agent-by-scope`,按 experts/teams 场景分别记忆所选专家,
损坏数据安全回退),替换 SessionList 与 MinimalAgentSessionNav 两份重复
useState;刷新后恢复上次选择,无记录/已删专家回退占位符(记忆按浏览器独立);
navScope 测试补 localStorage 清理隔离。

### 12.26 知识库列表卡片/图标对齐校级知识库(`205391ac`)

参考校级知识库实例统一列表观感:

- 名称行:去 ID 复制芯片与「···」更多菜单,改行内幽灵按钮
  加入对话(MessageSquarePlus)/编辑(Pencil)/删除(Trash2,hover 红),
  按钮默认隐藏、悬浮/选中行显示(窄侧栏不溢出);可见性沿用原菜单条件;
- 文档数由 Tag「N 个文档」改纯数字(悬浮含完整文案);
- 头部创建/刷新按钮:阴影圆钮改幽灵样式(28×28 透明底 tertiary 色,
  16px 细线图标 stroke 1.8),刷新中图标旋转;
- 「已共享」徽章在列表行内收成纯图标(悬浮含完整提示)。

### 12.27 知识库折叠改工具栏按钮、去分隔线、侧栏边框(`205391ac`)

- 折叠按钮移到文档工具栏最左(面包屑前):28×28 幽灵细线钮
  ChevronsLeft/Right,aria-expanded 状态;移除分隔条上的旧折叠小钮;
- 分隔线与拖拽调宽整体移除,侧栏宽度固定为存储值(默认 280);
- 面包屑去 signpost 图标;侧栏加与文档区同款边框
  (1px border-secondary + radius-lg + bg-container)。

### 12.28 技能市场工具栏改造:`362d1ebb`

- SkillHub 外链(skillhub.tencent.com)删除;「刷新」去文字改图标按钮;
- 来源切换 Segmented(SkillHub 市场/用户分享)改单按钮制:默认市场,
  点「用户分享」**就地切换**下方列表(不再整页跳出),激活态品牌色高亮,
  再点返回市场;分享态隐藏排序按钮,刷新按当前视图分发;
- 排行四页签(为你推荐/近期飙升/下载热榜/最近上新)删除,改为刷新左侧
  **排序切换按钮**(细线图标 + 文字「按时间/按安装量」),在最近上新与
  下载热榜两路现成数据间切换;搜索结果保持服务端排序。

### 12.29 个性化技能页:创建/导入上移专家行、页签改名(`362d1ebb`)

- 「创建技能」「导入技能」按钮从工具栏上移到专家行右侧(下拉之后),
  通过 window 事件桥触发已安装技能面板的创建抽屉/导入弹窗,
  任意子页签(技能市场/技能包)下均可点;
- 页签「已安装技能」改名「我的技能」;
- 页签与专家下拉等高居中、去激活墨条线与整条基线、专家栏去底部分隔线;
- 页面标题固定「个性化」(分区由路径页签承担)。

### 12.30 任务页选择专家改下拉(`362d1ebb`)

`/tasks` 两处 PageShell 传 `agentBarContent={<AgentSelector
variant="dropdown" showLabel={false} />}`,由 chip 条改个性化页同款下拉。

### 12.31 个性化页去掉 MBTI 选项(`362d1ebb`)

路径页签与面板整体移除 MBTI(组件保留无入口);路径页签仅剩
技能/子智能体/工具/插件/记忆/通道。

### 12.32 通道页去掉 MQTT 卡片与「更多通道」(`752fc11a`)

`CHANNEL_KEYS` 移除 telegram/discord/mqtt:可见通道收敛为
微信/QQ/企业微信/飞书/元宝/钉钉/小艺 7 个;「更多通道(N)」按钮随
隐藏列表清空自动消失;已配置的隐藏类通道不再显示。

### 12.33 技能包管理页深链与「我的技能」下拉添加(`92743329`)

- 深链 `?create=1`:进入页面直接打开创建技能包抽屉(个性化技能包页签
  加号按钮入口);`?select=<id>`:进入页面直接选中该包进入编辑;
- 编辑页工具栏新增「从我的技能添加」下拉:列出当前专家已安装的
  workspace 技能(排除内置与已在包内,选项 emoji+名称),选择后读取
  技能内容创建进包并刷新列表;
- 修正自动选中逻辑:深链待处理时跳过自动选中首个技能包。

### 12.34 个性化技能包页签:就地编辑/技能列表抽屉/卡片入口重构(`9d3ee711`)

个性化页「技能包」页签的卡片交互重构(此前卡片点击直接跳管理页):

- 页签头部加悬浮「+」按钮(右上角,与首行卡片顶边齐平),进入管理页
  创建流程(`?create=1`);挂载提示等 alert 移至**区域底部**
  (`alertsBottom` 贴底,`tabContent` min-height 撑满);
- 卡片本体点击不再开抽屉;页脚改为 [编辑][技能列表][复制技能]:
  - 编辑→管理页编辑技能包抽屉(`?edit=<id>`,编辑名称/描述/复制策略/
    允许下载;头像与共享可见性仍走管理页);
  - 技能列表→右侧详情抽屉(信息+技能列表+「我的技能」下拉);
- 详情抽屉「我的技能」下拉**始终显示**(选项为空即无可添加项,
  此前选项为空时整块隐藏被误认为缺失);
- `openDetail` 移除误判的 `detailRequestGate` 门控(isCurrent 误判致
  加载卡死),并修复 rebuild 事故损坏的 catch(错误被静默吞掉,
  抽屉留空壳);「查看详情」按钮移除(信息与技能列表合并于抽屉);
- 管理页深链支持 `create=1` / `select=<id>` / `edit=<id>` 三参数。

### 12.35 去掉「智能体协作」入口(`51fb9838`)

- 个性化 → 工具页移除「智能体协作」页签(`ToolsTabs` 收敛为
  内置工具/插件工具两页签,删除 `ACPPanel` 渲染、权限过滤与
  `.toolsTabsContentPadded` 样式);
- 左侧导航「控制」区移除「智能体协作」入口(沿用 bridge/connectors
  的隐藏口径:前端 `SIDEBAR_NAV_KEYS` 一并移除 `acp`,服务端
  `preferences.py` 保留该键以兼容历史布局);
- `/acp` 路由与页面保留,直连 URL 仍可用;专家编辑抽屉的
  「管理智能体协作」链接保留。

### 12.36 个性化专家栏统一:工具页签与子智能体工具栏上移(`51fb9838`)

参照技能页四个页签右置的布局(`fe0d688f`),把工具页与子智能体页
的顶部控件行统一提升到专家下拉同一行:

- 工具页:「内置工具 / 插件工具」`TabBar` 提升到专家栏;`ToolsTabs`
  支持受控模式(`activeTab`/`onTabChange`),专家抽屉非受控复用不变;
- 子智能体页:搜索框与「新增子智能体」按钮提升到专家栏;
  `SubagentManager` 新增 `hideToolbar`/`search`/`createRequestId`
  受控属性(内部工具栏隐藏,`useRef` 单调计数防切换专家误弹抽屉),
  切换专家自动清空搜索词;`SubagentCatalogDrawer` 复用不变;
- 样式:`agentBarSkills` 泛化为 `agentBarRow` 三页共用,新增
  `agentBarSearch`(30px 等高、窄屏可收缩)与主按钮 `:disabled` 样式。

### 12.37 登录页按设计稿重构(`51fb9838`)

按附件《页面未登录/页面已登录》双态设计稿全量重构(替代 `6e374093` 旧版):

- 全屏淡紫蓝城市科技背景(5760×2640 原图压缩为 159KB WebP),
  左上角「青」品牌标识 + AI办公助手/QINGSHAN AI,左侧政务主标题
  「青山经济信息化和科技创新局 / 政务智能体平台」+ 渐变分割线;
- 右侧 480px 半透明磨砂圆角卡片(`backdrop-filter`),居中
  「欢迎登录 / 请使用统一身份账号进入平台」;输入框/眼睛/滑块均用
  附件原切图(`dashboard/public/login/` 8 个素材);
- 双态:未填时按钮灰紫禁用(#958fa8),滑块拖到最右后轨道变浅绿
  (#eff6f1)+绿字「验证通过」+绿色拇指(#00d632),按钮激活深紫
  (#150033)「立即登录」;记住登录为深紫圆形勾选框(默认勾选);
- 新增 `login.brandName/brandEn/heroOrg/heroPlatform/welcomeTitle/
  welcomeSubtitle` 文案键(zh/en),`login.submit` 中文改「立即登录」;
- MFA 两步验证、LDAP 提示、本机账户入口、桌面自动登录等能力保留,
  测试锚点与 i18n 键名兼容;
- `SlideCaptcha` 拇指改用附件切图,轨道内边距 6px,测试契约不变。

### 12.38 品牌图更新与明暗命名修正(`51fb9838`)

- 按附件《图-1130》替换 9 个品牌资产:apple-touch-icon、favico.svg、
  logo_mark.svg、pwa-192/512、横竖版 logo(深色/浅色「青」字徽标);
- 附件的 dark/white 按背景主题命名,与代码按文字颜色命名的约定相反,
  已对调落位(浅色主题加载 `*_dark`=黑字/深紫字,暗色主题加载
  `*_white`=白字/浅紫字),避免浅底白字或深底黑字;
- 吉祥物图与现有一致;旧登录背景 `login-bg.jpg` 随新版登录页下线删除。

### 12.39 忘记密码弹窗精简(`51fb9838`)

- 正文统一为「请联系单位管理员或部门管理员在「用户管理」页面
  重置密码。」,移除 CLI 命令与 Linux/macOS/Windows/Docker 切换区;
- 弹窗宽度 520→400px,高度收紧至约 181px,「知道了」按钮统一深紫配色;
  `login.forgotPasswordHelp` 文案 zh/en 与单测同步更新。

### 12.40 移除 PWA 更新横幅 + Coxwork 品牌白标第一步(`51fb9838`)

- 移除全局 `PwaUpdatePrompt` 挂载(`App.tsx`),「新版本已就绪」横幅
  不再出现;Workbox `skipWaiting` 改为 `true`,新 Worker 后台静默
  激活(不强制刷新,下次刷新生效,不会卡旧缓存);
- Coxwork 白标(仅用户可见层,不动内部包名/env/协议):
  - 网页标题、`apple-mobile-web-app-title`、PWA manifest `name`/
    `short_name`、离线页文案 → Coxwork;
  - 前端 locales zh(102 处)/en(109 处)、后端 i18n zh(26 处)/
    en(29 处)品牌显示名替换;示例域名改 `coxwork.example.com`;
  - 刻意保留外部库(`octop-harness/gateway/memory/browser`)、
    `OctopBot` 渠道、`~/.octop` 与 `OCTOP_*` 环境变量、技能
    frontmatter `metadata.octop` 及既有 CLI 命令示例;
  - 吉祥物资产改名 `coxwork-mascot-*`(6 个文件)并同步引用;
    恢复码导出 `coxwork-recovery-codes.txt`、手机截图
    `coxwork-phone-*.png`;logo alt 与启动屏 alt 改 Coxwork;
  - OpenAPI 标题/简介「Coxwork API」,`bridge`/`agent-mcp` 标签描述
    同步;对应测试断言更新(`test_scalar`/`test_skills`);
  - CLI 别名:`[project.scripts]` 新增 `coxwork`,与 `octop` 并存。

## 13. 已知限制与后续方向

- 本地后端 `root_dir` 为非根目录时,**工作区必须位于该根目录之内**,否则专家每轮对话报
  「文件路径超出当前专家的存储根目录」(被拒的是专家自身系统文件 `.octop\_builtin_skills`,
  与 AI 访问什么文件无关;启动日志伴随 `workspace artifacts path ... outside backend root_dir`
  WARNING)。创建抽屉的「工作区目录」默认落在 `OCTOP_HOME/agents/` 下(根目录之外),
  选择非根存储根目录时需手动把工作区改到所选根内;
- 覆盖率拒识阈值(0.30)、RRF k(60)、树打分权重等参数沿用 kb-test 初值,建议用自有语料重调;
- 词面路 V1 为 LIKE 全表粗筛,单库 chunk 超数万且 p95 超预算时应启用 2-gram 倒排表(设计已预留);
- 本地 OCR/PDF 渲染依赖 `knowledge-ocr` extra(rapidocr/pymupdf);远程 OCR 仍需 pymupdf
  做 PDF 栅格化;
- 树浏览 UI、向量片段反查整页上下文等增强见 kb-1127.md §5.6/§6.6,本期未做;
- 「智能体协作」(ACP)仅从工具页页签与侧边栏隐藏,`/acp` 直连 URL、
  专家抽屉管理链接与后端 ACP 能力保留;技能 frontmatter 仍要求
  `metadata.octop` 命名空间(harness 契约),Coxwork 白标不涉及;
- Coxwork 白标为第一步(用户可见层);内部包名 `src/octop/`、
  `OCTOP_*` 环境变量、`X-Octop-*` 头、`~/.octop` 数据目录均未改动。

## 14. Patch 使用

```bash
# 全量补丁(基线 87999e0c → 51fb9838 工作区;--binary 生成,含图片资产,不含补丁文件自身)
git apply kb-modify.patch

# 或按提交逐个应用
git am *.patch   # 如使用 git format-patch 生成的系列补丁
```

补丁含源码与测试,不含 dashboard 构建产物;应用后请按 §10 自行跑 `make all` 与
`cd dashboard && npx tsc -b` 验证。
