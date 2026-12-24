"use strict";
/* Center Parcs Prijsopvolger — leest ../data/centerparcs/*.json (bijgewerkt via scraper/centerparcs.py).
   Gevolgde verblijven staan op je toestel (localStorage). */

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const eur = v => v == null ? "–" : "€ " + Math.round(v).toLocaleString("nl-BE");
const DAY = 864e5;
const ms = iso => Date.parse(iso + "T00:00:00Z");
const fmt = (iso, o = { day: "numeric", month: "short", year: "numeric" }) => new Date(ms(iso)).toLocaleDateString("nl-BE", { ...o, timeZone: "UTC" });
const today = new Date().toLocaleDateString("sv-SE");

const loadWatch = () => { try { return JSON.parse(localStorage.getItem("cp:watch")) || []; } catch { return []; } };
const state = { stays: [], history: {}, parks: {}, periods: {}, parties: [], party: null, watch: new Set(loadWatch()) };

// ---------- Rekenen met de geschiedenis ----------
const past = s => s.arrival <= today;
const hist = s => state.history[s.id] || [];
/** Prijs die gold op een bepaalde dag (null = niet te boek, undefined = nog niet gevolgd). */
function priceAt(h, iso) { let v; for (const [d, p] of h) { if (d > iso) break; v = p; } return v; }
function stats(h) {
  const p = h.map(x => x[1]).filter(v => v != null);
  return p.length ? { min: Math.min(...p), max: Math.max(...p), first: p[0], last: p[p.length - 1] } : null;
}
const pct = (a, b) => Math.round((a / b - 1) * 100);
const endDay = s => s.checked < s.arrival ? s.checked : s.arrival;
function change(s) {
  const st = stats(hist(s)); return st && s.price != null ? s.price / st.first - 1 : 0;
}
/** Zelfde periode en park, één per jaar, nieuwste eerst. We vergelijken op het aantal volwassenen en kinderen,
    niet op leeftijd: kinderen worden elk jaar ouder. */
const size = s => s.party.replace(/-k\d+/g, "-k");
function sameStay(s) {
  const years = new Map([[s.year, s]]);
  for (const x of state.stays) {
    if (x.period !== s.period || x.park !== s.park || x.year === s.year || size(x) !== size(s) || !stats(hist(x))) continue;
    const cur = years.get(x.year);
    if (!cur || x.party === s.party || (cur.party !== s.party && x.checked > cur.checked)) years.set(x.year, x);
  }
  return [...years.values()].sort((a, b) => b.year - a.year);
}

// ---------- Personen ----------
const partyId = (adults, ages) => `${adults}v` + [...ages].sort((a, b) => a - b).map(a => `-k${a}`).join("");
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const partyText = p => plural(p.adults, "volwassene", "volwassenen") + (p.children.length
  ? ` + ${plural(p.children.length, "kind", "kinderen")} (${p.children.join(", ").replace(/, (\d+)$/, " en $1")} jaar)` : "");
const partyShort = p => `${p.adults} volw.` + (p.children.length ? ` + ${p.children.length} kind. (${p.children.join(", ")} j)` : "");
function setParty(id) {
  state.party = id; localStorage.setItem("cp:party", JSON.stringify(id));
  $("#f-party").value = id; renderStatus(); renderFilters(); render();
}

