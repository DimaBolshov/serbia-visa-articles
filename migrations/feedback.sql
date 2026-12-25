-- Private D1 queue. Never deploy reports or this database into static assets.
CREATE TABLE IF NOT EXISTS feedback_reports (
  id TEXT PRIMARY KEY,
  submitted_at TEXT NOT NULL,
  page_path TEXT NOT NULL CHECK(length(page_path) BETWEEN 1 AND 256),
  page_hash TEXT NOT NULL CHECK(length(page_hash)<=256),
  visa_category TEXT NOT NULL CHECK(visa_category IN ('','tourism','business','national','nomad','transit')),
  section_id TEXT NOT NULL CHECK(length(section_id)<=256),
  report_type TEXT NOT NULL CHECK(report_type IN ('error','outdated','source','other')),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 10 AND 2000),
  source_url TEXT NOT NULL CHECK(length(source_url)<=1000),
  flags TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','reviewed','dismissed'))
) STRICT;
CREATE INDEX IF NOT EXISTS feedback_status_time ON feedback_reports(status, submitted_at);
CREATE TABLE IF NOT EXISTS feedback_rate (
  day TEXT NOT NULL CHECK(length(day)=10),
  bucket TEXT NOT NULL CHECK(length(bucket)=64 OR bucket='global'),
  count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 250),
  PRIMARY KEY(day,bucket)
) STRICT;
