// Собирает статичный сайт из articles/*.md в dist/ (запуск: bun run build).
import { Marked } from "marked";
import { readerContent, legacyReader, categories, hasNomad } from "./reader.mjs";
import { renderTimeline } from "./timeline.mjs";
import { validateNews, newsList, HOME_NEWS_LIMIT } from "./news.mjs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "articles");
const ASSETS = path.join(ROOT, "site");
const OUT = path.join(ROOT, "dist");

const SITE_URL = (process.env.SITE_URL || "https://visa-rus-serbia.pages.dev").replace(/\/$/, "");
const BASE_PATH = new URL(SITE_URL).pathname.replace(/\/$/, "");
const SITE_TITLE = "Визы для россиян, живущих в Сербии";
const SITE_DESC =
  "Статьи о туристических, деловых, национальных визах и удалённой работе для граждан России, проживающих в Сербии: документы, сроки, сборы и официальные источники.";

// Префикс slug → название страны для карточки на главной.
const COUNTRIES = {
  albania: "Албания",
  australia: "Австралия",
  austria: "Австрия",
  belgium: "Бельгия",
  bulgaria: "Болгария",
  china: "Китай",
  croatia: "Хорватия",
  cyprus: "Кипр",
  france: "Франция",
  germany: "Германия",
  greece: "Греция",
  hungary: "Венгрия",
  italy: "Италия",
  montenegro: "Черногория",
  japan: "Япония",
  netherlands: "Нидерланды",
  "north-macedonia": "Северная Македония",
  poland: "Польша",
  portugal: "Португалия",
  romania: "Румыния",
  slovakia: "Словакия",
  slovenia: "Словения",
  spain: "Испания",
  sweden: "Швеция",
  switzerland: "Швейцария",
  "schengen-common-rules-russians-serbia": "Шенген · общие правила",
  "united-kingdom": "Великобритания",
  usa: "США",
};

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const decode = (s) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const norm = (s) => s.toLowerCase().replace(/ё/g, "е");
const slugify = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "section";

// Текст из inline-токенов без разметки; метку `чат` можно выкинуть (для описаний и поиска).
function plain(tokens = [], skipChat = false) {
  return tokens
    .map((t) => {
      if (t.type === "codespan") return skipChat && t.text === "чат" ? "" : t.text;
      if (t.type === "br") return " ";
      if (t.tokens) return plain(t.tokens, skipChat);
      return t.text ?? "";
    })
    .join("");
}
const clean = (s) => decode(s).replace(/\s+/g, " ").trim();

function truncate(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max).replace(/\s+\S*$/, "");
  return cut.replace(/[\s,;:.(—–-]+$/, "") + "…";
}

const renderer = {
  heading({ tokens, depth, id }) {
    const inner = this.parser.parseInline(tokens);
    if (!id) return `<h${depth}>${inner}</h${depth}>\n`;
    return `<h${depth} id="${esc(id)}">${inner}<a class="anchor" href="#${esc(id)}" aria-label="Ссылка на этот раздел">#</a></h${depth}>\n`;
  },
  link({ href, title, tokens }) {
    const text = this.parser.parseInline(tokens);
    const external = /^https?:\/\//i.test(href);
    if (!external && /^[-\w]+\.md(?:#.*)?$/.test(href)) href = href.replace(/\.md(?=#|$)/, ".html");
    if (href === "../README.md") href = "../";
    const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : "";
    return `<a href="${esc(href)}"${title ? ` title="${esc(title)}"` : ""}${attrs}>${text}</a>`;
  },
  codespan({ text }) {
    if (text === "чат") {
      return '<span class="src-chat" title="Сведения из чата заявителей, а не с официальной страницы">чат</span>';
    }
    return `<code>${text}</code>`;
  },
  table(token) {
    const labels = token.header.map((c) => clean(plain(c.tokens)));
    const align = (i) => (token.align[i] ? ` style="text-align:${token.align[i]}"` : "");
    const head = token.header
      .map((c, i) => `<th scope="col"${align(i)}>${this.parser.parseInline(c.tokens)}</th>`)
      .join("");
    const rows = token.rows
      .map(
        (r) =>
          "<tr>" +
          r.map((c, i) => `<td data-label="${esc(labels[i] ?? "")}"${align(i)}>${this.parser.parseInline(c.tokens)}</td>`).join("") +
          "</tr>",
      )
      .join("\n");
    const cols = labels.length;
    const cls = (cols >= 3 ? " wide" : "") + (cols >= 5 ? " many" : "");
    return `<div class="table-wrap${cls}" style="--cols:${cols}"><table><thead><tr>${head}</tr></thead><tbody>\n${rows}\n</tbody></table></div>\n`;
  },
};

// Дата «Актуально на» из самой статьи; если строки нет, дата последнего коммита, затем mtime файла.
function asOfDate(md) {
  const m = md.match(/\*\*Актуально на:\*\*\s*(\d{2})\.(\d{2})\.(\d{4})/);
  return m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])) : null;
}