function openParty() {
  const cur = state.parties.find(p => p.id === state.party) || { adults: 2, children: [] };
  let adults = cur.adults, ages = [...cur.children];
  const options = (from, to, sel) => Array.from({ length: to - from + 1 }, (_, i) => from + i).map(n => `<option ${n === sel ? "selected" : ""}>${n}</option>`).join("");
  const draw = () => {
    $("#sheet-body").innerHTML = `<div class="sheet-head"><h2 style="flex:1">Personen aanpassen</h2><button class="btn ghost close" data-act="close" aria-label="Sluiten">✕</button></div>
      <div class="ages"><label class="field">Volwassenen<select id="p-adults">${options(1, 8, adults)}</select></label>
        <label class="field">Kinderen<select id="p-kids">${options(0, 6, ages.length)}</select></label></div>
      <div class="ages">${ages.map((a, i) => `<label class="field">Leeftijd kind ${i + 1}<select data-age="${i}">${options(0, 17, a)}</select></label>`).join("")}</div>
      <div id="p-result"></div><div class="btn-row"><button class="btn primary" data-act="apply">Toon prijzen</button></div>`;
  };
  draw();
  $("#sheet-body").onchange = e => {
    const v = Number(e.target.value);
    if (e.target.id === "p-adults") adults = v;
    if (e.target.id === "p-kids") { ages = Array.from({ length: v }, (_, i) => ages[i] ?? 6); draw(); $("#p-kids").focus(); }
    if (e.target.dataset.age) ages[e.target.dataset.age] = v;
    $("#p-result").innerHTML = "";
  };
  $("#sheet-body").onclick = async e => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "close") $("#sheet").close();
    if (act === "apply") {
      const id = partyId(adults, ages);
      if (state.parties.some(p => p.id === id)) { setParty(id); $("#sheet").close(); return; }
      const text = `Volg in de Center Parcs Prijsopvolger (repo supermarkt-vergelijker) ook de prijzen voor ${partyText({ adults, children: [...ages].sort((a, b) => a - b) })}. Voeg dit gezelschap toe in scraper/centerparcs_config.json en haal de prijzen op volgens scraper/CENTERPARCS.md.`;
      $("#p-result").innerHTML = `<p class="warn">Voor deze personen zijn er nog geen prijzen. De app kan ze niet zelf ophalen. Geef deze opdracht aan Claude Code:</p>
        <textarea readonly aria-label="Opdracht voor Claude">${esc(text)}</textarea><div class="btn-row"><button class="btn" data-act="copy">Kopieer opdracht</button></div>`;
    }
    if (act === "copy") {
      const t = $("#p-result textarea");
      try { await navigator.clipboard.writeText(t.value); e.target.textContent = "Gekopieerd ✓"; } catch { t.focus(); t.select(); }
    }
  };
  $("#sheet").showModal();
}

// ---------- Lijst ----------
const periodName = id => state.periods[id] || id;
const parkName = id => state.parks[id] || id;
const changeTag = c => {
  const r = Math.round(c * 100);
  return r < 0 ? `<span class="tag good">▼ ${-r}%</span>` : r > 0 ? `<span class="tag promo">▲ ${r}%</span>` : "";
};

function renderFilters() {
  const period = $("#f-period").value, park = $("#f-park").value;
  const opts = (all, items) => `<option value="">${all}</option>` + items.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
  const uniq = k => [...new Set(state.stays.filter(s => s.party === state.party).map(s => s[k]))];
  $("#f-period").innerHTML = opts("Alle periodes", uniq("period").map(p => [p, periodName(p)]));
  $("#f-park").innerHTML = opts("Alle parken", uniq("park").map(p => [p, parkName(p)]).sort((a, b) => a[1].localeCompare(b[1])));
  // keuze behouden als ze nog bestaat voor deze personen
  $("#f-period").value = period; $("#f-park").value = park;
  if (!$("#f-period").value) $("#f-period").value = "";
  if (!$("#f-park").value) $("#f-park").value = "";
}

function render() {
  const period = $("#f-period").value, park = $("#f-park").value, sort = $("#f-sort").value;
  const list = state.stays.filter(s => s.party === state.party && (!period || s.period === period) && (!park || s.park === park)
    && (!$("#f-watch").checked || state.watch.has(s.id)) && ($("#f-past").checked || !past(s)));
  const price = s => s.price ?? Infinity;
  const by = { date: s => ms(s.arrival), price, night: s => price(s) / s.nights, drop: change }[sort];
  const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  list.sort((a, b) => cmp(by(a), by(b)) || cmp(a.arrival, b.arrival) || cmp(price(a), price(b)));
  $("#stays").innerHTML = list.map(card).join("") ||
    `<p class="empty">${state.stays.length ? "Geen verblijven voor deze filters." : "Nog geen prijzen. Ze verschijnen na de eerste update."}</p>`;
}

