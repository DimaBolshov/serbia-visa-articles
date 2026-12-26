// Editorial news. No user-generated content or external links.
export const NEWS_LIMIT = 160;
export const HOME_NEWS_LIMIT = 3;
const escape = (value) => String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const formatDate = (date) => new Date(date + 'T00:00:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});

export function validateNews(entries, articles) {
  if (!Array.isArray(entries)) throw new Error('news.json: expected an array');
  const bySlug = new Map(articles.map(a => [a.slug,a]));
  const seen = new Set();
  return entries.map((entry,i) => {
    const fail = (reason) => { throw new Error('news.json item ' + (i+1) + ': ' + reason); };
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
        Object.keys(entry).sort().join(',') !== 'article,date,summary') fail('expected date, article, summary');
    const {date,article,summary} = entry;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('invalid date');
    const parsed = new Date(date+'T00:00:00Z');
    if (Number.isNaN(+parsed) || parsed.toISOString().slice(0,10) !== date) fail('invalid calendar date');
    if (typeof article !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article) || !bySlug.has(article)) fail('unknown article');
    if (typeof summary !== 'string' || summary.trim() !== summary || !summary || [...summary].length > NEWS_LIMIT ||
        /[<>\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(summary) || /https?:\/\/|\bwww\./i.test(summary)) fail('summary must be plain text, 1–160 characters');
    const key = article+'\0'+summary;
    if (seen.has(key)) fail('duplicate article and summary');
    seen.add(key);
    return {...entry,country:bySlug.get(article).country};
  }).sort((a,b)=>b.date.localeCompare(a.date));
}

export function newsList(entries, {limit}={}) {
  const list = limit === undefined ? entries : entries.slice(0,limit);
  if (!list.length) return '<p class="news-empty">Здесь появятся существенные изменения справочника.</p>';
  return '<ol class="news-list">'+list.map(entry=>
    '<li class="news-item"><time class="news-date" datetime="'+escape(entry.date)+'">'+escape(formatDate(entry.date))+'</time>'+
    '<div class="news-body"><a class="news-country" href="articles/'+escape(entry.article)+'.html">'+escape(entry.country)+'</a>'+
    '<p class="news-summary">'+escape(entry.summary)+'</p></div></li>').join('\n')+'</ol>';
}
