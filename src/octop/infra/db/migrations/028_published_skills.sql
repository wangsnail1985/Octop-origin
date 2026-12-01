-- Schema v28: user-published skill snapshots (「技能广场 · 用户分享」).
-- Mirrors published_experts: metadata row + file snapshot in control_files
-- (namespace "published_skill"). Publishing is instance-internal and makes
-- the skill visible to every signed-in user; install copies the files into
-- the installer's own agent workspace.

CREATE TABLE IF NOT EXISTS published_skills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  published_skill_id TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  source_agent_id TEXT,
  source_skill_slug TEXT NOT NULL DEFAULT '',
  icon_url TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_published_skills_slug
  ON published_skills(slug);
CREATE INDEX IF NOT EXISTS idx_published_skills_created_by
  ON published_skills(created_by);

UPDATE _schema_version SET version = 28;
