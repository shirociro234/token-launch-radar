const rows = window.RADAR || [];
const meta = window.RADAR_META || {};
const byId = (id) => document.getElementById(id);
const chains = [...new Set(rows.flatMap((r) => r.chains))].sort();
const cats = [...new Set(rows.map((r) => r.category || "Unknown"))].sort();
for (const c of chains) { const o = document.createElement("option"); o.value = c; o.textContent = c; byId("chain").appendChild(o); }
for (const c of cats) { const o = document.createElement("option"); o.value = c; o.textContent = c; byId("cat").appendChild(o); }
function money(n) { return "$" + Number(n).toLocaleString("en-US"); }
function pct(r) { return r.change_7d === null ? "n/a" : (r.change_7d > 0 ? "+" : "") + r.change_7d + "%"; }
function stats() {
  const tvl = rows.reduce((sum, r) => sum + r.tvl_usd, 0);
  const items = [
    [String(meta.rows_total || rows.length), "pre-token protocols ranked"],
    [`${meta.watchlist_covered || 0}/${meta.watchlist_total || 0}`, "watchlist covered"],
    [money(tvl), "combined TVL"],
    [meta.as_of || "", "snapshot date"],
  ];
  byId("stats").innerHTML = items.map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join("");
}
function showDetail(r) {
  const badge = r.watchlist ? `<span class="badge">watchlist</span>` : "";
  byId("detail").innerHTML = `<h2>${r.name}${badge}</h2>`
    + `<p>Rank ${r.rank} · ${r.category || "Unknown"} · ${r.chains.join(", ")}</p>`
    + `<p>TVL ${money(r.tvl_usd)} · 7d ${pct(r)} · tracked ${r.years_tracked} years${r.listed_at ? " (since " + r.listed_at + ")" : ""}</p>`
    + `<div class="breakdown"><div><span>TVL</span><b>${money(r.tvl_usd)}</b></div>`
    + `<div><span>× growth factor (7d)</span><b>${r.growth_factor}</b></div>`
    + `<div><span>× longevity factor</span><b>${r.age_factor}</b></div>`
    + `<div><span>× model scale</span><b>1.2</b></div>`
    + `<div><span>= implied value</span><b>${money(r.implied_value_usd)}</b></div></div>`
    + `<h3>Farm plan</h3><ol>${r.farm_steps.map((s) => `<li>${s}</li>`).join("")}</ol>`;
}
function chart() {
  const top = rows.slice(0, 10);
  const max = top[0]?.implied_value_usd || 1;
  const bars = top.map((r, i) => `<rect x="170" y="${i * 24}" width="${Math.round(r.implied_value_usd / max * 430)}" height="15" fill="#2dd4bf"></rect><text x="0" y="${i * 24 + 12}" font-size="12" fill="#e8eef7">${r.name.slice(0, 24)}</text><text x="${178 + Math.round(r.implied_value_usd / max * 430)}" y="${i * 24 + 12}" font-size="12" fill="#9fb3cc">${money(r.implied_value_usd)}</text>`).join("");
  byId("chart").innerHTML = `<h2>Top 10 by implied value</h2><svg width="820" height="${top.length * 24 + 8}" role="img">${bars}</svg>`;
}
function render() {
  const q = byId("q").value.trim().toLowerCase();
  let list = rows.filter((r) => (!q || r.name.toLowerCase().includes(q))
    && (!byId("chain").value || r.chains.includes(byId("chain").value))
    && (!byId("cat").value || (r.category || "Unknown") === byId("cat").value));
  const s = byId("sort").value;
  list = [...list].sort((a, b) => s === "tvl" ? b.tvl_usd - a.tvl_usd
    : s === "value" ? b.implied_value_usd - a.implied_value_usd
    : s === "change" ? (b.change_7d ?? -999) - (a.change_7d ?? -999)
    : s === "age" ? b.years_tracked - a.years_tracked
    : a.rank - b.rank);
  byId("count").textContent = `Showing ${list.length} of ${rows.length} protocols. Click a row for its farm plan.`;
  byId("rows").innerHTML = list.map((r) => `<tr data-slug="${r.slug}"><td>${r.rank}</td><td>${r.name}${r.watchlist ? `<span class="badge">watchlist</span>` : ""}</td><td>${r.category || "Unknown"}</td><td>${r.chains.join(", ")}</td><td>${money(r.tvl_usd)}</td><td class="${r.change_7d === null ? "" : r.change_7d >= 0 ? "up" : "down"}">${pct(r)}</td><td>${r.years_tracked}</td><td>${money(r.implied_value_usd)}</td></tr>`).join("");
  for (const tr of document.querySelectorAll("tr[data-slug]")) tr.addEventListener("click", () => showDetail(rows.find((r) => r.slug === tr.dataset.slug)));
}
stats();
chart();
for (const id of ["chain", "cat", "sort"]) byId(id).addEventListener("change", render);
byId("q").addEventListener("input", render);
render();
if (rows[0]) showDetail(rows[0]);
