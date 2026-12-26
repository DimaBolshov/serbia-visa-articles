// After bun run build: bun scripts/check-reader.mjs
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { validateNews, newsList, HOME_NEWS_LIMIT } from './news.mjs';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.join(root,'dist');
const files=(await readdir(path.join(out,'articles'))).filter(x=>x.endsWith(".html"));
const index=await readFile(path.join(out,'index.html'),'utf8');
const checkPublicPage=(html,label)=>{
 assert.ok(!/href=["']https?:\/\/(?:www\.)?(?:github\.com|gist\.github\.com|[^/"']+\.github\.io)(?:[/"']|$)/i.test(html),`GitHub link in ${label}`);
 assert.ok(html.includes('id="disclaimer"') && html.includes('Ограничение ответственности') && html.includes('href="#disclaimer"'),`Missing disclaimer in ${label}`);
};
checkPublicPage(index,'index.html');
const newsPage=await readFile(path.join(out,'news.html'),'utf8');
checkPublicPage(newsPage,'news.html');
const newsRaw=JSON.parse(await readFile(path.join(root,'news.json'),'utf8'));
const known=files.map(f=>({slug:f.replace(/\.html$/,''),country:'Страна'}));
const news=validateNews(newsRaw,known);
assert.ok(newsPage.includes('Новости') && newsPage.includes('Лента изменений'));
assert.ok(index.includes('Последние изменения') && index.includes('href="news.html"'));
assert.equal((newsPage.match(/class="news-item"/g)||[]).length,news.length);
assert.equal((index.match(/class="news-item"/g)||[]).length,Math.min(news.length,HOME_NEWS_LIMIT));
assert.ok((await readFile(path.join(out,'sitemap.xml'),'utf8')).includes('/news.html'));
for(const entry of news) {
  assert.ok(newsPage.includes('href="articles/'+entry.article+'.html"'));
  assert.ok(newsPage.includes('datetime="'+entry.date+'"'));
}
assert.ok(news.every((entry,i)=>!i||news[i-1].date>=entry.date));
const example={date:'2026-12-25',article:known[0].slug,summary:'а'.repeat(160)};
assert.equal(validateNews([example],known).length,1);
for(const invalid of [{...example,summary:'а'.repeat(161)},{...example,date:'2026-02-30'},{...example,article:'../x'},{...example,summary:'<script>'},{...example,summary:'https://example.com/'},{...example,extra:true}]) assert.throws(()=>validateNews([invalid],known));
assert.throws(()=>validateNews([example,example],known));
assert.ok(newsList(validateNews([{...example,summary:'A & B'}],known)).includes('A &amp; B'));
console.log('PASS: news archive, homepage preview, links, date, length and text validation.');
checkPublicPage(await readFile(path.join(out,'404.html'),'utf8'),'404.html');
let categoryPages=0, directLinks=0;
const categoryKeys=['tourism','business','national','nomad'];
for(const file of files){
 const html=await readFile(path.join(out,'articles',file),'utf8');
 checkPublicPage(html,file);
 assert.ok(html.includes('href="../news.html"'),`Missing news navigation in ${file}`);
 assert.ok(html.includes('Последнее обновление:') && html.includes('Исходный') && html.includes('data-month="2026-10"') && html.includes('data-month="2026-11"') && html.includes('data-month="2026-12"'),`Missing update chronology in ${file}`);
 assert.ok(html.includes('Практика чата:') && html.includes('Практика заявителей — 1–25 декабря 2026'),`Missing December review in ${file}`);
 assert.ok(html.includes('fresh-chat'),`December review is not highlighted in ${file}`);
 const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,ids.length,`duplicate IDs in ${file}`);
 for(const m of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(decodeURIComponent(m[1])),`broken anchor ${m[1]} in ${file}`);
 if(!html.includes('data-visa-panel='))continue;
 categoryPages++;
 for(const key of categoryKeys){
   assert.ok(ids.includes('visa-'+key),`missing category ${key} in ${file}`);
   assert.ok(ids.includes('sources-'+key),`missing source index ${key} in ${file}`);
   assert.ok(html.includes(`data-category="${key}"`),`tab missing ${key}`);
   assert.ok(index.includes(`articles/${file}#visa-${key}`),`index missing ${file} ${key}`);
   directLinks++;
 }
 assert.ok(html.includes('href="schengen-common-rules-russians-serbia.html"'),`shared article link broken in ${file}`);
 assert.ok(!html.includes('href="schengen-common-rules-russians-serbia.md"'));
}
assert.ok(files.includes('montenegro-tourist-visa-russians-serbia.html') && files.includes('australia-transit-visa-russians-serbia.html'),'New country guides absent');
assert.ok(categoryPages>=18,'Expected expanded Schengen guides');
console.log(`PASS: ${files.length} generated pages, ${categoryPages} structured guides, ${directLinks} directory deep links, no duplicate IDs or broken local anchors.`);
