-- Private editorial queue. No applicant record is public or automatically published.
CREATE TABLE IF NOT EXISTS provider_applications (
  id TEXT PRIMARY KEY,
  submitted_at TEXT NOT NULL,
  activity TEXT NOT NULL CHECK(activity IN ('translator','lawyer','visa_consultant','other')),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 120),
  city TEXT NOT NULL CHECK(length(city) BETWEEN 2 AND 80),
  country TEXT NOT NULL CHECK(length(country) BETWEEN 2 AND 80),
  languages TEXT NOT NULL CHECK(length(languages) BETWEEN 2 AND 160),
  description TEXT NOT NULL CHECK(length(description) BETWEEN 10 AND 1200),
  public_email TEXT NOT NULL CHECK(length(public_email)<=254),
  public_phone TEXT NOT NULL CHECK(length(public_phone)<=32),
  public_url TEXT NOT NULL CHECK(length(public_url)<=500),
  private_email TEXT NOT NULL CHECK(length(private_email) BETWEEN 3 AND 254),
  processing_consent_at TEXT NOT NULL,
  publication_consent_at TEXT NOT NULL,
  consent_version TEXT NOT NULL DEFAULT '2026-12-v1',
  flags TEXT NOT NULL DEFAULT '',
  review_status TEXT NOT NULL DEFAULT 'new' CHECK(review_status IN ('new','reviewing','approved','rejected','withdrawn','stale')),
  notification_state TEXT NOT NULL DEFAULT 'pending' CHECK(notification_state IN ('pending','sent','failed')),
  notification_attempted_at TEXT,
  last_verified_at TEXT,
  published_until TEXT,
  CHECK(public_email<>'' OR public_phone<>'' OR public_url<>'')
) STRICT;
CREATE INDEX IF NOT EXISTS provider_review_queue ON provider_applications(review_status,submitted_at);
CREATE INDEX IF NOT EXISTS provider_notification_queue ON provider_applications(notification_state,submitted_at);
CREATE TABLE IF NOT EXISTS provider_rate (
  day TEXT NOT NULL CHECK(length(day)=10),
  bucket TEXT NOT NULL CHECK(length(bucket)=64 OR bucket='global'),
  count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 40),
  PRIMARY KEY(day,bucket)
) STRICT;
