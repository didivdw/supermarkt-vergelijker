"use strict";
/* Supermarkt Vergelijker — alles draait in de browser; data komt uit data/*.json
   (elke nacht bijgewerkt door GitHub Actions). Je lijstje en instellingen blijven
   bewaard op je toestel (localStorage). */

const STORES = {
  aldi:      { name: "Aldi",      auto: true },
  lidl:      { name: "Lidl",      auto: true },
  colruyt:   { name: "Colruyt",   auto: false },
  delhaize:  { name: "Delhaize",  auto: false },
  carrefour: { name: "Carrefour", auto: false },
  ah:        { name: "Albert Heijn", short: "AH", auto: false },
};
const UNIT_LABEL = { kg: "kg", l: "l", st: "stuk" };

// ---------- Opslag ----------
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem("sv:" + k)) ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem("sv:" + k, JSON.stringify(v)); },
};
let state = {
  products: [], byId: new Map(), history: {}, meta: {},
  list: store.get("list", []),             // [{id, term, qty, done, picks:{store:id|null}, manual:{store:price}}]
  watch: store.get("watch", []),           // product-ids om te volgen
  enabled: store.get("enabled", Object.keys(STORES)),
  filterStores: new Set(), promoStores: new Set(),
};
const saveList = () => { store.set("list", state.list); renderListBadge(); };

// ---------- Hulpjes ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const eur = v => v == null ? "–" : "€ " + v.toFixed(2).replace(".", ",");
const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[®™]/g, "");
const tokens = s => norm(s).split(/[^a-z0-9]+/).filter(t => t.length > 1 || /\d/.test(t));
const STOP = new Set(["de", "het", "een", "en", "met", "van", "voor", "per", "in", "of", "x", "g", "kg", "ml", "cl", "l", "st", "stuk", "stuks"]);
const keyTokens = s => tokens(typeof expand === 'function' ? expand(s) : s).filter(t => !STOP.has(t) && !/^\d+([.,]\d+)?$/.test(t));
const storeDot = s => `<i class="dot" style="background:var(--c-${s})"></i>`;
const storeName = (s, short) => short ? (STORES[s].short || STORES[s].name) : STORES[s].name;
const fmtDate = iso => new Date(iso).toLocaleDateString("nl-BE", { day: "numeric", month: "short" });
const ppuText = p => p.ppu != null && p.unit ? `${eur(p.ppu)}/${UNIT_LABEL[p.unit] || p.unit}` : "";
const uid = () => Math.random().toString(36).slice(2, 10);

function haystack(p) { return p._h || (p._h = norm(`${p.brand} ${p.name} ${p.category}`)); }

/** Score 0..1: welk deel van de zoekwoorden komt voor in het product.
    Nederlandse samenstellingen: het laatste deel bepaalt wat het is, dus
    "roomboter" telt voor "boter", maar "botercroissant" nauwelijks. */
