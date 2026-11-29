import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-board.ts";

const ROOT = dirname(fileURLToPath(import.meta.url));

type Protocol = {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
};
type Snapshot = { as_of: string; floor_usd: number; protocols: Protocol[]; watchlist: string[] };
type Row = { slug: string; name: string; rank: number; implied_value_usd: number; farm_steps: string[] };

const OUT = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const inputFlag = process.argv.indexOf("--input");
const inputArg = inputFlag >= 0 && process.argv[inputFlag + 1]
  ? process.argv[inputFlag + 1]
  : join(process.env.MAKEFUN_INPUT_DIR || "/input", "snapshot.json");

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function ageYears(protocol: Protocol, asOf: string): number {
  if (!protocol.listed_at) return 1;
  const elapsed = Date.parse(asOf) - Date.parse(protocol.listed_at);
  return Number.isFinite(elapsed) ? clamp(elapsed / 31557600000, 0, 10) : 1;
}

// The model in one place, so the dashboard can show its working: implied
// value is TVL scaled by a damped seven-day growth factor and by how long
// the protocol has run while recording no token.
function modelParts(protocol: Protocol, asOf: string) {
  const growth = protocol.change_7d === null ? 0 : clamp(protocol.change_7d, -50, 100);
  const years = ageYears(protocol, asOf);
  const growthFactor = 1 + growth / 250;
  const ageFactor = 0.7 + Math.min(0.6, years * 0.15);
  const value = Math.max(1, Math.round(protocol.tvl_usd * growthFactor * ageFactor * 1.2));
  return { value, growthFactor, ageFactor, years };
}

function impliedValue(protocol: Protocol, asOf: string): number {
  return modelParts(protocol, asOf).value;
}

function gasBudget(chain: string): string {
  return chain === "Ethereum" ? "$10 to $40" : "$1 to $5";
}

// One concrete core action per category group, from the snapshot's own
// category field. Costs are planning budgets, not protocol promises.
function coreAction(protocol: Protocol): string {
  const category = protocol.category || "";
  const chain = protocol.chains[0] || "its main chain";
  if (["Dexs", "Liquidity Manager"].includes(category)) {
    return `Swap a small amount on ${chain}, then add liquidity to one major pair and leave it in place for two to four weeks (about 15 minutes; gas ${gasBudget(chain)}).`;
  }
  if (["Lending", "CDP", "Collateral Markets", "Uncollateralized Lending"].includes(category)) {
    return `Supply a stablecoin, borrow a small amount against it, and keep the health factor above 2; repay and repeat weekly (about 15 minutes; gas ${gasBudget(chain)}).`;
  }
  if (["Derivatives", "Basis Trading", "Interest Rate Derivatives"].includes(category)) {
    return `Open one small position with at least twice the margin it needs, close it within the week, and repeat; never risk liquidation for points (about 15 minutes; gas ${gasBudget(chain)}).`;
  }
  if (["Yield", "Yield Aggregator", "Farm", "Leveraged Farming", "Onchain Capital Allocator", "Risk Curators"].includes(category)) {
    return `Deposit into one vault or strategy after checking where its yield comes from, then harvest or compound weekly (about 15 minutes; gas ${gasBudget(chain)}).`;
  }
  if (category === "RWA") {
    return "Complete any eligibility or KYC step the product requires, buy a small position, and note its lockup and redemption terms before adding more (30 to 60 minutes once).";
  }
  if (["Restaking", "Staking Pool"].includes(category)) {
    return `Stake a small amount and write down the unbonding period before staking more, so exits are planned, not forced (about 15 minutes; gas ${gasBudget(chain)}).`;
  }
  if (category === "Chain") {
    return "Bridge a small amount in and use two or three native applications each week, keeping a little gas token aside for fees (about 20 minutes; bridge and gas $2 to $10).";
  }
  if (category === "Prediction Market") {
    return `Place one small trade a week on a market you understand, sized so a total loss costs less than a coffee (about 10 minutes; gas ${gasBudget(chain)}).`;
  }
  if (category === "Insurance") {
    return "Buy a small cover policy or provide a small amount of underwriting capital, and record the expiry date so cover never lapses silently (about 15 minutes).";
  }
  if (category === "Payments") {
    return `Make one small real payment a week through the product instead of a test transfer to yourself (about 5 minutes; fees ${gasBudget(chain)}).`;
  }
  return `Use the core ${category || "protocol"} product once a week in a way that leaves a real transaction history (about 15 minutes; gas ${gasBudget(chain)}).`;
}

