-- Only day, normalized page pathname and aggregate page-view count.
CREATE TABLE IF NOT EXISTS page_views (
  day TEXT NOT NULL CHECK(length(day)=10),
  page_path TEXT NOT NULL CHECK(length(page_path) BETWEEN 1 AND 180),
  count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 5000),
  PRIMARY KEY(day,page_path)
) STRICT;