function card(s) {
  const st = stats(hist(s)), low = st && st.min < st.max && s.price === st.min;
  return `<button class="card" data-stay="${esc(s.id)}">
    <span class="info">
      <span class="name">${state.watch.has(s.id) ? "★ " : ""}${esc(parkName(s.park))}</span>
      <span class="meta">${esc(periodName(s.period))}</span>
      <span class="meta">${fmt(s.arrival)} · ${s.nights} nachten ${low ? '<span class="tag best">laagste tot nu</span>' : ""}</span>
    </span>
    <span class="prices">
      <span class="price">${s.price != null ? eur(s.price) : "niet te boek"}</span><br>
      ${s.price != null ? `<span class="ppu">${eur(s.price / s.nights)}/nacht</span><br>${changeTag(change(s))}` : ""}
    </span></button>`;
}

// ---------- Detail ----------
function openStay(s) {
  const h = hist(s), st = stats(h);
  // duurt het verblijf niet elk jaar even lang, dan vergelijken we per nacht
  const same = sameStay(s), perNight = same.some(x => x.nights !== s.nights);
  const years = same.map(x => ({ s: x, h: hist(x).map(([d, p]) => [d, p != null && perNight ? p / x.nights : p]) }));
  const days = (ms(s.arrival) - ms(endDay(s))) / DAY;
  $("#sheet-body").innerHTML = `
    <div class="sheet-head"><div style="flex:1"><h2>${esc(parkName(s.park))}</h2>
      <div class="hint" style="margin:0">${esc(periodName(s.period))}<br>${fmt(s.arrival)} · ${s.nights} nachten</div></div>
      <button class="btn ghost close" data-act="close" aria-label="Sluiten">✕</button></div>
    <div class="stats"><div><small>Nu</small><b>${eur(s.price)}</b></div>
      <div><small>Laagste</small><b>${eur(st?.min)}</b></div><div><small>Hoogste</small><b>${eur(st?.max)}</b></div></div>
    <h3 class="sub">Prijsverloop</h3><div id="chart-main"></div>
    <h3 class="sub">Vergelijking met andere jaren</h3>
    ${years.length > 1 ? `${perNight ? `<p class="hint">Prijs per nacht, omdat het aantal nachten verschilt per jaar.</p>` : ""}<div id="chart-years"></div>
      <table><thead><tr><th>Jaar</th><th>${days} dagen vooraf</th><th>Laagste</th><th>Laatste</th></tr></thead><tbody>
      ${years.map(y => { const then = new Date(ms(y.s.arrival) - days * DAY).toISOString().slice(0, 10), q = stats(y.h);
        return `<tr><td>${y.s.year}</td><td>${eur(priceAt(y.h, then))}</td><td>${eur(q.min)}</td><td>${eur(q.last)}</td></tr>`; }).join("")}
      </tbody></table>` : `<p class="hint">Zodra dezelfde periode in een tweede jaar gevolgd wordt, zie je hier de jaren naast elkaar.</p>`}
    <h3 class="sub">Alle prijswijzigingen</h3>
    <table><thead><tr><th>Datum</th><th>Prijs</th><th>Verschil</th></tr></thead><tbody>
    ${h.map(([d, p], i) => { const prev = i ? h[i - 1][1] : null, dif = p != null && prev != null ? p - prev : null;
      return `<tr><td>${fmt(d)}</td><td>${p == null ? "niet te boek" : eur(p)}</td><td>${dif == null ? "" : `<span class="${dif > 0 ? "up" : ""}">${dif > 0 ? "+" : "−"}${eur(Math.abs(dif))} (${pct(p, prev)}%)</span>`}</td></tr>`; }).reverse().join("")}
    </tbody></table>
    <div class="btn-row"><button class="btn primary" data-act="watch">${state.watch.has(s.id) ? "★ Volg ik" : "☆ Volg dit verblijf"}</button></div>`;
  const pts = (x, hh) => { const p = hh.map(([d, v]) => [ms(d), v]); p.push([ms(endDay(x)), hh[hh.length - 1][1]]); return p; };
  if (st) lineChart($("#chart-main"), [{ name: "Prijs", points: pts(s, h) }], t => fmt(new Date(t).toISOString().slice(0, 10)), "Prijsverloop");
  if (years.length > 1) lineChart($("#chart-years"),
    // kleur hoort bij het jaar, niet bij de volgorde; drie opeenvolgende jaren botsen nooit
    years.slice(0, 3).map(y => ({ name: String(y.s.year), color: `var(--s${y.s.year % 3 + 1})`, points: pts(y.s, y.h).map(([t, v]) => [(t - ms(y.s.arrival)) / DAY, v]) })),
    t => t ? `${Math.round(-t)} dagen vooraf` : "aankomst", "Prijs per jaar volgens aantal dagen voor aankomst");
  $("#sheet-body").onclick = e => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "close") $("#sheet").close();
    if (act === "watch") {
      state.watch.has(s.id) ? state.watch.delete(s.id) : state.watch.add(s.id);
      localStorage.setItem("cp:watch", JSON.stringify([...state.watch])); render(); openStay(s);
    }
  };
  $("#sheet-body").onchange = null;
  if (!$("#sheet").open) $("#sheet").showModal();
}

