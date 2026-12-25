-- Separate, consented browser-level counts; no raw token, path, IP, UA or referrer.
CREATE TABLE IF NOT EXISTS unique_visit_daily (
  day TEXT NOT NULL CHECK(length(day)=10),
  visitor_hash TEXT NOT NULL CHECK(length(visitor_hash)=64 AND visitor_hash NOT GLOB '*[^0-9a-f]*'),
  count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 100),
  PRIMARY KEY(day,visitor_hash)
) STRICT;
CREATE INDEX IF NOT EXISTS unique_visit_forget ON unique_visit_daily(visitor_hash);
-- Aggregate-only quota, independent of feedback, providers and existing page views.
CREATE TABLE IF NOT EXISTS unique_visit_budget (
  day TEXT PRIMARY KEY CHECK(length(day)=10),
  count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 5000)
) STRICT;
-- Atomic daily quota for both INSERT and UPSERT. The day budget is not refunded
-- by deleting a visitor, preventing forget-and-recreate bypass of the global cap.
CREATE TRIGGER IF NOT EXISTS unique_visit_guard
BEFORE INSERT ON unique_visit_daily
BEGIN
  SELECT CASE WHEN COALESCE((SELECT count FROM unique_visit_budget WHERE day=NEW.day),0)>=5000
    OR COALESCE((SELECT count FROM unique_visit_daily WHERE day=NEW.day AND visitor_hash=NEW.visitor_hash),0)>=100
    THEN RAISE(IGNORE) END;
  INSERT INTO unique_visit_budget(day,count) VALUES (NEW.day,1)
    ON CONFLICT(day) DO UPDATE SET count=count+1;
END;
