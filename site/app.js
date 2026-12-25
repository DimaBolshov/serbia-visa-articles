(() => {
  const plural = (n, forms) => {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    return a > 10 && a < 20 ? forms[2] : b > 1 && b < 5 ? forms[1] : b === 1 ? forms[0] : forms[2];
  };
  const normal = (s) => s.toLowerCase().replace(/ё/g,"е");
  document.documentElement.classList.add("reader-enhanced");

  // Search + visa-category filters on the directory.
  const input = document.getElementById("q");
  if (input) {
    const cards = [...document.querySelectorAll(".card")];
    const count = document.getElementById("count");
    const empty = document.getElementById("empty");
    const filters = [...document.querySelectorAll("[data-filter]")];
    let filter = "all";
    const apply = () => {
      const terms = normal(input.value).split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const card of cards) {
        const match = terms.every((t) => (card.dataset.search || "").includes(t));
        const inFilter = filter === "all" || (filter === "nomad" ? card.dataset.nomad === "true" : (card.dataset.kinds || "").split(" ").includes(filter));
        const ok = match && inFilter;
        card.hidden = !ok;
        if (ok) shown++;
      }
      count.textContent = terms.length || filter!=="all" ? `Найдено: ${shown} из ${cards.length}` : `${cards.length} ${plural(cards.length, ["статья", "статьи", "статей"])}`;
      empty.hidden = shown !== 0;
    };
    for (const btn of filters) btn.addEventListener("click", () => {
      filter = btn.dataset.filter;
      for (const item of filters) item.setAttribute("aria-pressed", String(item === btn));
      apply();
    });
    input.addEventListener("input", apply);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { input.value = ""; apply(); }
    });
    apply();
  }

  // Navigation progressively enhances anchor links. Every category remains
  // present in static HTML; old section hashes and direct links still work.
  const panels = [...document.querySelectorAll("[data-visa-panel]")];
  const tabs = [...document.querySelectorAll("[data-category]")];
  const decodeHash = () => {
    try { return decodeURIComponent(location.hash.slice(1)); }
    catch { return location.hash.slice(1); }
  };
  const targetForHash = () => document.getElementById(decodeHash());
  const revealDetails = (el) => {
    if (!el) return;
    for (let node=el;node;node=node.parentElement) if (node.tagName === "DETAILS") node.open = true;
  };
  const showPanel = (kind) => {
    if (!panels.some(p=>p.dataset.visaPanel===kind)) return;
    for (const p of panels) p.hidden = p.dataset.visaPanel !== kind;
    for (const tab of tabs) {
      if(tab.dataset.category===kind) tab.setAttribute("aria-current","true");
      else tab.removeAttribute("aria-current");
    }
  };
  const fromHash = (scroll=false) => {
    const target = targetForHash();
    const owner = target?.closest("[data-visa-panel]");
    if (panels.length) showPanel(owner?.dataset.visaPanel || (panels.find(p=>!p.hidden)||panels[0]).dataset.visaPanel);
    revealDetails(target);
    if (scroll && target) requestAnimationFrame(()=>target.scrollIntoView({block:"start"}));
  };
  for(const tab of tabs) tab.addEventListener("click",(e)=>{
    if (e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    e.preventDefault();
    const kind=tab.dataset.category;
    showPanel(kind);
    if(location.hash!==`#visa-${kind}`)history.pushState(null,"",`#visa-${kind}`);
    document.getElementById(`visa-${kind}`)?.scrollIntoView({block:"start"});
  });
  // In-page links to collapsed sections, including links from prior versions
  // and found content, reveal the category and all containing disclosures.
  window.addEventListener("hashchange",()=>fromHash(true));
  window.addEventListener("popstate",()=>fromHash(true));
  document.addEventListener("click",e=>{
    const a=e.target.closest?.("a[href^='#']");
    if(!a||a.hasAttribute("data-category"))return;
    let id;try{id=decodeURIComponent(a.getAttribute("href").slice(1))}catch{return}
    const target=document.getElementById(id);
    if(target){const owner=target.closest("[data-visa-panel]");if(owner)showPanel(owner.dataset.visaPanel);revealDetails(target)}
  });
  if (panels.length) fromHash(Boolean(location.hash));
  else revealDetails(targetForHash());

  for (const btn of document.querySelectorAll("[data-expand]")) {
    const scope=btn.closest("[data-visa-panel]")||btn.closest(".article-reader");
    const disclosures=[...(scope?.querySelectorAll(".read-block,.sub-block,.source-index")||[])];
    if (!disclosures.length) {btn.hidden=true;continue}
    const update=()=>{const all=disclosures.every(d=>d.open);btn.textContent=all?"Свернуть все":"Развернуть все";btn.setAttribute("aria-expanded",String(all))};
    btn.addEventListener("click",()=>{const open=!disclosures.every(d=>d.open);for(const d of disclosures)d.open=open;update()});
    for(const d of disclosures)d.addEventListener("toggle",update);
    update();
  }

  // Scrollspy for single-category legacy articles.
  const links = [...document.querySelectorAll(".toc-side a[href^='#']")];
  if (links.length) {
    const byId = new Map(links.map((a) => [decodeURIComponent(a.getAttribute("href").slice(1)), a]));
    const heads = [...byId.keys()].map((id) => document.getElementById(id)).filter(Boolean);
    const groups = [...document.querySelectorAll(".toc-side li.group")];
    let queued = false;
    const update = () => {
      queued = false;
      let current = heads[0];
      if(!current)return;
      for (const h of heads) { if (h.getBoundingClientRect().top <= 120) current = h; else break; }
      const active = byId.get(current.id);
      links.forEach((a) => a.classList.toggle("on", a === active));
      groups.forEach((li) => li.classList.toggle("active", !!li.querySelector("a.on")));
    };
    addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(update); } },{passive:true});
    update();
  }
})();
