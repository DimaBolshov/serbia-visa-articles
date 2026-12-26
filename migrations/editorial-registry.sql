-- Operator-only metadata; no Pages Function or client-side route reads this table.
CREATE TABLE IF NOT EXISTS editorial_sources (
  source_id TEXT PRIMARY KEY CHECK(length(source_id) BETWEEN 3 AND 100),
  article_slug TEXT NOT NULL CHECK(length(article_slug) BETWEEN 1 AND 100),
  country TEXT NOT NULL CHECK(length(country) BETWEEN 1 AND 100),
  kind TEXT NOT NULL CHECK(kind IN ('mission','consulate','contact','visa-centre','rules','entry','portal','fees','migration','news','law','telegram-forum','telegram-search')),
  label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 200),
  locator TEXT NOT NULL CHECK(length(locator) BETWEEN 10 AND 1800 AND substr(locator,1,8)='https://'),
  priority TEXT NOT NULL CHECK(priority IN ('primary','secondary')),
  cadence TEXT NOT NULL CHECK(cadence IN ('every-run','reference')),
  jurisdiction TEXT NOT NULL CHECK(jurisdiction IN ('serbia-or-competent-mission','official-general-or-serbia-specific')),
  contact_json TEXT NOT NULL CHECK(json_valid(contact_json)),
  note TEXT NOT NULL CHECK(length(note)<=500),
  classification TEXT NOT NULL CHECK(classification IN ('official','community')),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  CHECK((classification='community' AND article_slug='*' AND kind IN ('telegram-forum','telegram-search')) OR
        (classification='official' AND article_slug<>'*' AND kind NOT IN ('telegram-forum','telegram-search'))),
  UNIQUE(article_slug, locator)
) STRICT;
CREATE INDEX IF NOT EXISTS editorial_sources_active ON editorial_sources(enabled, article_slug, cadence);
