/**
 * Candlestick-pattern analysis on the ORB backtest: the settings box (which optional conditions are on)
 * and the results table in the Analytics tab. The patterns and their switches come from the API
 * (GET /backtest/patterns), so the page never keeps its own copy of the rules.
 */

import { useEffect, useState } from "react";

function apiBase(): string {
  return typeof window !== "undefined" && window.location.hostname === "localhost"
    ? "http://localhost:8000"
    : "https://algo-api.evoqins.dev";
}

export interface PatternOption { key: string; label: string }
export interface PatternSpec { key: string; name: string; sides: string[]; options: PatternOption[] }

export interface PatternValues {
  enabled: boolean;
  options: Record<string, string[]>; // pattern key -> switches that are on
  tweezerPct: string;
}

export const DEFAULT_PATTERNS: PatternValues = { enabled: true, options: {}, tweezerPct: "10" };

/** Which signals the backtest itself trades: ORB, chosen patterns, or both (API `strategy`). */
export interface StrategyValues {
  orb: boolean;
  patterns: string[]; // pattern keys
  timeframe: number;  // 1, 3 or 5: the candles the patterns are read on
}

export const DEFAULT_STRATEGY: StrategyValues = { orb: true, patterns: [], timeframe: 1 };

export function strategyRequest(v: StrategyValues) {
  return { strategy: { orb: v.orb, patterns: v.patterns, timeframe: v.timeframe } };
}

export interface StrategyParams { orb: boolean; patterns: string[]; timeframe: number }

/** For the results' Parameters box. Pattern names come from the catalogue when it has loaded. */
export function strategyLabel(s: StrategyParams | null | undefined, specs?: PatternSpec[] | null): string {
  if (!s || s.patterns.length === 0) return "ORB";
  const name = (k: string) => specs?.find((p) => p.key === k)?.name ?? k;
  const list = s.patterns.map(name).join(" or ");
  return s.orb
    ? `ORB confirmed by ${list} (${s.timeframe}M candles), at most one trade a day`
    : `${list} (${s.timeframe}M candles), whichever comes first`;
}

export function patternsRequest(v: PatternValues) {
  const pct = Number(v.tweezerPct);
  return {
    patterns: {
      enabled: v.enabled,
      options: v.options,
      tweezer_atr_pct: v.tweezerPct !== "" && pct > 0 ? pct : 10,
    },
  };
}

export function useCatalogue(): [PatternSpec[] | null, string | null] {
  const [specs, setSpecs] = useState<PatternSpec[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch(`${apiBase()}/backtest/patterns`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d) => setSpecs(d.patterns))
      .catch(() => setError("Could not load the pattern list from the API; the analysis still runs with every option off."));
  }, []);
  return [specs, error];
}

const sideLabel = (sides: string[]) => (sides.length === 2 ? "long and short" : sides[0] === "LONG" ? "long" : "short");