function gitDate(file, fallback) {
  try {
    const out = execFileSync("git", ["log", "-1", "--format=%cI", "--", `articles/${file}`], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (out) return new Date(out);
  } catch {}
  return fallback;
}
const ruDate = (d) => d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

async function buildArticle(file) {
  const slug = file.replace(/\.md$/, "");
  const full = path.join(SRC, file);
  const md = (await readFile(full, "utf8")).replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const updated = asOfDate(md) ?? gitDate(file, (await stat(full)).mtime);
  const additions = [...md.matchAll(/Дополнение от (\d{2})\.(\d{2})\.(\d{4})/g)].map(m=>new Date(Date.UTC(+m[3],+m[2]-1,+m[1])));
  const categoryUpdated=additions.length?new Date(Math.max(...additions.map(Number))):updated;
  const chatMatch=md.match(/\*\*Практика чата проверена:\*\*\s*(\d{2})\.(\d{2})\.(\d{4})/);
  const chatUpdated=chatMatch?new Date(Date.UTC(+chatMatch[3],+chatMatch[2]-1,+chatMatch[1])):null;
  const latestUpdated=new Date(Math.max(+updated,+categoryUpdated,chatUpdated?+chatUpdated:0));

  const m = new Marked({ gfm: true, renderer });
  const tokens = m.lexer(md);
  // The chat verification date is displayed in the page metadata; do not repeat it as a separate accordion.
  const body = tokens.filter(t => !(t.type === "paragraph" && /^\*\*Практика чата проверена:\*\*\s*\d{2}\.\d{2}\.\d{4}\s*$/.test(t.raw.trim())));
  body.links = tokens.links;
  // Заголовок, вводный абзац и курсивная заметка об источниках выводим в шапке страницы, а не в тексте.
  const take = (pred) => {
    const k = body.findIndex((t) => t.type !== "space");
    return k >= 0 && pred(body[k]) ? body.splice(k, 1)[0] : null;
  };
  const titleTok = take((t) => t.type === "heading" && t.depth === 1);
  const categorized = /<a id="visa-tourism"/.test(md);
  const leadTok = categorized ? null : take((t) => t.type === "paragraph");
  const noteTok = categorized ? null : take((t) => t.type === "paragraph" && t.tokens.length === 1 && t.tokens[0].type === "em");

  const title = titleTok ? clean(plain(titleTok.tokens)) : slug;
  const prefix = slug.replace(/-(tourist-visa|visa-d|transit-visa)-russians-serbia$/, "");
  const country = COUNTRIES[prefix] ?? title;
  if (!COUNTRIES[prefix]) console.warn(`! нет названия страны для «${prefix}», использую заголовок`);
  if (!categorized && !leadTok) console.warn(`! ${file}: нет вводного абзаца`);
  if (!categorized && !noteTok) console.warn(`! ${file}: нет курсивной заметки об источниках`);

  const seen = new Map();
  const toc = [];
  for (const t of body) {
    if (t.type !== "heading" || t.depth < 2 || t.depth > 4) continue;
    const text = clean(plain(t.tokens));
    const base = slugify(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    t.id = n ? `${base}-${n + 1}` : base;
    if (t.depth === 4) continue;
    const item = { id: t.id, text, children: [] };
    if (t.depth === 2 || !toc.length) toc.push(item);
    else toc[toc.length - 1].children.push(item);
  }

  const lead = leadTok ? clean(plain(leadTok.tokens, true)) : "";
  const parse = (ts) => m.parser(ts);
  const reader = categorized ? readerContent(body, parse, prefix) : null;
  const headings = toc.flatMap((s) => [s.text, ...s.children.map((c) => c.text)]);
  return {
    slug,
    file,
    title,
    country,
    prefix,
    updated,
    categoryUpdated,
    chatUpdated,
    latestUpdated,
    categorized: !!reader,
    kinds: reader?.kinds ?? [],
    toc,
    description: truncate(lead, 200),
    search: norm([country, title, lead, ...headings].join(" ")),
    leadHtml: leadTok ? m.parser([leadTok]) : "",
    noteHtml: noteTok ? m.parser([noteTok]) : "",
    bodyHtml: reader?.html ?? legacyReader(body, parse),
  };
}

function tocList(items, withChildren) {
  return (
    "<ul>" +
    items
      .map((s) => {
        const kids = withChildren && s.children.length ? tocList(s.children, false) : "";
        return `<li${kids ? ' class="group"' : ""}><a href="#${esc(s.id)}">${esc(s.text)}</a>${kids}</li>`;
      })
      .join("") +
    "</ul>"
  );
}

const favicon =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#1f5fbf"/><text x="16" y="23" font-family="Arial,sans-serif" font-size="20" font-weight="700" text-anchor="middle" fill="#fff">В</text></svg>',
  );

function layout({ title, description, base, canonical, ogType, content, assetV, bodyClass = "" }) {
  const full = title === SITE_TITLE ? title : `${title} — ${SITE_TITLE}`;
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
<meta name="color-scheme" content="light dark">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:site_name" content="${esc(SITE_TITLE)}">
<meta property="og:locale" content="ru_RU">
<meta property="og:type" content="${ogType}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<link rel="icon" href="${favicon}">
<link rel="stylesheet" href="${base}assets/style.css?v=${assetV.css}">
<script src="${base}assets/app.js?v=${assetV.js}" defer></script>
</head>
<body class="${bodyClass}">
<a class="skip" href="#main">К содержанию</a>
<header class="site-header">
  <div class="wrap bar">
    <a class="brand" href="${base || "./"}">${esc(SITE_TITLE)}</a>
    <nav class="site-nav" aria-label="Разделы справочника"><a class="news-nav-link" href="${base}news.html"${bodyClass === "page-news" ? ' aria-current="page"' : ""}>Новости</a><a class="provider-link" href="${base}providers.html">Помогаторы</a></nav>
  </div>
</header>
<aside class="site-notice" aria-label="Статус информации"><div class="wrap"><strong>Неофициальный справочник.</strong> Проверяйте первоисточники. <a href="#disclaimer">Об ограничении ответственности</a></div></aside>
${content}
<footer class="site-footer" id="disclaimer">
  <div class="wrap">
    <h2>Ограничение ответственности</h2>
    <p>Материалы сайта представляют собой неофициальную компиляцию сведений из общедоступных источников и отдельно отмеченного опыта заявителей. Информация носит исключительно справочный характер, не является официальной информацией государственных органов, юридической или иммиграционной консультацией и не гарантирует получение визы.</p>
    <p>Правила, сроки и сборы могут меняться без предварительного уведомления. Автор не гарантирует полноту, точность или актуальность материалов и не несёт ответственности за решения, действия, убытки или иные последствия их использования в пределах, допускаемых применимым законодательством.</p>
    <p><strong>Перед подачей документов проверяйте информацию по официальным первоисточникам.</strong> Выводы и решения принимайте самостоятельно.</p>
  </div>
</footer>
</body>
</html>
`;
}

function articlePage(a, assetV) {
  const side = a.categorized ? "" : `<aside class="toc-side" aria-label="Содержание"><p class="toc-title">На этой странице</p>${tocList(a.toc, true)}</aside>`;
  const inline = a.categorized ? "" : `<details class="toc-inline"><summary>Содержание</summary>${tocList(a.toc, true)}</details>`;
  const pageTitle = a.categorized ? a.country : a.title;
  const officialDates = a.categorized
    ? `Исходный туристический гайд: ${ruDate(a.updated)} · Дополнения по категориям: ${ruDate(a.categoryUpdated)}`
    : `Исходный материал: ${ruDate(a.updated)}`;
  const dates = officialDates + (a.chatUpdated?` · Практика чата: ${ruDate(a.chatUpdated)}`:'');
  const content = `<main id="main" class="wrap article-layout ${a.categorized?'category-layout':''}">
<article class="article ${a.categorized?'category-article':''}">
  <nav class="crumbs" aria-label="Навигация"><a href="../">← Все страны и направления</a></nav>
  <header class="article-hero">
    <div class="hero-kicker"><span class="kicker-label">ВИЗОВЫЙ СПРАВОЧНИК</span><span class="kicker-dot"></span><span>Для граждан РФ с проживанием в Сербии</span></div>
    <h1>${esc(pageTitle)}</h1>
    <p class="meta updated-meta"><span class="updated-label">Последнее обновление:</span> <time datetime="${a.latestUpdated.toISOString().slice(0,10)}">${ruDate(a.latestUpdated)}</time></p>
    <p class="meta history-dates">${dates}</p>
    ${a.categorized?`<p class="hero-instruction">Выберите категорию визы. Главные цифры, требования и подробные источники — отдельно.</p>`:`<div class="lead">${a.leadHtml}</div>`}
    ${a.noteHtml ? `<details class="reader-notes"><summary>Методика и источники статьи</summary><aside class="note">${a.noteHtml}</aside></details>` : ""}
  </header>
  ${renderTimeline(a)}
  <p class="legend"><span class="src-chat">чат</span> — опыт заявителей, не официальное правило.</p>
  ${inline}
  <div class="article-reader ${a.categorized?'category-reader':''}">
${a.bodyHtml}
  </div>
</article>
${side}
</main>`;
  return layout({
    title: a.title, description: a.description || SITE_DESC, base: "../",
    canonical: `${SITE_URL}/articles/${a.slug}.html`, ogType: "article", content, assetV, bodyClass: "page-article",
  });
}

function indexPage(articles, news, assetV) {
  const cards = articles.map((a) => {
    const url = `articles/${esc(a.slug)}.html`;
    const chips = a.kinds.map(kind=>`<a class="index-chip" href="${url}#visa-${kind}" aria-label="${esc(a.country)}: ${esc(categories[kind].name)}">${esc(categories[kind].name)}${kind==='nomad'&&hasNomad(a.prefix)?' · есть режим':''}</a>`).join("");
    return `<li class="card ${a.categorized?'expanded-card':''}" data-search="${esc(a.search)}" data-kinds="${a.kinds.join(" ")}" data-nomad="${hasNomad(a.prefix)}">
      <a class="card-main" href="${url}"><span class="card-kicker">${a.categorized?'ШЕНГЕН · 4 КАТЕГОРИИ':'ВИЗОВЫЙ ГАЙД'}</span><span class="country">${esc(a.country)}</span><span class="title">${a.categorized?'Туризм · Бизнес · D / ВНЖ · Удалённая работа':esc(a.title)}</span></a>
      ${chips?`<div class="card-categories">${chips}</div>`:""}
      <span class="date">Обновлено ${ruDate(a.latestUpdated)}</span></li>`;
  }).join("\n");
  const content = `<main id="main" class="wrap">
  <section class="hero">
    <h1>${esc(SITE_TITLE)}</h1>
    <p class="hero-text">Визовые гайды по странам: туристические и деловые C, национальные D и ВНЖ, digital nomad. Выберите направление или сразу нужную категорию.</p>
    <div class="search">
      <label class="sr" for="q">Поиск по статьям</label>
      <input id="q" type="search" placeholder="Страна или тема: Германия, дети, страховка…" autocomplete="off" enterkeyhint="search">
      <span id="count" class="count" aria-live="polite"></span>
    </div>
    <p class="filter-caption">Фильтры по разделам шенгенских гайдов. Доступность визы для конкретного заявителя проверяйте в статье.</p><div class="filters" aria-label="Фильтр по категориям"><button data-filter="all" aria-pressed="true">Все</button><button data-filter="tourism" aria-pressed="false">Туризм C</button><button data-filter="business" aria-pressed="false">Бизнес C</button><button data-filter="national" aria-pressed="false">D / ВНЖ</button><button data-filter="nomad" aria-pressed="false">Есть nomad-режим</button></div>
  </section>
  <section class="news-preview" aria-labelledby="latest-news"><div class="news-heading"><h2 id="latest-news">Последние изменения</h2><a href="news.html">Все новости →</a></div>
    ${newsList(news, {limit: HOME_NEWS_LIMIT})}
  </section>
  <ul class="cards" id="cards">
${cards}
  </ul>
  <p id="empty" class="empty" hidden>Ничего не найдено. Попробуйте название страны или другое слово.</p>
  <section class="howto">
    <h2>Как читать</h2>
    <p>Каждая статья собрана по официальным страницам посольств и миграционных служб и по опыту людей из чата заявителей. Всё, что взято из чата, помечено значком <span class="src-chat">чат</span>: это чужой опыт, он может отличаться от официальных правил. Источники указаны в конце каждой статьи.</p>
  </section>
</main>`;
  return layout({
    title: SITE_TITLE,
    description: SITE_DESC,
    base: "",
    canonical: `${SITE_URL}/`,
    ogType: "website",
    content,
    assetV,
  });
}

function newsPage(news, assetV) {
  const content = `<main id="main" class="wrap news-page">
    <nav class="crumbs" aria-label="Навигация"><a href="./">← Все страны и направления</a></nav>
    <section class="hero"><h1>Новости</h1><p class="hero-text">Что изменилось в справочнике. Кратко, с датой обновления и ссылкой на полную статью.</p></section>
    <section aria-label="Лента изменений">${newsList(news)}</section>
  </main>`;
  return layout({title:"Новости", description:"Краткая хронология актуальных изменений визового справочника.", base:"", canonical:`${SITE_URL}/news.html`, ogType:"website", content, assetV, bodyClass:"page-news"});
}

async function providerPage(assetV) {
  const content = await readFile(path.join(ASSETS, "providers.html"), "utf8");
  return layout({title: "Помогаторы", description: "Бесплатная заявка переводчика, юриста или визового консультанта в будущий каталог специалистов.", base: "", canonical: `${SITE_URL}/providers.html`, ogType: "website", content, assetV, bodyClass: "page-provider"});
}

function notFoundPage(assetV) {
  const base = `${BASE_PATH}/`;
  const content = `<main id="main" class="wrap">
  <section class="hero">
    <h1>Страница не найдена</h1>
    <p class="hero-text"><a href="${base}">Вернуться к списку статей</a></p>
  </section>
</main>`;
  return layout({
    title: "Страница не найдена",
    description: SITE_DESC,
    base,
    canonical: `${SITE_URL}/`,
    ogType: "website",
    content,
    assetV,
  });
}

const hash = async (f) => createHash("md5").update(await readFile(f)).digest("hex").slice(0, 8);

await rm(OUT, { recursive: true, force: true });
await mkdir(path.join(OUT, "articles"), { recursive: true });
await mkdir(path.join(OUT, "assets"), { recursive: true });
await cp(path.join(ASSETS, "style.css"), path.join(OUT, "assets", "style.css"));
await cp(path.join(ASSETS, "app.js"), path.join(OUT, "assets", "app.js"));
const assetV = { css: await hash(path.join(ASSETS, "style.css")), js: await hash(path.join(ASSETS, "app.js")) };

const files = (await readdir(SRC)).filter((f) => f.endsWith(".md")).sort();
const articles = [];
for (const f of files) articles.push(await buildArticle(f));
articles.sort((a, b) => a.country.localeCompare(b.country, "ru"));

for (const a of articles) await writeFile(path.join(OUT, "articles", `${a.slug}.html`), articlePage(a, assetV));
const news = validateNews(JSON.parse(await readFile(path.join(ROOT, "news.json"), "utf8")), articles);
await writeFile(path.join(OUT, "index.html"), indexPage(articles, news, assetV));
await writeFile(path.join(OUT, "news.html"), newsPage(news, assetV));
await writeFile(path.join(OUT, "404.html"), notFoundPage(assetV));
await writeFile(path.join(OUT, "providers.html"), await providerPage(assetV));
await writeFile(path.join(OUT, ".nojekyll"), "");
await writeFile(path.join(OUT, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
const urls = [
  { loc: `${SITE_URL}/`, lastmod: new Date(Math.max(...articles.map((a) => +a.latestUpdated))) },
  { loc: `${SITE_URL}/news.html`, lastmod: new Date(news[0]?.date || "2026-12-25") },
  { loc: `${SITE_URL}/providers.html`, lastmod: new Date("2026-12-25T00:00:00Z") },
  ...articles.map((a) => ({ loc: `${SITE_URL}/articles/${a.slug}.html`, lastmod: a.latestUpdated })),
];
await writeFile(
  path.join(OUT, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u) => `  <url><loc>${esc(u.loc)}</loc><lastmod>${u.lastmod.toISOString().slice(0, 10)}</lastmod></url>`).join("\n") +
    `\n</urlset>\n`,
);

console.log(`Собрано статей: ${articles.length} → ${path.relative(ROOT, OUT)}/`);