/** Trappenlijn: een prijs geldt tot de volgende wijziging; null onderbreekt de lijn. */
function lineChart(el, series, label, title) {
  const W = 360, H = 180, P = { l: 48, r: 8, t: 10, b: 24 };
  const all = series.flatMap(s => s.points), xs = all.map(p => p[0]), vs = all.map(p => p[1]).filter(v => v != null);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (x0 === x1) { el.innerHTML = `<p class="hint">De grafiek verschijnt zodra er meer dan één dag gevolgd is.</p>`; return; }
  let lo = Math.min(...vs), hi = Math.max(...vs); const pad = (hi - lo) * 0.1 || hi * 0.1; lo = Math.max(0, lo - pad); hi += pad;
  const x = t => P.l + (W - P.l - P.r) * (t - x0) / (x1 - x0), y = v => P.t + (H - P.t - P.b) * (1 - (v - lo) / (hi - lo));
  const path = p => { let d = "", on = false; p.forEach(([t, v], i) => {
    if (on) d += `H${x(t)}`; if (v == null) { on = false; return; }
    if (i < p.length - 1 || on) d += on ? `V${y(v)}` : `M${x(t)},${y(v)}`; on = true; }); return d; };
  const grid = [0, 1, 2].map(i => lo + (hi - lo) * i / 2);
  el.innerHTML = `${series.length > 1 ? `<div class="legend">${series.map(s => `<span><i class="key" style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>` : ""}
    <div class="plot" tabindex="0"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
    ${grid.map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${P.l - 6}" y="${y(v) + 4}" text-anchor="end">${eur(v)}</text>`).join("")}
    <text x="${P.l}" y="${H - 6}">${esc(label(x0))}</text><text x="${W - P.r}" y="${H - 6}" text-anchor="end">${esc(label(x1))}</text>
    ${series.map(s => `<path d="${path(s.points)}" fill="none" stroke="${s.color || "var(--s1)"}" stroke-width="2" stroke-linejoin="round"/>`).join("")}
    <line class="cross" y1="${P.t}" y2="${H - P.b}" stroke="var(--muted)" visibility="hidden"/></svg><div class="tip" hidden></div></div>`;
  const plot = $(".plot", el), cross = $(".cross", el), tip = $(".tip", el), step = x1 - x0 > 5000 ? DAY : 1;
  let cur = x1;
  const showAt = t => {
    cur = Math.min(x1, Math.max(x0, x0 + Math.round((t - x0) / step) * step));
    cross.setAttribute("x1", x(cur)); cross.setAttribute("x2", x(cur)); cross.setAttribute("visibility", "visible");
    const rows = series.map(s => { let v; if (cur <= s.points[s.points.length - 1][0]) for (const [d, p] of s.points) { if (d > cur) break; v = p; }
      return v === undefined ? "" : `<div><i class="key" style="background:${s.color || "var(--s1)"}"></i><b>${v == null ? "niet te boek" : eur(v)}</b>${series.length > 1 ? " " + esc(s.name) : ""}</div>`; }).join("");
    tip.innerHTML = `${rows}<span style="color:var(--muted)">${esc(label(cur))}</span>`; tip.hidden = false;
    const left = x(cur) / W * plot.clientWidth;
    tip.style.left = Math.max(0, left > plot.clientWidth / 2 ? left - tip.offsetWidth - 10 : left + 10) + "px";
  };
  const hide = () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); };
  plot.onpointermove = plot.onpointerdown = e => { const r = plot.getBoundingClientRect(); showAt(x0 + ((e.clientX - r.left) / r.width * W - P.l) / (W - P.l - P.r) * (x1 - x0)); };
  plot.onpointerleave = plot.onblur = hide;
  plot.onfocus = () => showAt(cur);
  plot.onkeydown = e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); showAt(cur + k * step); } };
}

function renderStatus() {
  const p = state.parties.find(x => x.id === state.party), checked = state.stays.filter(s => s.party === p.id).map(s => s.checked).sort().pop();
  const days = checked ? (ms(today) - ms(checked)) / DAY : 0;
  $("#status").innerHTML = (!p.tracked ? `<p class="warn">Deze personen worden niet meer gevolgd. Je ziet de laatst bekende prijzen.</p>`
    : days > 9 ? `<p class="warn">Deze prijzen zijn al ${days} dagen niet bijgewerkt.</p>` : "") +
    `<p class="hint">Goedkoopste cottage volgens Booking.com, inclusief btw en toeristenbelasting. Op centerparcs.be kan de prijs anders zijn.${checked ? `<br>Bijgewerkt op ${fmt(checked)} · ▲▼ sinds de start van het volgen` : ""}</p>`;
}

// ---------- Start ----------
async function start() {
  const get = async (f, d) => { const r = await fetch(`../data/centerparcs/${f}`); if (r.status === 404) return d; if (!r.ok) throw new Error(r.status); return r.json(); };
  try {
    const [d, h] = await Promise.all([get("stays.json", {}), get("history.json", {})]);
    Object.assign(state, { stays: d.stays || [], parks: d.parks || {}, periods: d.periods || {}, history: h });
    state.parties = d.parties || [];
    if (state.parties.length) {
      $("#f-party").innerHTML = state.parties.map(p => `<option value="${esc(p.id)}">${esc(partyShort(p))}</option>`).join("");
      let saved; try { saved = JSON.parse(localStorage.getItem("cp:party")); } catch {}
      state.party = state.parties.some(p => p.id === saved) ? saved : state.parties[0].id;
      $("#f-party").value = state.party; renderStatus();
    }
  } catch { $("#status").innerHTML = `<p class="warn">De prijzen konden niet geladen worden. Probeer het later opnieuw.</p>`; }
  renderFilters(); render();
}
$("#f-party").addEventListener("change", e => setParty(e.target.value));
$("#btn-party").addEventListener("click", openParty);
document.querySelectorAll("#f-period, #f-park, #f-sort, .row-opts input").forEach(el => el.addEventListener("change", render));
$("#stays").addEventListener("click", e => { const c = e.target.closest("[data-stay]"); if (c) openStay(state.stays.find(s => s.id === c.dataset.stay)); });
$("#sheet").addEventListener("click", e => { if (e.target.id === "sheet") $("#sheet").close(); });
start();