/** What the backtest trades: ORB and / or chosen patterns, on one timeframe. */
export function StrategyFields({ value, onChange, specs, error }: {
  value: StrategyValues; onChange: (v: StrategyValues) => void; specs: PatternSpec[] | null; error: string | null;
}) {
  const togglePattern = (key: string) => {
    const has = value.patterns.includes(key);
    // Kept in the catalogue's order, so the label and the request read the same way every time.
    const next = (specs ?? []).map((p) => p.key).filter((k) => (k === key ? !has : value.patterns.includes(k)));
    onChange({ ...value, patterns: next });
  };
  const nothing = !value.orb && value.patterns.length === 0;
  return (
    <div className="mb-4 p-4 rounded-lg border border-slate-200">
      <div className="text-sm font-medium text-slate-700">Strategy: what this backtest trades</div>
      <label className="mt-2 flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={value.orb} onChange={() => onChange({ ...value, orb: !value.orb })} />
        <span>ORB breakout{value.patterns.length > 0 ? ", confirmed by a ticked pattern" : ""}</span>
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-700">
        <span>Candlestick patterns ({value.patterns.length ? `${value.patterns.length} ticked` : "none"})</span>
        {value.patterns.length > 0 && (
          <>
            <button type="button" className="text-xs text-cyan-700 underline"
              onClick={() => onChange({ ...value, patterns: [] })}>clear</button>
            <label className="flex items-center gap-1 text-xs">
              <span>read on</span>
              <select value={value.timeframe} aria-label="Pattern timeframe"
                onChange={(e) => onChange({ ...value, timeframe: Number(e.target.value) })}
                className="px-2 py-0.5 border rounded-md border-slate-300">
                {[1, 3, 5].map((tf) => <option key={tf} value={tf}>{tf}-minute candles</option>)}
              </select>
            </label>
          </>
        )}
      </div>
      {error && <p className="mt-1 text-xs text-amber-700">{error}</p>}
      <div className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-3">
        {(specs ?? []).map((p) => (
          <label key={p.key} className="flex items-start gap-2 text-xs text-slate-700">
            <input type="checkbox" className="mt-0.5" checked={value.patterns.includes(p.key)}
              onChange={() => togglePattern(p.key)} />
            <span>{p.name} <span className="text-slate-500">({sideLabel(p.sides)})</span></span>
          </label>
        ))}
      </div>
      {nothing && <p className="mt-2 text-xs text-red-700">Tick ORB or at least one pattern.</p>}
      <p className="mt-2 text-xs text-slate-500">
        <b>ORB alone</b> is the usual backtest. <b>ORB with patterns ticked</b>: at most one trade a day, taken only when
        the ORB breakout happens (as the ORB backtest sees it, indicator filters included) and the breakout candle
        itself (the candle of the chosen timeframe that contains the breakout minute) forms a ticked pattern in the
        same direction; the trade enters at that pattern&apos;s entry. A pattern later in the day doesn&apos;t count. No
        confirming pattern on the breakout candle, no trade.
        <b>Patterns without ORB</b>: whichever ticked pattern comes first, one position at a time; after it closes the
        next ticked pattern that forms can enter, each pattern at most once a day, so a day can have several trades.
        Each trade is its own row in Trades. SL, target(s), trailing, the entry window, &quot;no new trades
        from&quot;, indicator filters and charges are this page&apos;s settings. The optional conditions below apply
        to the ticked patterns.
      </p>
    </div>
  );
}

