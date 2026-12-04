# 技能市场（内置，不联网）

本部署的技能市场**完全内置在仓库中**：运行时不再访问 Tencent SkillHub（`api.skillhub.cn`），也不支持通过环境变量改指向远端目录。原先的 `SKILL_MARKET_ORIGIN`、`SKILLSET_ORIGIN` 已停用。

## 数据位置

| 内容 | 目录 |
|------|------|
| 技能目录（100 个：行政办公 / 文档处理 / 日常通用） | `src/octop/infra/skills/market/local_skills.json` |
| 技能安装包（zip） | `src/octop/infra/skills/market/packages/<slug>.zip` |
| 技能图标 | `dashboard/public/skills/market/<slug>.<png|jpg>` |

目录条目字段：`slug`、`displayName`、`summary`、`description`、`version`、`category`、`scene`（`office` / `docs` / `general`）、`tags`、`downloads`、`updated_at`、`icon_url`（本站相对路径）、`package`（`bundled:packages/<slug>.zip`）、`size_bytes`、`sha256`、`labels`（`requires_api_key=false`、`pricing_type=free`）。

## 行为

- **搜索**：按名称、简介、标签、分类过滤，按下载量降序；
- **榜单**：`hot` / `featured` / `newest` / `recommended` / `trending` 由本地目录生成，`paid` 恒为空；
- **安装**：直接读取 `packages/<slug>.zip`，走既有的技能包校验（路径安全、大小上限、必须含根 `SKILL.md`），写入专家工作区或技能包；
- **图标**：目录里全部是本站路径（`/skills/market/…`），不引用外站图片。

## 增删技能

1. 把技能 zip 放到 `packages/<slug>.zip`；图标放到 `dashboard/public/skills/market/`。
2. 在 `local_skills.json` 的 `items` 中追加/删除条目（字段照现有条目填写，`package` 用 `bundled:packages/<slug>.zip`）。
3. 重启服务（目录有进程内缓存），并重新构建前端（新增图标需要进入 `src/octop/dashboard`）。

## 验证

- 单测：`uv run pytest tests/unit/skills/test_local_skill_market.py -q`（含 socket 拦截，断言不发起网络连接）；
- 接口：`GET /api/skills/hub/search?q=`、`GET /api/skills/hub/rankings?type=all`；
- 安装：在「个性化 → 技能 → 技能市场」选择任一技能点「安装」。

## 常见问题

| 现象 | 处理 |
|------|------|
| 市场为空 | 检查 `local_skills.json` 与 `packages/` 是否随版本部署，重启服务 |
| 安装 404 | 该 slug 的 zip 缺失或文件名不一致 |
| 图标 404 | 重新构建前端，确认图标已进入 `src/octop/dashboard/skills/market/` |
| 技能包页「从 SkillHub 导入」不见了 | 该入口依赖远端技能集目录，已随断网下线 |
