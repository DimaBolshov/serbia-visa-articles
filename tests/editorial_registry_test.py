import copy
import importlib.util
import json
import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("registry", ROOT / "scripts/editorial_registry.py")
registry = importlib.util.module_from_spec(spec)
spec.loader.exec_module(registry)

# Synthetic community locator, never a real group or invite.
SYNTHETIC = [{"id":"community-test", "kind":"telegram-forum", "title":"Test only",
              "url":"https://web.telegram.org/k/#-999999999", "scope":"all",
              "priority":"primary", "note":"No actual group data"}]

class RegistryTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(registry.DATA.read_text(encoding="utf-8"))
        self.slugs = {p.stem for p in (ROOT / "articles").glob("*.md")}

    def test_coverage_every_article(self):
        rows = registry.official_rows(self.data, self.slugs)
        self.assertEqual({r["article_slug"] for r in rows}, self.slugs)
        self.assertTrue(all(r["classification"] == "official" for r in rows))
        self.assertTrue(all(r["locator"].startswith("https://") for r in rows))
        self.assertGreater(len(rows), len(self.slugs))

    def test_missing_country_rejected(self):
        self.data["entries"].pop()
        with self.assertRaises(ValueError):
            registry.official_rows(self.data, self.slugs)

    def test_private_link_rejected_from_public_seed(self):
        for url in ("https://web.telegram.org/k/#-999999999", "https://t.me/example",
                    "https://user:pass@example.com", "https://example.com/?token=secret",
                    "http://example.com"):
            with self.subTest(url=url):
                d = copy.deepcopy(self.data)
                d["entries"][0]["sources"][0]["url"] = url
                with self.assertRaises(ValueError):
                    registry.official_rows(d, self.slugs)

    def test_invalid_fields_rejected(self):
        self.data["entries"][0]["sources"][0]["unexpected"] = "value"
        with self.assertRaises(ValueError):
            registry.official_rows(self.data, self.slugs)

    def test_community_validation_and_protection(self):
        actual = registry.community_rows(json.dumps(SYNTHETIC))
        self.assertEqual(actual[0]["classification"], "community")
        for malformed in ("", "not JSON", json.dumps([]), json.dumps(SYNTHETIC*2)):
            with self.assertRaises(ValueError):
                registry.community_rows(malformed)
        bad = copy.deepcopy(SYNTHETIC); bad[0]["url"] = "https://example.com"
        with self.assertRaises(ValueError):
            registry.community_rows(json.dumps(bad))

    def test_sql_import_idempotence_and_retirement(self):
        con = sqlite3.connect(":memory:")
        con.row_factory = sqlite3.Row
        con.executescript(registry.SCHEMA.read_text())
        rows = sorted(registry.official_rows(self.data, self.slugs) +
                      registry.community_rows(json.dumps(SYNTHETIC)), key=lambda r: r["source_id"])
        payload = registry.canonical_json(rows)
        for _ in range(2):
            con.execute(registry.UPSERT, (payload,))
            con.execute(registry.DEACTIVATE, (payload,))
            self.assertEqual([dict(r) for r in con.execute(registry.READ_ACTIVE)], rows)
        without_one = rows[1:]
        con.execute(registry.UPSERT, (registry.canonical_json(without_one),))
        con.execute(registry.DEACTIVATE, (registry.canonical_json(without_one),))
        self.assertEqual([dict(r) for r in con.execute(registry.READ_ACTIVE)], without_one)
        self.assertEqual(con.execute("SELECT count(*) FROM editorial_sources WHERE enabled=0").fetchone()[0], 1)
        con.execute(registry.UPSERT, (payload,))
        self.assertEqual([dict(r) for r in con.execute(registry.READ_ACTIVE)], rows)

    def test_text_does_not_become_sql(self):
        test = copy.deepcopy(SYNTHETIC)
        test[0]["note"] = "'; DROP TABLE editorial_sources; --"
        rows = registry.community_rows(json.dumps(test))
        con = sqlite3.connect(":memory:")
        con.executescript(registry.SCHEMA.read_text())
        con.execute(registry.UPSERT, (registry.canonical_json(rows),))
        self.assertEqual(con.execute("SELECT note FROM editorial_sources").fetchone()[0], test[0]["note"])

if __name__ == "__main__":
    unittest.main()