function wordScore(words, t) {
  let best = 0;
  for (const w of words) {
    if (w === t) return 1;
    if (t.length >= 3 && w.endsWith(t)) best = Math.max(best, 0.9);       // roomboter ~ boter
    else if (w.startsWith(t) && w.length - t.length <= 2) best = Math.max(best, 0.95); // banaan ~ bananen-achtige meervouden
    else if (w.startsWith(t)) best = Math.max(best, t.length >= 4 ? 0.55 : 0.4); // botercroissant ~ boter
    else if (t.length >= 5 && w.includes(t)) best = Math.max(best, 0.5);
    else if (t.length >= 5 && singular(w) === singular(t)) best = Math.max(best, 0.95);
  }
  return best;
}
const singular = w => w.replace(/(en|s|'s)$/, "").replace(/(aa|ee|oo|uu)([^aeiou])$/, (m, v, c) => v[0] + c);
const AFTER = new Set(["met", "in", "op", "voor", "uit", "zonder", "en"]);
function matchScore(p, qTokens) {
  if (!qTokens.length) return 0;
  const words = p._w || (p._w = haystack(p).split(/[^a-z0-9]+/).filter(Boolean));
  const nameWords = p._nw || (p._nw = norm(p.name.replace(/&/g, " en ")).split(/[^a-z0-9]+/).filter(Boolean));
  // deel vóór "met/in/op…" = wat het product ís; daarna = bijzaak ("Macaroni met kaas")
  const cut = nameWords.findIndex(w => AFTER.has(w));
  const head = cut > 0 ? nameWords.slice(0, cut) : nameWords;
  const brandWords = p._bw || (p._bw = norm(p.brand).split(/[^a-z0-9]+/).filter(Boolean));
  let s = 0, n = 0;
  for (const t of qTokens) {
    s += wordScore(words, t);
    n += Math.max(wordScore(head, t), wordScore(brandWords, t) * 0.8, wordScore(nameWords, t) * 0.5);
  }
  return (s / qTokens.length) * 0.5 + (n / qTokens.length) * 0.5;
}
/** Veelgebruikte andere woorden voor hetzelfde product. */
const SYNONYMS = { "wc papier": "toiletpapier", "wcpapier": "toiletpapier", "keukenrol": "keukenpapier",
  "frisdrank": "cola", "choco": "hazelnootpasta", "appelsiensap": "sinaasappelsap", "fruitsap": "sap", "jam": "confituur", "appelsienen": "sinaasappels",
  "aardappels": "aardappelen", "patatten": "aardappelen", "frieten": "frietjes", "friet": "frietjes",
  "slagroom": "room", "boterhammen": "brood" };
const expand = q => { const n = norm(q).trim(); return SYNONYMS[n] || n; };

// ---------- Data laden ----------
async function loadData() {
  const get = f => fetch("data/" + f, { cache: "no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null);
  const [products, meta, history] = await Promise.all([get("products.json"), get("meta.json"), get("history.json")]);
  state.products = products || [];
  state.meta = meta || {};
  state.history = history || {};
  state.byId = new Map(state.products.map(p => [p.id, p]));
}

// ---------- Navigatie ----------
function show(view) {
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === "view-" + view));
  document.querySelectorAll(".tabs button").forEach(b => b.classList.toggle("active", b.dataset.view === view));
  ({ zoeken: renderSearch, lijstje: renderList, promos: renderPromos, dalingen: renderDrops })[view]();
  window.scrollTo(0, 0);
  location.hash = view;
}

// ---------- Kaartjes ----------
function card(p, extra = "") {
  const img = p.image ? `<img loading="lazy" src="${esc(p.image)}" alt="" onerror="this.outerHTML='<div class=noimg>🛒</div>'">` : `<div class="noimg">🛒</div>`;
  const promo = p.promo ? `<span class="tag promo">${esc(p.promo)}</span>` : "";
  return `<button class="card" data-pid="${esc(p.id)}">
    ${img}
    <div class="info">
      <div class="name">${p.brand ? esc(p.brand) + " · " : ""}${esc(p.name)}</div>
      <div class="meta">${storeDot(p.store)}${storeName(p.store)}${p.size ? " · " + esc(p.size) : ""}</div>
      <div class="meta">${promo}${extra}</div>
    </div>
    <div class="prices">
      <div>${p.oldPrice && p.oldPrice > p.price ? `<span class="old">${eur(p.oldPrice)}</span>` : ""}<span class="price">${eur(p.price)}</span></div>
      <div class="ppu">${ppuText(p)}</div>
    </div>
  </button>`;
}

function chips(el, set, onChange) {
  const auto = Object.keys(STORES).filter(s => STORES[s].auto && state.enabled.includes(s));
  el.innerHTML = auto.map(s => `<button class="chip ${set.has(s) ? "on" : ""}" data-s="${s}">${storeDot(s)}${storeName(s)}</button>`).join("");
  el.onclick = e => {
    const b = e.target.closest(".chip"); if (!b) return;
    set.has(b.dataset.s) ? set.delete(b.dataset.s) : set.add(b.dataset.s);
    b.classList.toggle("on"); onChange();
  };
}

// ---------- Zoeken ----------
function searchProducts(q, { storesSet, onlyPromo = false, sort = "ppu", limit = 80 } = {}) {
  const qt = keyTokens(q).length ? keyTokens(q) : tokens(q);
  let res = state.products.filter(p => state.enabled.includes(p.store));
  if (storesSet && storesSet.size) res = res.filter(p => storesSet.has(p.store));
  if (onlyPromo) res = res.filter(p => p.promo);
  if (qt.length) {
    res = res.map(p => [p, matchScore(p, qt)]).filter(([, s]) => s >= 0.7);
    const best = Math.max(0, ...res.map(([, s]) => s));
    res = res.filter(([, s]) => s >= best - 0.15).map(([p, s]) => (p._score = s, p));
  } else if (!onlyPromo) return [];
  // meest voorkomende eenheid eerst, zodat €/kg naast €/kg staat
  const cmp = {
    ppu: (a, b) => (a.ppu ?? 1e9) - (b.ppu ?? 1e9),
    price: (a, b) => a.price - b.price,
    relevance: (a, b) => (b._score || 0) - (a._score || 0) || a.price - b.price,
  }[sort];
  if (sort === "ppu") {
    const count = {}; res.forEach(p => count[p.unit] = (count[p.unit] || 0) + 1);
    res.sort((a, b) => (count[b.unit] || 0) - (count[a.unit] || 0) || cmp(a, b));
  } else res.sort(cmp);
  return res.slice(0, limit);
}

let searchTimer;
function renderSearch() {
  chips($("#store-filter"), state.filterStores, renderResults);
  renderResults();
}
function renderResults() {
  const q = $("#q").value.trim();
  const onlyPromo = $("#only-promo").checked;
  const res = searchProducts(q, { storesSet: state.filterStores, onlyPromo, sort: $("#sort").value });
  const hint = $("#search-hint");
  if (!state.products.length) {
    hint.textContent = "Nog geen prijsgegevens geladen. De eerste update gebeurt vannacht.";
    $("#results").innerHTML = ""; return;
  }
  if (!q && !onlyPromo) {
    const m = state.meta.updated ? `Prijzen bijgewerkt op ${new Date(state.meta.updated).toLocaleString("nl-BE", { dateStyle: "medium", timeStyle: "short" })}` : "";
    hint.innerHTML = `${state.products.length.toLocaleString("nl-BE")} producten van Aldi en Lidl. ${m}`;
    $("#results").innerHTML = `<div class="empty">Typ wat je zoekt, bv. <b>koffie</b>, <b>halfvolle melk</b> of <b>spaghetti</b>.</div>`;
    return;
  }
  const units = new Set(res.map(p => p.unit).filter(Boolean));
  hint.textContent = res.length ? `${res.length}${res.length === 80 ? "+" : ""} resultaten` + (units.size > 1 ? " · let op: verschillende eenheden (kg, l, stuk)" : "") : "Niets gevonden. Probeer een ander woord.";
  const cheapest = res.find(p => p.ppu != null);
  $("#results").innerHTML = res.map(p => card(p, p === cheapest && $("#sort").value === "ppu" ? `<span class="tag best">Goedkoopst</span>` : "")).join("");
}

// ---------- Detailvenster ----------
function openSheet(html) {
  $("#sheet-body").innerHTML = html;
  const d = $("#sheet"); if (!d.open) d.showModal();
}
function closeSheet() { $("#sheet").close(); }

function historyChart(id) {
  const h = (state.history[id] || []).slice();
  if (!h.length) return `<p class="hint">Nog geen prijsgeschiedenis.</p>`;
  const today = new Date().toISOString().slice(0, 10);
  if (h[h.length - 1][0] !== today) h.push([today, h[h.length - 1][1]]);
  if (h.length < 2) return `<p class="hint">Prijsgeschiedenis wordt opgebouwd vanaf ${fmtDate(h[0][0])}.</p>`;
  const W = 320, H = 150, P = { l: 38, r: 8, t: 10, b: 20 };
  const t0 = new Date(h[0][0]).getTime(), t1 = new Date(h[h.length - 1][0]).getTime() || t0 + 1;
  const prices = h.map(x => x[1]); let lo = Math.min(...prices), hi = Math.max(...prices);
  if (hi === lo) { lo *= 0.9; hi *= 1.1; }
  const x = d => P.l + (W - P.l - P.r) * ((new Date(d).getTime() - t0) / Math.max(1, t1 - t0));
  const y = v => P.t + (H - P.t - P.b) * (1 - (v - lo) / (hi - lo));
  let path = `M${x(h[0][0])},${y(h[0][1])}`;
  for (let i = 1; i < h.length; i++) path += ` H${x(h[i][0])} V${y(h[i][1])}`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Prijsverloop">
    <line x1="${P.l}" x2="${W - P.r}" y1="${y(hi)}" y2="${y(hi)}" stroke="var(--line)"/>
    <line x1="${P.l}" x2="${W - P.r}" y1="${y(lo)}" y2="${y(lo)}" stroke="var(--line)"/>
    <text x="${P.l - 4}" y="${y(hi) + 3}" text-anchor="end">${eur(hi)}</text>
    <text x="${P.l - 4}" y="${y(lo) + 3}" text-anchor="end">${eur(lo)}</text>
    <text x="${P.l}" y="${H - 4}">${fmtDate(h[0][0])}</text>
    <text x="${W - P.r}" y="${H - 4}" text-anchor="end">vandaag</text>
    <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2.2"/>
  </svg>
  <p class="hint">Laagste: ${eur(Math.min(...prices))} · Hoogste: ${eur(Math.max(...prices))}</p>`;
}

function openProduct(id) {
  const p = state.byId.get(id); if (!p) return;
  const watching = state.watch.includes(id);
  const alts = findMatches(p.name, p.unit, p.store).slice(0, 4);
  openSheet(`
    <div class="sheet-head">
      ${p.image ? `<img src="${esc(p.image)}" alt="" onerror="this.remove()">` : ""}
      <div style="flex:1;min-width:0">
        <h2>${p.brand ? esc(p.brand) + " · " : ""}${esc(p.name)}</h2>
        <div class="meta">${storeDot(p.store)} ${storeName(p.store)}${p.size ? " · " + esc(p.size) : ""}</div>
        <div style="margin-top:6px">${p.oldPrice && p.oldPrice > p.price ? `<span class="old">${eur(p.oldPrice)}</span>` : ""}<span class="price">${eur(p.price)}</span> <span class="ppu">${ppuText(p)}</span></div>
        ${p.promo ? `<div style="margin-top:4px"><span class="tag promo">${esc(p.promo)}</span></div>` : ""}
      </div>
      <button class="btn ghost close" data-act="close" aria-label="Sluiten">✕</button>
    </div>
    ${historyChart(id)}
    <div class="btn-row">
      <button class="btn primary" data-act="add" data-pid="${esc(id)}">+ Op mijn lijstje</button>
      <button class="btn" data-act="watch" data-pid="${esc(id)}">${watching ? "★ Volg ik" : "☆ Volg prijs"}</button>
      <a class="btn" href="${esc(p.url)}" target="_blank" rel="noopener">Bekijk bij ${storeName(p.store)} ↗</a>
    </div>
    ${alts.length ? `<h2 class="sub">Vergelijkbaar in andere winkels</h2><div class="cards">${alts.map(a => card(a)).join("")}</div>` : ""}
  `);
}

// ---------- Matching tussen winkels ----------
/** Zoek gelijkaardige producten (in andere winkels), goedkoopste per eenheid eerst. */
function findMatches(term, unit, excludeStore, onlyStore) {
  const qt = keyTokens(term).slice(0, 5);
  if (!qt.length) return [];
  let res = state.products.filter(p => p.store !== excludeStore && (!onlyStore || p.store === onlyStore) && state.enabled.includes(p.store));
  res = res.map(p => [p, matchScore(p, qt)]).filter(([, s]) => s >= 0.6);
  if (unit) res = res.filter(([p]) => !p.unit || p.unit === unit);
  const best = Math.max(0, ...res.map(([, s]) => s));
  return res.filter(([, s]) => s >= Math.max(0.6, best - 0.2))
    .sort((a, b) => (b[1] - a[1]) * 2 + ((a[0].ppu ?? a[0].price) - (b[0].ppu ?? b[0].price)) / Math.max(1, Math.abs(a[0].ppu ?? a[0].price) + Math.abs(b[0].ppu ?? b[0].price)))
    .map(([p]) => p);
}
/** Meest voorkomende eenheid bij de beste treffers (zodat we kg met kg vergelijken). */
function guessUnit(term) {
  const qt = keyTokens(term); if (!qt.length) return null;
  const scored = state.products.map(p => [p, matchScore(p, qt)]).filter(([, s]) => s >= 0.85);
  const count = {}; scored.forEach(([p]) => p.unit && (count[p.unit] = (count[p.unit] || 0) + 1));
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}
/** Beste match voor één winkel: goede tekstmatch, dan laagste prijs per eenheid. */
function autoPick(term, unit, s) {
  const qt = keyTokens(term);
  let c = state.products.filter(p => p.store === s).map(p => [p, matchScore(p, qt)]).filter(([, sc]) => sc >= 0.8);
  if (unit && c.some(([p]) => p.unit === unit)) c = c.filter(([p]) => p.unit === unit);
  if (!c.length) return null;
  const top = Math.max(...c.map(([, sc]) => sc));
  let good = c.filter(([, sc]) => sc >= top - 0.05).map(([p]) => p);
  // geen grootverpakking kiezen als er een gewone verpakking is (12 x 1 l vs 1 l)
  const qty = p => p.ppu ? p.price / p.ppu : null;
  const minQ = Math.min(...good.map(qty).filter(Boolean));
  if (isFinite(minQ)) good = good.filter(p => !qty(p) || qty(p) <= minQ * 3);
  good.sort((a, b) => (a.ppu ?? a.price) - (b.ppu ?? b.price));
  return good[0].id;
}

// ---------- Lijstje ----------
function simplifyName(p) {
  // "CÔTE D'OR Mini roc" -> "cote d'or mini roc"; houd het kort voor matching
  return `${p.brand && !norm(p.name).includes(norm(p.brand)) ? p.brand + " " : ""}${p.name}`.replace(/\s+/g, " ").trim();
}
function addToList({ term, product }) {
  const it = { id: uid(), term: term || simplifyName(product), qty: 1, done: false, picks: {}, manual: {}, unit: product?.unit || null };
  if (!it.unit) it.unit = guessUnit(it.term);
  if (product) it.picks[product.store] = product.id;
  for (const s of Object.keys(STORES)) {
    if (STORES[s].auto && !(s in it.picks)) it.picks[s] = autoPick(it.term, it.unit, s);
  }
  state.list.unshift(it); saveList();
  return it;
}

function offerFor(it, s) {
  if (STORES[s].auto) {
    const p = it.picks[s] && state.byId.get(it.picks[s]);
    return p ? { price: p.price, label: `${p.brand ? p.brand + " " : ""}${p.name}${p.size ? " · " + p.size : ""}`, p } : null;
  }
  const m = it.manual?.[s];
  return m != null ? { price: m, label: "zelf ingevuld" } : null;
}

function computeTotals(items) {
  const stores = Object.keys(STORES).filter(s => state.enabled.includes(s));
  const rows = stores.map(s => {
    let total = 0, n = 0;
    for (const it of items) { const o = offerFor(it, s); if (o) { total += o.price * it.qty; n++; } }
    return { s, total, n };
  }).filter(r => r.n > 0);
  // beste combinatie van twee winkels
  let split = null;
  for (let i = 0; i < stores.length; i++) for (let j = i + 1; j < stores.length; j++) {
    let total = 0, n = 0; const where = { [stores[i]]: [], [stores[j]]: [] };
    for (const it of items) {
      const a = offerFor(it, stores[i]), b = offerFor(it, stores[j]);
      const best = !a ? (b ? [stores[j], b] : null) : !b ? [stores[i], a] : (a.price <= b.price ? [stores[i], a] : [stores[j], b]);
      if (best) { total += best[1].price * it.qty; n++; where[best[0]].push(it.term); }
    }
    if (where[stores[i]].length && where[stores[j]].length && (!split || n > split.n || (n === split.n && total < split.total)))
      split = { a: stores[i], b: stores[j], total, n, where };
  }
  return { rows, split };
}

function renderListBadge() {
  const open = state.list.filter(i => !i.done).length;
  $("#badge-list").textContent = open || "";
}

function renderList() {
  const items = state.list;
  const active = items.filter(i => !i.done);
  if (!items.length) {
    $("#totals").innerHTML = "";
    $("#list").innerHTML = `<div class="empty">Je lijstje is leeg.<br>Typ hierboven iets, of tik bij een zoekresultaat op <b>+ Op mijn lijstje</b>.</div>`;
    return;
  }
  const { rows, split } = computeTotals(active);
  const full = rows.filter(r => r.n === active.length).sort((a, b) => a.total - b.total);
  const max = Math.max(...rows.map(r => r.total), 1);
  const bestFull = full[0];
  rows.sort((a, b) => b.n - a.n || a.total - b.total);
  $("#totals").innerHTML = active.length ? `<div class="totals">
    <h3>Totaal per winkel (${active.length} producten)</h3>
    ${rows.map(r => `<div class="tot-row">
      <span style="width:92px;display:flex;align-items:center;gap:6px">${storeDot(r.s)}${storeName(r.s, true)}</span>
      <span class="bar"><i style="width:${(r.total / max) * 100}%"></i></span>
      <span class="cov">${r.n}/${active.length}</span>
      <span class="amt">${eur(r.total)}</span>
      ${bestFull && r.s === bestFull.s ? `<span class="tag best">Goedkoopst</span>` : ""}
    </div>`).join("")}
    ${!full.length ? `<p class="hint">Geen enkele winkel heeft alles. Vul ontbrekende prijzen aan door op een product te tikken.</p>` : ""}
    ${split && (!bestFull || split.total < bestFull.total - 0.01) && split.n >= (bestFull?.n || 0) ? `<div class="split">💡 <b>Slimst gesplitst:</b> ${storeName(split.a)} + ${storeName(split.b)} = <b>${eur(split.total)}</b>${bestFull ? ` (je bespaart ${eur(bestFull.total - split.total)})` : ` voor ${split.n}/${active.length} producten`}<br>
      <small>${storeName(split.a)}: ${split.where[split.a].map(esc).join(", ")}<br>${storeName(split.b)}: ${split.where[split.b].map(esc).join(", ")}</small></div>` : ""}
  </div>` : "";

  const enabled = Object.keys(STORES).filter(s => state.enabled.includes(s));
  $("#list").innerHTML = items.map(it => {
    const offers = enabled.map(s => [s, offerFor(it, s)]);
    const min = Math.min(...offers.filter(o => o[1]).map(o => o[1].price));
    return `<div class="item ${it.done ? "done" : ""}" data-iid="${it.id}">
      <div class="item-head">
        <input type="checkbox" data-act="done" ${it.done ? "checked" : ""} aria-label="Afvinken">
        <span class="t">${esc(it.term)}</span>
        <span class="qty"><button data-act="minus" aria-label="Minder">−</button><span>${it.qty}</span><button data-act="plus" aria-label="Meer">+</button></span>
      </div>
      ${it.done ? "" : `<div class="offers">${offers.filter(([s, o]) => STORES[s].auto || o).map(([s, o]) => `<div class="offer ${o && o.price === min ? "cheapest" : ""}" data-act="pick" data-s="${s}">
        <span class="s">${storeDot(s)}${storeName(s, true)}</span>
        <span class="p">${o ? esc(o.label) : `<span class="none">${STORES[s].auto ? "niet gevonden – tik om te kiezen" : "tik om prijs in te vullen"}</span>`}</span>
        <span class="v">${o ? eur(o.price * it.qty) : ""}</span>
      </div>`).join("")}</div>
      ${offers.some(([s, o]) => !STORES[s].auto && !o) ? `<div class="manual-add">Prijs invullen: ${offers.filter(([s, o]) => !STORES[s].auto && !o).map(([s]) => `<button class="chip" data-act="pick" data-s="${s}">${storeDot(s)}${storeName(s, true)}</button>`).join("")}</div>` : ""}`}
    </div>`;
  }).join("") + `<div class="btn-row"><button class="btn small" data-act="clear-done">Afgevinkte verwijderen</button><button class="btn small" data-act="rematch">Opnieuw matchen</button></div>`;
}

function openPicker(itemId, s) {
  const it = state.list.find(i => i.id === itemId); if (!it) return;
  if (!STORES[s].auto) {
    openSheet(`<div class="sheet-head"><h2>${storeDot(s)} ${storeName(s)}: ${esc(it.term)}</h2><button class="btn ghost close" data-act="close">✕</button></div>
      <p class="hint">${storeName(s)} kan niet automatisch opgehaald worden (de site blokkeert automatische toegang). Vul de prijs in die je in de winkel of folder ziet; ze blijft bewaard op dit toestel.</p>
      <label class="field">Prijs per stuk (€)<input id="manual-price" type="text" inputmode="decimal" placeholder="bv. 1,99" value="${it.manual?.[s] ?? ""}"></label>
      <div class="btn-row"><button class="btn primary" data-act="save-manual" data-iid="${it.id}" data-s="${s}">Opslaan</button>
      ${it.manual?.[s] != null ? `<button class="btn" data-act="clear-manual" data-iid="${it.id}" data-s="${s}">Wissen</button>` : ""}</div>`);
    setTimeout(() => $("#manual-price")?.focus(), 50);
    $("#manual-price").onkeydown = e => { if (e.key === "Enter") $("[data-act=save-manual]").click(); };
    return;
  }
  const cands = searchProducts(it.term, { storesSet: new Set([s]), sort: "ppu", limit: 30 });
  const more = findMatches(it.term, null, null, s).filter(p => !cands.includes(p)).slice(0, 20);
  const all = [...cands, ...more];
  openSheet(`<div class="sheet-head"><h2>${storeDot(s)} Kies bij ${storeName(s)}</h2><button class="btn ghost close" data-act="close">✕</button></div>
    <input id="pick-q" class="field" style="width:100%;padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--bg)" type="search" value="${esc(it.term)}" placeholder="Zoek bij ${storeName(s)}">
    <div class="cand" id="cand">${all.map(p => card(p)).join("") || `<div class="empty">Niets gevonden.</div>`}</div>
    <div class="btn-row"><button class="btn small" data-act="pick-none" data-iid="${it.id}" data-s="${s}">Niet kopen bij ${storeName(s)}</button></div>`);
  $("#sheet").dataset.pick = JSON.stringify({ iid: it.id, s });
  $("#pick-q").oninput = e => {
    const r = searchProducts(e.target.value, { storesSet: new Set([s]), sort: "ppu", limit: 40 });
    $("#cand").innerHTML = r.map(p => card(p)).join("") || `<div class="empty">Niets gevonden.</div>`;
  };
}

// ---------- Promo's ----------
function renderPromos() {
  chips($("#promo-store-filter"), state.promoStores, renderPromoList);
  renderPromoList();
}
function renderPromoList() {
  let res = state.products.filter(p => p.promo && state.enabled.includes(p.store));
  if (state.promoStores.size) res = res.filter(p => state.promoStores.has(p.store));
  const pct = p => p.oldPrice && p.oldPrice > p.price ? 1 - p.price / p.oldPrice : 0;
  res.sort((a, b) => pct(b) - pct(a));
  $("#promos").innerHTML = res.length ? res.slice(0, 200).map(p => card(p, pct(p) ? `<span class="tag good">bespaar ${eur(p.oldPrice - p.price)}</span>` : "")).join("")
    : `<div class="empty">Geen promoties gevonden.</div>`;
}

// ---------- Prijsdalingen ----------
function drops(days = 14) {
  const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const out = [];
  for (const [id, h] of Object.entries(state.history)) {
    if (h.length < 2) continue;
    const [d, now] = h[h.length - 1], prev = h[h.length - 2][1];
    const p = state.byId.get(id);
    if (p && d >= since && now < prev && state.enabled.includes(p.store)) out.push({ p, prev, now, d, pct: 1 - now / prev });
  }
  return out.sort((a, b) => b.pct - a.pct);
}
function dropExtra(x) { return `<span class="tag good">was ${eur(x.prev)} · −${Math.round(x.pct * 100)}%</span> <span>${fmtDate(x.d)}</span>`; }
function renderDrops() {
  const all = drops();
  const watched = state.watch.map(id => state.byId.get(id)).filter(Boolean);
  const watchedDrops = new Map(all.filter(x => state.watch.includes(x.p.id)).map(x => [x.p.id, x]));
  $("#watch-drops").innerHTML = `<h2 class="sub">⭐ Producten die je volgt</h2>` + (watched.length
    ? `<div class="cards">${watched.map(p => card(p, watchedDrops.has(p.id) ? dropExtra(watchedDrops.get(p.id)) : "")).join("")}</div>`
    : `<p class="hint">Tik bij een product op <b>☆ Volg prijs</b>. Wordt het goedkoper, dan zie je dat hier en krijgt dit tabblad een rood bolletje.</p>`);
  $("#drops").innerHTML = all.length ? all.slice(0, 150).map(x => card(x.p, dropExtra(x))).join("")
    : `<div class="empty">Nog geen prijsdalingen. De geschiedenis wordt elke nacht aangevuld.</div>`;
  // markeer als gezien
  store.set("seenDrops", all.filter(x => state.watch.includes(x.p.id)).map(x => x.p.id + x.d));
  renderDropBadge();
}
function renderDropBadge() {
  const seen = new Set(store.get("seenDrops", []));
  const n = drops().filter(x => state.watch.includes(x.p.id) && !seen.has(x.p.id + x.d)).length;
  $("#badge-drops").textContent = n || "";
}

// ---------- Instellingen ----------
function openSettings() {
  const m = state.meta.stores || {};
  openSheet(`<div class="sheet-head"><h2>Instellingen</h2><button class="btn ghost close" data-act="close">✕</button></div>
    <p class="hint">Kies welke winkels je wil zien.</p>
    ${Object.entries(STORES).map(([s, o]) => `<label class="settings-store">
      <input type="checkbox" data-store-toggle="${s}" ${state.enabled.includes(s) ? "checked" : ""}> ${storeDot(s)} ${o.name}
      <small>${o.auto ? (m[s]?.count ? `${m[s].count} producten · ${m[s].updated}` : "nog niet opgehaald") : "prijzen zelf invullen"}${m[s]?.error ? `<br><span style="color:var(--promo)">${esc(m[s].error)}</span>` : ""}</small>
    </label>`).join("")}
    <h2 class="sub">Over de gegevens</h2>
    <p class="hint">Prijzen van <b>Aldi</b> en <b>Lidl</b> worden elke nacht automatisch opgehaald van hun openbare websites.
    Lidl zet online vooral de actuele en wekelijkse producten, dus niet het volledige assortiment.
    <b>Colruyt, Delhaize, Carrefour en Albert Heijn</b> blokkeren automatische toegang; daarvoor vul je zelf prijzen in op je lijstje.
    Prijzen kunnen per winkel verschillen; controleer altijd in de winkel.</p>
    <div class="btn-row"><button class="btn small" data-act="export">Lijstje exporteren</button><button class="btn small" data-act="import">Lijstje importeren</button></div>`);
}

// ---------- Gebeurtenissen ----------
document.addEventListener("click", e => {
  const t = e.target.closest("[data-act], [data-pid], [data-view]");
  if (!t) return;
  const act = t.dataset.act;
  const itemEl = t.closest("[data-iid]");
  const item = itemEl && state.list.find(i => i.id === itemEl.dataset.iid);

  if (t.dataset.view && t.closest(".tabs")) return show(t.dataset.view);
  if (act === "close") return closeSheet();
  if (act === "add") {
    const p = state.byId.get(t.dataset.pid);
    addToList({ product: p }); closeSheet();
    toast(`Toegevoegd aan je lijstje`); return;
  }
  if (act === "watch") {
    const id = t.dataset.pid;
    state.watch = state.watch.includes(id) ? state.watch.filter(x => x !== id) : [...state.watch, id];
    store.set("watch", state.watch);
    t.textContent = state.watch.includes(id) ? "★ Volg ik" : "☆ Volg prijs"; return;
  }
  if (act === "plus" && item) { item.qty++; saveList(); return renderList(); }
  if (act === "minus" && item) { item.qty > 1 ? item.qty-- : state.list.splice(state.list.indexOf(item), 1); saveList(); return renderList(); }
  if (act === "pick" && item) return openPicker(item.id, t.dataset.s);
  if (act === "clear-done") { state.list = state.list.filter(i => !i.done); saveList(); return renderList(); }
  if (act === "rematch") {
    state.list.forEach(it => Object.keys(STORES).forEach(s => { if (STORES[s].auto && !it.locked?.[s]) it.picks[s] = autoPick(it.term, it.unit, s); }));
    saveList(); return renderList();
  }
  if (act === "save-manual" || act === "clear-manual") {
    const it = state.list.find(i => i.id === t.dataset.iid);
    const v = parseFloat(String($("#manual-price")?.value || "").replace(",", "."));
    it.manual = it.manual || {};
    if (act === "save-manual" && !isNaN(v)) it.manual[t.dataset.s] = Math.round(v * 100) / 100; else delete it.manual[t.dataset.s];
    saveList(); closeSheet(); return renderList();
  }
  if (act === "pick-none") {
    const it = state.list.find(i => i.id === t.dataset.iid);
    it.picks[t.dataset.s] = null; (it.locked = it.locked || {})[t.dataset.s] = true;
    saveList(); closeSheet(); return renderList();
  }
  if (act === "export") {
    const blob = new Blob([JSON.stringify({ list: state.list, watch: state.watch }, null, 1)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "mijn-lijstje.json" });
    a.click(); return;
  }
  if (act === "import") {
    const inp = Object.assign(document.createElement("input"), { type: "file", accept: ".json,application/json" });
    inp.onchange = async () => {
      try { const d = JSON.parse(await inp.files[0].text());
        if (Array.isArray(d.list)) { state.list = d.list; saveList(); }
        if (Array.isArray(d.watch)) { state.watch = d.watch; store.set("watch", state.watch); }
        toast("Lijstje geïmporteerd"); closeSheet();
      } catch { toast("Dat bestand kon niet gelezen worden"); }
    };
    inp.click(); return;
  }
  if (t.dataset.pid) {
    const pick = $("#sheet").open && $("#sheet").dataset.pick && t.closest("#cand");
    if (pick) {
      const { iid, s } = JSON.parse($("#sheet").dataset.pick);
      const it = state.list.find(i => i.id === iid);
      it.picks[s] = t.dataset.pid; (it.locked = it.locked || {})[s] = true;
      if (!it.unit) it.unit = state.byId.get(t.dataset.pid)?.unit || null;
      saveList(); closeSheet(); return renderList();
    }
    return openProduct(t.dataset.pid);
  }
});
document.addEventListener("change", e => {
  if (e.target.dataset.act === "done") {
    const it = state.list.find(i => i.id === e.target.closest("[data-iid]").dataset.iid);
    it.done = e.target.checked; saveList(); renderList();
  }
  if (e.target.dataset.storeToggle) {
    const s = e.target.dataset.storeToggle;
    state.enabled = e.target.checked ? [...new Set([...state.enabled, s])] : state.enabled.filter(x => x !== s);
    store.set("enabled", state.enabled);
    show(location.hash.slice(1) || "zoeken");
  }
});
$("#sheet").addEventListener("close", () => { delete $("#sheet").dataset.pick; });
$("#sheet").addEventListener("click", e => { if (e.target === $("#sheet")) closeSheet(); });
$("#q").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(renderResults, 150); });
$("#only-promo").addEventListener("change", renderResults);
$("#sort").addEventListener("change", renderResults);
$("#btn-settings").addEventListener("click", openSettings);
function addTyped() {
  const v = $("#new-item").value.trim(); if (!v) return;
  addToList({ term: v });
  $("#new-item").value = ""; renderList();
}
$("#btn-add-item").addEventListener("click", addTyped);
$("#new-item").addEventListener("keydown", e => { if (e.key === "Enter") addTyped(); });

let toastTimer;
function toast(msg) {
  let el = $("#toast");
  if (!el) { el = Object.assign(document.createElement("div"), { id: "toast" });
    el.style.cssText = "position:fixed;left:50%;bottom:calc(84px + env(safe-area-inset-bottom));transform:translateX(-50%);background:var(--text);color:var(--bg);padding:8px 14px;border-radius:10px;font-size:.9rem;z-index:20;transition:opacity .3s";
    document.body.appendChild(el); }
  el.textContent = msg; el.style.opacity = 1;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.style.opacity = 0, 1800);
}

// ---------- Start ----------
(async function init() {
  await loadData();
  // verdwenen producten opnieuw matchen
  let changed = false;
  for (const it of state.list) for (const s of Object.keys(STORES)) {
    if (STORES[s].auto && it.picks[s] && !state.byId.has(it.picks[s])) { it.picks[s] = autoPick(it.term, it.unit, s); changed = true; }
  }
  if (changed) saveList();
  renderListBadge(); renderDropBadge();
  show(["zoeken", "lijstje", "promos", "dalingen"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "zoeken");
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