function farmSteps(protocol: Protocol): string[] {
  const chain = protocol.chains[0] || "its main chain";
  return [
    `Verify ${protocol.name} from its official site and check the contract addresses before connecting a wallet (10 minutes; $0).`,
    `Fund a fresh wallet on ${chain} with a $25 to $50 test amount first, and keep the transaction receipts (15 minutes; gas ${gasBudget(chain)}).`,
    coreAction(protocol),
    "Repeat the core action weekly for six to eight weeks; only raise the amount toward $200 to $500 after the test cycle works end to end (15 minutes a week).",
    "Spend five minutes a week checking announcements, points or eligibility pages, and TVL; stop adding funds if audits, terms, or ownership change.",
    "If a token launches, follow only the official claim instructions, check the claim deadline, and never enter a seed phrase on a claim page (10 minutes).",
  ];
}

function isCandidate(protocol: Protocol): boolean {
  const excluded = new Set(["Bridge", "Canonical Bridge", "Liquid Staking", "Liquid Restaking", "Restaked BTC", "CEX"]);
  const exchanges = ["Binance", "Coinbase", "Bybit", "Kraken", "Bitget", "OKX", "Bitfinex", "Gemini"];
  if (protocol.gecko_id !== null || protocol.symbol !== null) return false;
  if (excluded.has(protocol.category ?? "")) return false;
  if (/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(protocol.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(protocol.name)) return false;
  if (exchanges.some((name) => protocol.name.startsWith(name))) return false;
  return true;
}

function buildBoard(snapshot: Snapshot): Row[] {
  const seen = new Set<string>();
  const unique: Protocol[] = [];
  for (const protocol of snapshot.protocols) {
    if (seen.has(protocol.slug)) continue;
    seen.add(protocol.slug);
    unique.push(protocol);
  }
  const bySlug = new Map(unique.map((protocol) => [protocol.slug, protocol]));
  const ranked = unique.filter(isCandidate);
  const covered = new Set(ranked.map((protocol) => protocol.slug));
  for (const slug of snapshot.watchlist) {
    const protocol = bySlug.get(slug);
    if (protocol && !covered.has(slug)) {
      ranked.push(protocol);
      covered.add(slug);
    }
  }
  ranked.sort((a, b) => impliedValue(b, snapshot.as_of) - impliedValue(a, snapshot.as_of) || a.slug.localeCompare(b.slug));
  return ranked.map((protocol, index) => ({
    slug: protocol.slug,
    name: protocol.name,
    rank: index + 1,
    implied_value_usd: impliedValue(protocol, snapshot.as_of),
    farm_steps: farmSteps(protocol),
  }));
}

const snapshot = JSON.parse(readFileSync(inputArg, "utf8")) as Snapshot;
if (!Array.isArray(snapshot.protocols) || snapshot.protocols.length < 100) {
  throw new Error("snapshot needs at least 100 protocols");
}
const rows = buildBoard(snapshot);
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/board.json`, JSON.stringify({ rows }, null, 2) + "\n");
const bySlug = new Map(snapshot.protocols.map((protocol) => [protocol.slug, protocol]));
const watchlist = new Set(snapshot.watchlist);
const data = rows.map((row) => {
  const protocol = bySlug.get(row.slug);
  const parts = protocol ? modelParts(protocol, snapshot.as_of) : { growthFactor: 1, ageFactor: 1, years: 0 };
  return {
    ...row,
    category: protocol?.category ?? null,
    chains: protocol?.chains ?? [],
    tvl_usd: protocol?.tvl_usd ?? 0,
    change_7d: protocol?.change_7d ?? null,
    listed_at: protocol?.listed_at ?? null,
    years_tracked: Math.round(parts.years * 10) / 10,
    growth_factor: Math.round(parts.growthFactor * 1000) / 1000,
    age_factor: Math.round(parts.ageFactor * 1000) / 1000,
    watchlist: watchlist.has(row.slug),
    pre_token: true,
  };
});
const meta = {
  as_of: snapshot.as_of,
  protocols_total: snapshot.protocols.length,
  watchlist_total: snapshot.watchlist.length,
  watchlist_covered: rows.filter((row) => watchlist.has(row.slug)).length,
  rows_total: rows.length,
};
writeFileSync(`${OUT}/data.js`, `window.RADAR=${JSON.stringify(data)};\nwindow.RADAR_META=${JSON.stringify(meta)};\n`);
if (existsSync(join(ROOT, "dashboard"))) cpSync(join(ROOT, "dashboard"), `${OUT}/dashboard`, { recursive: true });
if (existsSync(join(ROOT, "screenshots"))) cpSync(join(ROOT, "screenshots"), `${OUT}/screenshots`, { recursive: true });
writeFileSync(`${OUT}/dossier.json`, buildDossier(OUT, { text_max_bytes: 65536 }));
console.log(`board rows: ${rows.length}`);
