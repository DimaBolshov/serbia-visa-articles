#!/usr/bin/env python3
"""Operator-only editorial source registry. Never imported by the public site."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "internal" / "editorial-sources.json"
SCHEMA = ROOT / "migrations" / "editorial-registry.sql"
KINDS = {"mission", "consulate", "contact", "visa-centre", "rules", "entry",
         "portal", "fees", "migration", "news", "law"}
JURISDICTIONS = {"serbia-or-competent-mission", "official-general-or-serbia-specific"}
COLUMNS = ("source_id", "article_slug", "country", "kind", "label", "locator",
           "priority", "cadence", "jurisdiction", "contact_json", "note", "classification")
ID = re.compile(r"[a-z0-9][a-z0-9-]{1,99}")
TG = re.compile(r"https://web\.telegram\.org/k/#-\d{6,20}")
BAD = re.compile(r"[\x00-\x1f\x7f]")
# This is an explicit registry of intentionally selected sources, not a URL crawler.
# Public seed URLs must be HTTPS, have no URL credentials, and never point to social/private hosts.
def require(ok, msg):
    if not ok:
        raise ValueError(msg)

def string(value, field, limit=500, empty=False):
    require(isinstance(value, str) and (empty or bool(value.strip())) and
            len(value) <= limit and not BAD.search(value), "Invalid " + field)
    return value

def fields(obj, required, optional=()):
    require(isinstance(obj, dict) and set(required) <= set(obj) and
            set(obj) <= set(required) | set(optional), "Unexpected or missing metadata field")

def https_url(url):
    string(url, "locator", 1800)
    u = urllib.parse.urlsplit(url)
    require(u.scheme == "https" and u.hostname and u.netloc == u.hostname and
            "." in u.hostname and not re.fullmatch(r"[\d.]+", u.hostname) and
            all(re.fullmatch(r"[a-z0-9-]+", part) for part in u.hostname.split(".")),
            "Invalid official HTTPS locator")
    blocked = ("telegram.org", "t.me", "github.com", "facebook.com", "instagram.com",
               "discord.com", "localhost", "pages.dev", "workers.dev")
    require(not any(u.hostname == h or u.hostname.endswith("." + h) for h in blocked),
            "Private/social locator prohibited in public seed")
    require(not any(k.lower() in {"token", "access_token", "password", "key", "auth", "session"}
                    for k, _ in urllib.parse.parse_qsl(u.query)), "Sensitive URL query prohibited")
    return url

def canonical_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True)

def official_rows(data, article_slugs):
    fields(data, {"schema_version", "entries"})
    require(data["schema_version"] == 1 and isinstance(data["entries"], list), "Invalid registry version")
    seen, rows = set(), []
    for entry in data["entries"]:
        fields(entry, {"article", "country", "sources"})
        slug = string(entry["article"], "article", 100)
        require(ID.fullmatch(slug) and slug in article_slugs and slug not in seen, "Unknown or duplicate article")
        seen.add(slug)
        country = string(entry["country"], "country", 100)
        require(isinstance(entry["sources"], list) and entry["sources"], "Empty country sources")
        locators = set()
        for source in entry["sources"]:
            fields(source, {"kind", "title", "url", "cadence", "jurisdiction"}, {"note", "contact"})
            kind = source["kind"]
            require(kind in KINDS and source["cadence"] in {"every-run", "reference"} and
                    source["jurisdiction"] in JURISDICTIONS, "Unknown registry category")
            locator = https_url(source["url"])
            require(locator not in locators, "Duplicate source in country")
            locators.add(locator)
            contact = source.get("contact", {})
            fields(contact, set(), {"address", "email", "phone", "status"})
            if contact:
                require(contact.get("status") == "from-current-guide-verify-before-use" and
                        set(contact) & {"address", "email", "phone"}, "Unqualified contact")
                for key, value in contact.items():
                    string(value, "contact " + key, 350)
                if "email" in contact:
                    require(re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", contact["email"]), "Invalid institutional email")
                if "phone" in contact:
                    require(re.fullmatch(r"[+0-9 ()/-]+", contact["phone"]), "Invalid phone")
            sid = "official-" + hashlib.sha256((slug + "\n" + locator).encode()).hexdigest()[:32]
            rows.append(dict(zip(COLUMNS, (sid, slug, country, kind, string(source["title"], "title", 200),
                        locator, "primary", source["cadence"], source["jurisdiction"], canonical_json(contact),
                        string(source.get("note", ""), "note", 500, True), "official"))))
        require(slug.startswith("schengen-common-") or
                any(x["kind"] == "mission" for x in entry["sources"]), "Missing competent mission")
        require(any(x["cadence"] == "every-run" for x in entry["sources"]), "No monitored source")
    require(seen == article_slugs, "Registry coverage does not match articles")
    return rows

def community_rows(raw):
    require(isinstance(raw, str) and 0 < len(raw) < 30000, "Missing private community configuration")
    try:
        data = json.loads(raw)
    except (TypeError, ValueError):
        raise ValueError("Invalid private community JSON") from None
    require(isinstance(data, list) and 1 <= len(data) <= 100, "Invalid community source count")
    rows, ids, locators = [], set(), set()
    for source in data:
        fields(source, {"id", "kind", "title", "url", "scope", "priority", "note"})
        sid, locator = source["id"], source["url"]
        require(isinstance(sid, str) and ID.fullmatch(sid) and sid.startswith("community-") and sid not in ids,
                "Invalid/duplicate community identifier")
        require(isinstance(locator, str) and TG.fullmatch(locator) and locator not in locators,
                "Invalid/duplicate private Telegram locator")
        require(source["kind"] in {"telegram-forum", "telegram-search"} and
                source["priority"] in {"primary", "secondary"} and source["scope"] == "all",
                "Unsupported community source type")
        ids.add(sid); locators.add(locator)
        rows.append(dict(zip(COLUMNS, (sid, "*", "Все страны", source["kind"],
                    string(source["title"], "community title", 200), locator, source["priority"], "every-run",
                    "serbia-or-competent-mission", "{}", string(source["note"], "community note", 500),
                    "community"))))
    require(sum(r["priority"] == "primary" for r in rows) == 1, "Expected one primary community forum")
    return rows

def source_rows(include_private=False):
    slugs = {p.stem for p in (ROOT / "articles").glob("*.md")}
    rows = official_rows(json.loads(DATA.read_text(encoding="utf-8")), slugs)
    if include_private:
        rows += community_rows(os.environ.get("EDITORIAL_COMMUNITY_SOURCES", ""))
    require(len({r["source_id"] for r in rows}) == len(rows), "Duplicate source ID")
    return sorted(rows, key=lambda x: x["source_id"])

def count(rows):
    return {"articles": len({r["article_slug"] for r in rows if r["classification"] == "official"}),
            "official": sum(r["classification"] == "official" for r in rows),
            "community": sum(r["classification"] == "community" for r in rows)}

def api(payload):
    account, database = os.environ.get("CLOUDFLARE_ACCOUNT_ID", ""), os.environ.get("EDITORIAL_D1_DATABASE_ID", "")
    token = os.environ.get("CLOUDFLARE_API_TOKEN", "")
    require(re.fullmatch(r"[0-9a-f]{32}", account) and
            re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", database) and bool(token),
            "Missing or invalid D1 configuration")
    url = f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{database}/query"
    req = urllib.request.Request(url, data=canonical_json(payload).encode(),
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"}, method="POST")
    # Never print API response bodies, parameters, HTTP request headers, secrets, or private locator values.
    try:
        with urllib.request.urlopen(req, timeout=90) as response:
            body = json.load(response)
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"D1 query failed (HTTP {exc.code})") from None
    except Exception:
        raise RuntimeError("D1 query did not complete") from None
    require(body.get("success") is True and isinstance(body.get("result"), list) and
            all(r.get("success") is True for r in body["result"]), "D1 query rejected")
    return body["result"]

COLS = ", ".join(COLUMNS)
VALUES = ", ".join("json_extract(value, '$." + c + "')" for c in COLUMNS)
UPDATES = ", ".join(c + "=excluded." + c for c in COLUMNS if c != "source_id")
UPSERT = ("INSERT INTO editorial_sources (" + COLS + ", enabled) SELECT " + VALUES +
          ", 1 FROM json_each(?) WHERE 1 ON CONFLICT(source_id) DO UPDATE SET " + UPDATES + ", enabled=1")
DEACTIVATE = ("UPDATE editorial_sources SET enabled=0 WHERE enabled=1 AND source_id NOT IN "
              "(SELECT json_extract(value, '$.source_id') FROM json_each(?))")
READ_ACTIVE = "SELECT " + COLS + " FROM editorial_sources WHERE enabled=1 ORDER BY source_id"

def read_active():
    return api({"sql": READ_ACTIVE})[0]["results"]

def sync():
    expected = source_rows(True)
    payload = canonical_json(expected)
    require(len(payload.encode()) < 500000, "Registry exceeds import limit")
    api({"sql": SCHEMA.read_text(encoding="utf-8")})
    api({"batch": [{"sql": UPSERT, "params": [payload]}, {"sql": DEACTIVATE, "params": [payload]}]})
    rows = read_active()
    require(rows == expected, "Registry verification mismatch")
    return count(rows)

def secure_export(output):
    require(os.environ.get("GITHUB_ACTIONS") != "true",
            "Export unavailable in shared Actions logs/artifacts")
    rows = read_active()
    output = Path(output).expanduser().resolve()
    require(ROOT not in output.parents and output != ROOT, "Private exports must stay outside repository")
    # Refuse to overwrite an existing path.
    fd = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps({"schema_version": 1, "sources": rows}, ensure_ascii=False, indent=2) + "\n")
    except BaseException:
        output.unlink(missing_ok=True)
        raise
    return count(rows)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("validate")
    sub.add_parser("sync")
    sub.add_parser("summary")
    export = sub.add_parser("export")
    export.add_argument("--output", required=True)
    args = p.parse_args()
    try:
        result = (count(source_rows()) if args.command == "validate" else sync() if args.command == "sync"
                  else count(read_active()) if args.command == "summary" else secure_export(args.output))
        print("Editorial registry verified: " + canonical_json(result))
    except (RuntimeError, ValueError, OSError, TypeError, KeyError) as exc:
        # Validation errors above are fixed messages. Unexpected errors may embed input; suppress details.
        safe = str(exc) if isinstance(exc, (RuntimeError, ValueError)) and not isinstance(exc, json.JSONDecodeError) else "Registry operation failed"
        if any(ch in safe for ch in ("\n", "https://", "@")) or len(safe) > 130:
            safe = "Registry operation failed"
        print(safe, file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()
