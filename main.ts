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

// Implied value follows the snapshot's own figures: TVL scaled by seven-day
// growth and by how long the protocol has run while recording no token.
function impliedValue(protocol: Protocol, asOf: string): number {
  const growth = protocol.change_7d === null ? 0 : clamp(protocol.change_7d, -50, 100);
  const ageFactor = 0.7 + Math.min(0.6, ageYears(protocol, asOf) * 0.15);
  return Math.max(1, Math.round(protocol.tvl_usd * (1 + growth / 250) * ageFactor * 1.2));
}

function farmSteps(protocol: Protocol): string[] {
  const category = protocol.category || "DeFi";
  return [
    `Open the official ${protocol.name} app from its own site and verify the contract addresses before connecting a wallet.`,
    "Deposit a small test amount first; budget about $5 to $20 in gas and keep the receipt for your records.",
    `Use the core ${category} product at least once a week for four weeks so activity is consistent, not one-off.`,
    "Track TVL and announcements weekly; if terms or audits change, withdraw and reassess before adding more.",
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
const data = rows.map((row) => ({
  ...row,
  category: bySlug.get(row.slug)?.category ?? null,
  chains: bySlug.get(row.slug)?.chains ?? [],
  tvl_usd: bySlug.get(row.slug)?.tvl_usd ?? 0,
  change_7d: bySlug.get(row.slug)?.change_7d ?? null,
  pre_token: true,
}));
writeFileSync(`${OUT}/data.js`, `window.RADAR=${JSON.stringify(data)};\n`);
if (existsSync(join(ROOT, "dashboard"))) cpSync(join(ROOT, "dashboard"), `${OUT}/dashboard`, { recursive: true });
if (existsSync(join(ROOT, "screenshots"))) cpSync(join(ROOT, "screenshots"), `${OUT}/screenshots`, { recursive: true });
writeFileSync(`${OUT}/dossier.json`, buildDossier(OUT, { text_max_bytes: 65536 }));
console.log(`board rows: ${rows.length}`);
