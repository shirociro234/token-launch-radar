const rows = window.RADAR || [];
const byId = (id) => document.getElementById(id);
const chains = [...new Set(rows.flatMap((r) => r.chains))].sort();
const cats = [...new Set(rows.map((r) => r.category || "Unknown"))].sort();
for (const c of chains) { const o = document.createElement("option"); o.value = c; o.textContent = c; byId("chain").appendChild(o); }
for (const c of cats) { const o = document.createElement("option"); o.value = c; o.textContent = c; byId("cat").appendChild(o); }
function money(n) { return "$" + Number(n).toLocaleString("en-US"); }
function showDetail(r) {
  byId("detail").innerHTML = `<h2>${r.name}</h2><p>Rank ${r.rank} · ${r.category || "Unknown"} · ${r.chains.join(", ")}</p><p>TVL ${money(r.tvl_usd)} · 7d ${r.change_7d === null ? "n/a" : r.change_7d + "%"} · Implied ${money(r.implied_value_usd)}</p><h3>Farm plan</h3><ol>${r.farm_steps.map((s) => `<li>${s}</li>`).join("")}</ol>`;
}
function chart() {
  const top = rows.slice(0, 10);
  const max = top[0]?.implied_value_usd || 1;
  const bars = top.map((r, i) => `<rect x="150" y="${i * 22}" width="${Math.round(r.implied_value_usd / max * 420)}" height="14" fill="#2f6f9f"></rect><text x="0" y="${i * 22 + 12}" font-size="11">${r.name.slice(0, 22)}</text><text x="${158 + Math.round(r.implied_value_usd / max * 420)}" y="${i * 22 + 12}" font-size="11">${money(r.implied_value_usd)}</text>`).join("");
  byId("chart").innerHTML = `<h2>Top 10 by implied value</h2><svg width="760" height="${top.length * 22 + 8}" role="img">${bars}</svg>`;
}
function render() {
  let list = rows.filter((r) => (!byId("chain").value || r.chains.includes(byId("chain").value)) && (!byId("cat").value || (r.category || "Unknown") === byId("cat").value));
  const s = byId("sort").value;
  list = [...list].sort((a, b) => s === "tvl" ? b.tvl_usd - a.tvl_usd : s === "change" ? (b.change_7d ?? -999) - (a.change_7d ?? -999) : a.rank - b.rank);
  byId("rows").innerHTML = list.map((r) => `<tr data-slug="${r.slug}"><td>${r.rank}</td><td>${r.name}</td><td>${r.category || "Unknown"}</td><td>${r.chains.join(", ")}</td><td>${money(r.tvl_usd)}</td><td>${r.change_7d === null ? "n/a" : r.change_7d + "%"}</td><td>${money(r.implied_value_usd)}</td></tr>`).join("");
  for (const tr of document.querySelectorAll("tr[data-slug]")) tr.addEventListener("click", () => showDetail(rows.find((r) => r.slug === tr.dataset.slug)));
}
chart();
for (const id of ["chain", "cat", "sort"]) byId(id).addEventListener("change", render);
render();
if (rows[0]) showDetail(rows[0]);