export function PatternFields({ value, onChange, chosen, specs, error }: {
  value: PatternValues; onChange: (v: PatternValues) => void; chosen: string[]; specs: PatternSpec[] | null;
  error: string | null;
}) {
  const toggle = (pattern: string, option: string) => {
    const current = value.options[pattern] ?? [];
    const next = current.includes(option) ? current.filter((o) => o !== option) : [...current, option];
    onChange({ ...value, options: { ...value.options, [pattern]: next } });
  };
  // The switches matter to the analysis (every pattern) and to the ticked patterns.
  const shown = (specs ?? []).filter((p) => value.enabled || chosen.includes(p.key));
  const switchesOn = shown.reduce((n, p) => n + (value.options[p.key] ?? []).length, 0);
  return (
    <div className="mb-4 p-4 rounded-lg border border-slate-200">
      <label className="flex items-start gap-2 text-sm font-medium text-slate-700">
        <input type="checkbox" className="mt-1" checked={value.enabled}
          onChange={() => onChange({ ...value, enabled: !value.enabled })} />
        <span>Also analyse all 17 candlestick patterns on 1, 3 and 5-minute candles (table in the Analytics tab)</span>
      </label>
      {shown.length > 0 && (
        <details className="mt-3 text-sm text-slate-700">
          <summary className="cursor-pointer text-slate-600">
            Optional conditions ({switchesOn ? `${switchesOn} on` : "all off"})
            {!value.enabled && " for the ticked patterns"}
          </summary>
          {error && <p className="mt-2 text-xs text-amber-700">{error}</p>}
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {shown.map((p) => (
              <div key={p.key}>
                <div className="font-medium text-slate-800">
                  {p.name} <span className="text-xs font-normal text-slate-500">({sideLabel(p.sides)})</span>
                </div>
                {p.options.map((o) => (
                  <label key={o.key} className="flex items-start gap-2 text-xs">
                    <input type="checkbox" className="mt-0.5" checked={(value.options[p.key] ?? []).includes(o.key)}
                      onChange={() => toggle(p.key, o.key)} />
                    <span>{o.label}</span>
                  </label>
                ))}
                {p.key === "tweezer_bottom" && (
                  <label className="mt-1 flex items-center gap-2 text-xs">
                    <span>Tweezer lows/highs equal within</span>
                    <input type="number" min="1" max="100" value={value.tweezerPct} aria-label="Tweezer tolerance"
                      onChange={(e) => onChange({ ...value, tweezerPct: e.target.value })}
                      className="w-16 px-2 py-0.5 border rounded-md border-slate-300" />
                    <span>% of ATR(14) (both tweezers)</span>
                  </label>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Each pattern is a separate strategy, with this page&apos;s ORB range, SL, target(s), trailing, entry window,
        &quot;no new trades from&quot;, indicator filters and charges. It needs a candle that closes beyond the ORB range
        after the entry time; entry is at that candle&apos;s close (or, with Confirmation on, when the next candle breaks
        its high / low). One trade per pattern per day. Exits are checked on 1-minute candles for every timeframe.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- results

interface Exit { count: number; pct: number }
export interface PatternRow {
  key: string;
  name: string;
  group: string;
  timeframe: number | null;
  trades: number;
  long: number;
  short: number;
  win_rate: number;
  avg_per_trade: number;
  gross: number;
  gross_pct: number;
  charges: number;
  net: number;
  net_pct: number | null;
  target: Exit;
  sl: Exit;
  recovery_factor: number | null;
  profit_factor: number | null;
  max_drawdown: { rupees: number; pct: number };
  blocked_by_filters: number;
}
export interface PatternAnalysis { rows: PatternRow[]; days_evaluated: number; days_skipped: number; timeframes: number[] }

const rupees = (n: number) =>
  `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
const tone = (n: number) => (n > 0 ? "text-green-700" : n < 0 ? "text-red-700" : "text-slate-900");
const pct = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);
const ratio = (n: number | null, trades: number) => (trades === 0 ? "—" : n == null ? "no losses" : n.toFixed(2));

const HEADERS = ["Strategy", "Timeframe", "Trades", "Long / Short", "Win rate", "Avg net / trade", "Gross P&L",
  "Gross %", "Target rate", "SL rate", "Recovery factor", "Profit factor", "Max drawdown", "Charges", "Net P&L", "Net %"];

function Cells({ r }: { r: PatternRow }) {
  const none = r.trades === 0;
  const dash = <span className="text-slate-400">—</span>;
  return (
    <>
      <td className="px-2 py-1.5 whitespace-nowrap">{r.timeframe ? `${r.timeframe}M` : "1M, at the range"}</td>
      <td className="px-2 py-1.5">{r.trades}</td>
      <td className="px-2 py-1.5 whitespace-nowrap">{r.long} / {r.short}</td>
      <td className="px-2 py-1.5">{none ? dash : pct(r.win_rate)}</td>
      <td className={`px-2 py-1.5 whitespace-nowrap ${tone(r.avg_per_trade)}`}>{none ? dash : rupees(r.avg_per_trade)}</td>
      <td className={`px-2 py-1.5 whitespace-nowrap ${tone(r.gross)}`}>{none ? dash : rupees(r.gross)}</td>
      <td className={`px-2 py-1.5 ${tone(r.gross)}`}>{none ? dash : pct(r.gross_pct)}</td>
      <td className="px-2 py-1.5 whitespace-nowrap">{none ? dash : `${pct(r.target.pct)} (${r.target.count})`}</td>
      <td className="px-2 py-1.5 whitespace-nowrap">{none ? dash : `${pct(r.sl.pct)} (${r.sl.count})`}</td>
      <td className="px-2 py-1.5">{none ? dash : r.recovery_factor == null ? "no drawdown" : r.recovery_factor.toFixed(2)}</td>
      <td className="px-2 py-1.5">{ratio(r.profit_factor, r.trades)}</td>
      <td className="px-2 py-1.5 whitespace-nowrap">
        {none ? dash : `${pct(r.max_drawdown.pct)} (${rupees(r.max_drawdown.rupees)})`}
      </td>
      <td className="px-2 py-1.5 whitespace-nowrap">{none ? dash : rupees(r.charges)}</td>
      <td className={`px-2 py-1.5 whitespace-nowrap font-medium ${tone(r.net)}`}>{none ? dash : rupees(r.net)}</td>
      <td className={`px-2 py-1.5 ${tone(r.net)}`}>{none ? dash : pct(r.net_pct)}</td>
    </>
  );
}

interface Group { title: string; note?: string; rows: PatternRow[] }

function groups(rows: PatternRow[]): Group[] {
  const out: Group[] = [];
  for (const r of rows) {
    const title = r.group === "combined" ? r.name : r.group === "orb" ? "ORB (existing)" : r.name;
    const last = out[out.length - 1];
    if (last && last.title === title) last.rows.push(r);
    else out.push({ title, rows: [r] });
  }
  return out;
}

/** One block of rows per pattern (its 1M / 3M / 5M rows together), shaded in turn, then the combined strategies. */
export function PatternTable({ data }: { data?: PatternAnalysis | null }) {
  if (!data) return null;
  const all = groups(data.rows);
  const singles = all.filter((g) => g.rows[0].group !== "combined");
  const combined = all.filter((g) => g.rows[0].group === "combined");
  const table = (blocks: Group[]) => (
    <div className="overflow-x-auto">
      <table className="w-full min-w-full text-xs border-collapse">
        <thead className="bg-slate-100">
          <tr>
            {HEADERS.map((h) => (
              <th key={h} className="px-2 py-2 text-left font-medium text-slate-600 uppercase tracking-wider whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {blocks.map((g, gi) => g.rows.map((r, i) => (
            <tr key={`${r.key}-${r.timeframe}`}
              className={`${gi % 2 ? "bg-slate-50" : "bg-white"} ${i === 0 ? "border-t-2 border-slate-300" : "border-t border-slate-100"}`}>
              {i === 0 && (
                <td rowSpan={g.rows.length} className="px-2 py-1.5 align-top font-medium text-slate-900 whitespace-nowrap">
                  {g.title}
                  {g.rows.some((x) => x.blocked_by_filters) && (
                    <div className="font-normal text-[11px] text-amber-700">
                      matches blocked by filters (1M / 3M / 5M): {g.rows.map((x) => x.blocked_by_filters).join(" / ")}
                    </div>
                  )}
                </td>
              )}
              <Cells r={r} />
            </tr>
          )))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="mt-6">
      <h4 className="mb-1 text-sm font-medium text-slate-800">Candlestick patterns</h4>
      <p className="mb-2 text-xs text-slate-500">
        {data.days_evaluated} days tested{data.days_skipped ? `, ${data.days_skipped} skipped` : ""}. A trade is one
        position, P&amp;L in rupees; win rate, profit factor and the rest are after charges, and the max drawdown is
        intraday (as in the Performance box). Gross % and Net % are of the starting capital. Patterns enter at the close of
        the pattern candle, so they come after the ORB entry (which buys at the range break inside the minute).
      </p>
      {table(singles)}
      <h4 className="mt-6 mb-1 text-sm font-medium text-slate-800">Combined: one strategy taking whichever signal comes</h4>
      <p className="mb-2 text-xs text-slate-500">
        One position at a time. The first signal of the day enters; after that trade closes, the next signal that forms
        afterwards can enter. Each signal (ORB, each pattern) trades at most once a day. A pattern needs a close beyond
        the range, so the ORB breakout comes first: on days ORB trades, &quot;ORB + all patterns&quot; starts with the
        ORB trade. &quot;All patterns (no ORB)&quot; leaves ORB out.
      </p>
      {table(combined)}
    </div>
  );
}
