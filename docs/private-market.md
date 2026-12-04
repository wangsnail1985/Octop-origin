# 专家市场与插件市场（内置，不联网）

本部署的市场**完全内置在仓库中**：运行时不再访问任何外部站点（包括 `octop.cloud`、`download.octop.cloud`），也不支持通过环境变量改指向远端目录。原先的 `OCTOP_PORTAL_ORIGIN`、`OCTOP_MARKET_REMOTE_ORIGIN` 已停用。

## 数据位置

| 内容 | 目录 |
|------|------|
| 专家目录（21 个：行政办公 / 文档处理 / 日常通用） | `src/octop/infra/market/local_experts.json` |
| 专家安装包（zip） | `src/octop/infra/market/packages/experts/<slug>.zip` |
| 专家图标 | `dashboard/public/experts/avatars/<slug>.<png|jpg>` |
| 插件目录（27 个） | `src/octop/infra/market/local_plugins.json` |
| 插件安装包（zip） | `src/octop/infra/market/packages/plugins/<id>-<version>.zip` |
| 插件图标 | `dashboard/public/market/plugins/<id>.<png|svg>` |

目录 JSON 的 `download_url` 是 `bundled:packages/...` 形式的占位值，安装时由 `octop.infra.market.source.bundled_archive()` 映射到本地文件；`icon_url` / `icon` 都是 `/experts/avatars/...`、`/market/plugins/...` 这样的本站路径。

## 增删市场内容

1. **新增专家**：把 `manifest.json` 为根、`id` 等于 slug 的 zip 放到 `packages/experts/<slug>.zip`；图标放到 `dashboard/public/experts/avatars/`；在 `local_experts.json` 的 `items` 追加一条（字段照现有条目，`scene` 取 `office` / `docs` / `general`）。
2. **新增插件**：把插件 zip 放到 `packages/plugins/<id>-<version>.zip`；图标放到 `dashboard/public/market/plugins/`；在 `local_plugins.json` 的 `items` 追加条目。
3. 修改后重启服务（目录有进程内缓存），并重新构建前端（新增图标需要进入 `src/octop/dashboard`）。

## 验证

- 目录接口：`GET /api/experts/hub`、`GET /api/plugins/market` 返回内置条目；
- 单元测试：`uv run pytest tests/unit/market tests/unit/test_bundled_plugins_layout.py -q`；
- 离线保证：测试用 socket 拦截断言市场读取不发起任何网络连接。

## 常见问题

| 现象 | 处理 |
|------|------|
| 市场为空或条目缺失 | 检查对应 JSON 与 `packages/` 下文件是否随版本部署，重启服务 |
| 安装提示 `has no bundled archive` | `packages/plugins/<id>-<version>.zip` 与目录 `version` 不一致或文件缺失 |
| 市场图标 404 | 重新执行前端构建，确认 `dashboard/public/` 下图标已进入 `src/octop/dashboard/` |

> 技能市场（SkillHub）是另一套上游，见 [技能市场](skill-market.md)；如需同样离线化，可按相同思路冻结目录与安装包。
