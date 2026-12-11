/**
 * Shared pieces of the two backtest pages: trailing stop/target ladders, the charges
 * setting (kept in this browser), the gross / charges / net summary, and the analytics tab
 * (success rate by weekday and by entry session).
 */

import { useEffect, useState } from "react";

const INPUT =
  "block w-full px-3 py-2 border rounded-md border-slate-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500";

// ---------------------------------------------------------------- trailing inputs

export type Basis = "nifty" | "premium";

export interface TrailStepValue {
  trigger: string;
  to: string;
  basis?: Basis;  // paper trading only: points on NIFTY (default) or on the option premium
}

export interface TrailingValues {
  sl: TrailStepValue[];
  target: TrailStepValue[];
}

const EMPTY_STEP: TrailStepValue = { trigger: "", to: "" };
export const NO_TRAILING: TrailingValues = { sl: [EMPTY_STEP], target: [EMPTY_STEP] };

/** Request fields for the API: the steps of each ladder; a row with no trigger is off. */
export function trailingRequest(v: TrailingValues, withBasis = false) {
  const num = (s: string) => (s.trim() === "" ? null : Number(s));
  const steps = (rows: TrailStepValue[]) =>
    rows.filter((r) => r.trigger.trim() !== "").map((r) => ({
      trigger: num(r.trigger), to: num(r.to), ...(withBasis ? { basis: r.basis ?? "nifty" } : {}),
    }));
  return { trail_sl_steps: steps(v.sl), trail_target_steps: steps(v.target) };
}

export interface TrailStepParam {
  trigger?: number | null;
  to?: number | null;
  basis?: Basis | null;
}

export interface TrailingParams {
  trail_sl_trigger?: number | null;
  trail_sl_to?: number | null;
  trail_target_trigger?: number | null;
  trail_target_to?: number | null;
  trail_sl_steps?: TrailStepParam[] | null;
  trail_target_steps?: TrailStepParam[] | null;
}

const signed = (n?: number | null) => (n == null ? "?" : n >= 0 ? `+${n}` : `${n}`);

/** "SL to +2 at +50, to +25 at +75; Target to +110 at +95", or "Off". */
export function trailingLabel(p: TrailingParams): string {
  const side = (name: string, steps?: TrailStepParam[] | null, trigger?: number | null, to?: number | null) => {
    const list = (steps ?? (trigger ? [{ trigger, to }] : [])).filter((s) => s.trigger);
    const step = (s: TrailStepParam) =>
      s.basis === "premium" ? `to premium ${signed(s.to)} at premium ${signed(s.trigger)}` : `to ${signed(s.to)} at ${signed(s.trigger)}`;
    return list.length ? `${name} ${list.map(step).join(", ")}` : null;
  };
  const parts = [
    side("SL", p.trail_sl_steps, p.trail_sl_trigger, p.trail_sl_to),
    side("Target", p.trail_target_steps, p.trail_target_trigger, p.trail_target_to),
  ].filter(Boolean);
  return parts.length ? parts.join("; ") : "Off";
}

function Ladder({
  name, what, rows, examples, onChange, withBasis = false,
}: {
  name: "sl" | "target";
  what: string;
  rows: TrailStepValue[];
  examples: [string, string][];
  onChange: (rows: TrailStepValue[]) => void;
  withBasis?: boolean;
}) {
  const set = (i: number, patch: Partial<TrailStepValue>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="mt-3">
      {rows.map((r, i) => {
        const [egTrigger, egTo] = examples[Math.min(i, examples.length - 1)];
        return (
          <div key={i} className="flex flex-col md:flex-row md:items-end gap-4 mb-2">
            <div className="flex-1">
              <label htmlFor={`trail-${name}-${i}-trigger`} className="block mb-1 text-xs font-medium text-slate-600">
                {i === 0 ? "When price is ahead by" : "Then, when ahead by"}
              </label>
              <input id={`trail-${name}-${i}-trigger`} type="number" value={r.trigger} placeholder={`e.g. ${egTrigger}`}
                onChange={(e) => set(i, { trigger: e.target.value })} className={INPUT} />
            </div>
            <div className="flex-1">
              <label htmlFor={`trail-${name}-${i}-to`} className="block mb-1 text-xs font-medium text-slate-600">
                move {what} to entry +
              </label>
              <input id={`trail-${name}-${i}-to`} type="number" value={r.to} placeholder={`e.g. ${egTo}`}
                onChange={(e) => set(i, { to: e.target.value })} className={INPUT} />
            </div>
            {withBasis && (
              <div className="md:w-44">
                <label htmlFor={`trail-${name}-${i}-basis`} className="block mb-1 text-xs font-medium text-slate-600">
                  points on
                </label>
                <select id={`trail-${name}-${i}-basis`} value={r.basis ?? "nifty"} className={INPUT}
                  onChange={(e) => set(i, { basis: e.target.value as Basis })}>
                  <option value="nifty">NIFTY</option>
                  <option value="premium">Option premium</option>
                </select>
              </div>
            )}
            <button type="button" aria-label={`Remove ${what} step ${i + 1}`}
              onClick={() => onChange(rows.length > 1 ? rows.filter((_, j) => j !== i) : [EMPTY_STEP])}
              className="px-3 py-2 text-sm text-slate-500 border border-slate-300 rounded-md hover:bg-slate-50">
              Remove
            </button>
          </div>
        );
      })}
      <button type="button" onClick={() => onChange([...rows, EMPTY_STEP])}
        className="text-sm font-medium text-cyan-700 hover:text-cyan-900">
        + Add {what} step
      </button>
    </div>
  );
}

export function TrailingFields({ value, onChange, withBasis = false }: {
  value: TrailingValues; onChange: (v: TrailingValues) => void; withBasis?: boolean;
}) {
  return (
    <div className="mb-4 p-4 rounded-lg border border-slate-200">
      <div className="text-sm font-medium text-slate-700">Trailing (optional, points from entry)</div>
      <Ladder name="sl" what="Stop Loss" rows={value.sl} examples={[["50", "2"], ["75", "25"]]} withBasis={withBasis}
        onChange={(sl) => onChange({ ...value, sl })} />
      <div className="mt-4 border-t border-slate-100" />
      <Ladder name="target" what="Target" rows={value.target} examples={[["95", "110"], ["105", "125"]]} withBasis={withBasis}
        onChange={(target) => onChange({ ...value, target })} />
      <p className="mt-3 text-xs text-slate-500">
        Steps fire in order as price moves your way, each once. Each step needs a higher trigger and a higher level
        than the one before. The stop only ever tightens and the target only moves farther out; with Target off, the
        first target step sets one. A target step's trigger must be below the target in force, or that target is hit
        first and the step never applies (on Algo 2 the target comes from the 4th candle, so it changes daily). Leave a
        row empty to turn it off.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- partial booking (ORB): several targets

export interface TargetRow {
  points: string;
  percent: string;
}

/** Request field: the rows with points; an empty list means the single Target is used. */
export function targetsRequest(rows: TargetRow[]) {
  const num = (s: string) => (s.trim() === "" ? null : Number(s));
  return { targets: rows.filter((r) => r.points.trim() !== "").map((r) => ({ points: num(r.points), percent: num(r.percent) })) };
}

export interface PartialTargetParam {
  points?: number | null;
  percent?: number | null;
}

/** "T1 +50 (50%), T2 +100 (50%)", or null when the single Target was used. */
export function targetsLabel(targets?: PartialTargetParam[] | null): string | null {
  const list = (targets ?? []).filter((t) => t.points);
  return list.length ? list.map((t, i) => `T${i + 1} +${t.points} (${t.percent ?? "?"}%)`).join(", ") : null;
}

export function TargetsFields({ rows, onChange }: { rows: TargetRow[]; onChange: (rows: TargetRow[]) => void }) {
  const set = (i: number, patch: Partial<TargetRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const examples: [string, string][] = [["50", "50"], ["100", "50"], ["150", "25"]];
  return (
    <div className="mb-4 p-4 rounded-lg border border-slate-200">
      <div className="text-sm font-medium text-slate-700">Several targets (optional, book part of the position at each)</div>
      {rows.map((r, i) => {
        const [egPoints, egPercent] = examples[Math.min(i, examples.length - 1)];
        return (
          <div key={i} className="flex flex-col md:flex-row md:items-end gap-4 mt-3">
            <div className="flex-1">
              <label htmlFor={`target-${i}-points`} className="block mb-1 text-xs font-medium text-slate-600">
                Target {i + 1}: points from entry
              </label>
              <input id={`target-${i}-points`} type="number" value={r.points} placeholder={`e.g. ${egPoints}`}
                onChange={(e) => set(i, { points: e.target.value })} className={INPUT} />
            </div>
            <div className="flex-1">
              <label htmlFor={`target-${i}-percent`} className="block mb-1 text-xs font-medium text-slate-600">
                book this % of the lots
              </label>
              <input id={`target-${i}-percent`} type="number" value={r.percent} placeholder={`e.g. ${egPercent}`}
                onChange={(e) => set(i, { percent: e.target.value })} className={INPUT} />
            </div>
            <button type="button" aria-label={`Remove target ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}
              className="px-3 py-2 text-sm text-slate-500 border border-slate-300 rounded-md hover:bg-slate-50">
              Remove
            </button>
          </div>
        );
      })}
      <button type="button" onClick={() => onChange([...rows, { points: "", percent: "" }])}
        className="mt-3 text-sm font-medium text-cyan-700 hover:text-cyan-900">
        + Add target
      </button>
      {rows.length > 0 && (
        <p className="mt-3 text-xs text-slate-500">
          These replace the Target above. The shares are of your lots and must add up to 100%. Lots are split in whole
          lots, so with 1 lot everything books at one target (the result shows a warning). The Stop Loss and its trailing
          steps apply to the lots still open; Target trailing steps can't be used with several targets.
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- charges setting (shared by both pages)

export interface ChargesValues {
  mode: "flat" | "futures";
  flatPerLot: string;   // rupees per lot per round trip (buy + sell)
  slippage: string;     // points against us on every market or stop fill
}

export const DEFAULT_CHARGES: ChargesValues = { mode: "flat", flatPerLot: "80", slippage: "1" };
const CHARGES_KEY = "algo.charges.v1";

/** The charges setting, kept in this browser so both backtest pages use the same one. */
export function useCharges(): [ChargesValues, (v: ChargesValues) => void] {
  const [value, setValue] = useState<ChargesValues>(DEFAULT_CHARGES);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CHARGES_KEY);
      if (saved) setValue({ ...DEFAULT_CHARGES, ...JSON.parse(saved) });
    } catch {
      /* keep the default */
    }
  }, []);
  const save = (v: ChargesValues) => {
    setValue(v);
    try {
      window.localStorage.setItem(CHARGES_KEY, JSON.stringify(v));
    } catch {
      /* private mode: the setting lasts for this page only */
    }
  };
  return [value, save];
}

export function chargesRequest(v: ChargesValues) {
  const num = (s: string, fallback: number) => (s.trim() === "" || Number.isNaN(Number(s)) ? fallback : Number(s));
  return {
    include_costs: true,
    charges: v.mode,
    // A blank box means the default, never zero.
    flat_charges_per_lot: num(v.flatPerLot, Number(DEFAULT_CHARGES.flatPerLot)),
    slippage_points: num(v.slippage, Number(DEFAULT_CHARGES.slippage)),
  };
}

export function ChargesFields({ value, onChange }: { value: ChargesValues; onChange: (v: ChargesValues) => void }) {
  return (
    <div className="mb-4 p-4 rounded-lg border border-slate-200">
      <div className="mb-2 text-sm font-medium text-slate-700">Charges (saved in this browser, used by both backtests)</div>
      <div className="flex flex-col gap-2 text-sm text-slate-700">
        <label className="flex items-center gap-2">
          <input type="radio" name="charges-mode" checked={value.mode === "flat"}
            onChange={() => onChange({ ...value, mode: "flat" })} />
          Flat
          <input type="number" min="0" aria-label="Flat charges in rupees per lot" value={value.flatPerLot}
            onChange={(e) => onChange({ ...value, mode: "flat", flatPerLot: e.target.value })}
            className="w-24 px-2 py-1 border rounded-md border-slate-300" />
          rupees per lot, for the buy and the sell together
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="charges-mode" checked={value.mode === "futures"}
            onChange={() => onChange({ ...value, mode: "futures" })} />
          NIFTY futures rates (brokerage, STT, exchange, SEBI, stamp duty, GST, as in force on each date)
        </label>
        <label className="flex items-center gap-2 mt-1">
          Slippage
          <input type="number" min="0" step="0.5" aria-label="Slippage in points per fill" value={value.slippage}
            onChange={(e) => onChange({ ...value, slippage: e.target.value })}
            className="w-20 px-2 py-1 border rounded-md border-slate-300" />
          points against you on each entry, stop and time exit (targets fill exactly)
        </label>
      </div>
    </div>
  );
}

export interface ChargesParams {
  include_costs?: boolean;
  charges?: "flat" | "futures";
  flat_charges_per_lot?: number;
  slippage_points?: number;
}

/** "Flat ₹80 per lot (buy + sell), slippage 1 point", for the parameters line. */
export function chargesLabel(p: ChargesParams): string {
  const slip = `slippage ${p.slippage_points ?? 1} point${(p.slippage_points ?? 1) === 1 ? "" : "s"}`;
  if (p.include_costs === false) return `None, ${slip}`;
  if (p.charges === "flat") return `Flat ₹${p.flat_charges_per_lot} per lot (buy + sell), ${slip}`;
  return `NIFTY futures rates by date, ${slip}`;
}

// ---------------------------------------------------------------- when to trade

export const TRADE_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"] as const;
export type TradeDay = (typeof TRADE_DAYS)[number];

export interface EntryLimits {
  noTradesFrom: string; // "HH:MM"; empty = until square-off
  days: TradeDay[];
}

export function entryLimitsRequest(v: EntryLimits) {
  return {
    entry_restriction_time: v.noTradesFrom || null,
    // Every day ticked = no filter. None ticked is sent as [] and the API asks for at least one.
    trade_days: v.days.length === TRADE_DAYS.length ? null : TRADE_DAYS.filter((d) => v.days.includes(d)),
  };
}

export function EntryLimitsFields({ value, onChange, note }: {
  value: EntryLimits;
  onChange: (v: EntryLimits) => void;
  note: string;
}) {
  const toggle = (d: TradeDay) =>
    onChange({ ...value, days: value.days.includes(d) ? value.days.filter((x) => x !== d) : [...value.days, d] });
  return (
    <div className="mb-4 p-4 rounded-lg border border-slate-200">
      <div className="mb-2 text-sm font-medium text-slate-700">When to trade</div>
      <div className="flex flex-col gap-2 text-sm text-slate-700">
        <label className="flex flex-wrap items-center gap-2">
          No new trades from
          <input type="time" aria-label="No new trades from" value={value.noTradesFrom}
            onChange={(e) => onChange({ ...value, noTradesFrom: e.target.value })}
            className="px-2 py-1 border rounded-md border-slate-300" />
          <span className="text-xs text-slate-500">{note}</span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          Trade only on
          {TRADE_DAYS.map((d) => (
            <label key={d} className="flex items-center gap-1">
              <input type="checkbox" checked={value.days.includes(d)} onChange={() => toggle(d)} />
              {d}
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

export interface EntryLimitsParams {
  entry_restriction_time?: string | null;
  trade_days?: string[] | null;
}

/** "From 13:00 · Mon, Tue only", for the parameters line. */
export function entryLimitsLabel(p: EntryLimitsParams, squareOff: string): string {
  const cutoff = p.entry_restriction_time ? `No new trades from ${p.entry_restriction_time}` : `New trades until ${squareOff}`;
  const days = p.trade_days && p.trade_days.length < TRADE_DAYS.length ? `${p.trade_days.join(", ")} only` : "every weekday";
  return `${cutoff}, ${days}`;
}

// ---------------------------------------------------------------- indicator filters (shared by every algo)

export interface IndicatorValues {
  vwap: boolean;
  emaCross: boolean;
  emaSlope: boolean;
  adx: boolean;
  adxMin: string;
}

export const NO_INDICATORS: IndicatorValues = { vwap: false, emaCross: false, emaSlope: false, adx: false, adxMin: "20" };

export interface IndicatorParams {
  vwap?: boolean;
  ema_cross?: boolean;
  ema_slope?: boolean;
  adx?: boolean;
  adx_min?: number;
  slope_candles?: number;
}

/** Request field: null when every condition is off. */
export function indicatorsRequest(v: IndicatorValues): { indicators: IndicatorParams | null } {
  const on = v.vwap || v.emaCross || v.emaSlope || v.adx;
  return {
    indicators: on
      ? { vwap: v.vwap, ema_cross: v.emaCross, ema_slope: v.emaSlope, adx: v.adx, adx_min: Number(v.adxMin) || 0, slope_candles: 3 }
      : null,
  };
}

export function indicatorsFromParams(p?: IndicatorParams | null): IndicatorValues {
  if (!p) return NO_INDICATORS;
  return { vwap: !!p.vwap, emaCross: !!p.ema_cross, emaSlope: !!p.ema_slope, adx: !!p.adx, adxMin: String(p.adx_min ?? 20) };
}

/** "VWAP, EMA 20 vs 50, EMA 20 slope, ADX > 20", or "Off". */
export function indicatorsLabel(p?: IndicatorParams | null): string {
  if (!p) return "Off";
  const parts = [p.vwap && "VWAP", p.ema_cross && "EMA 20 vs 50", p.ema_slope && "EMA 20 slope",
    p.adx && `ADX > ${p.adx_min ?? 20}`].filter(Boolean);
  return parts.length ? parts.join(", ") : "Off";
}

export function IndicatorFields({ value, onChange }: { value: IndicatorValues; onChange: (v: IndicatorValues) => void }) {
  const box = (key: keyof Omit<IndicatorValues, "adxMin">, label: string) => (
    <label className="flex items-start gap-2">
      <input type="checkbox" className="mt-1" checked={value[key]} onChange={() => onChange({ ...value, [key]: !value[key] })} />
      <span>{label}</span>
    </label>
  );
  return (
    <div className="mb-4 p-4 rounded-lg border border-slate-200">
      <div className="mb-2 text-sm font-medium text-slate-700">Indicator filters (optional, on the breakout)</div>
      <div className="flex flex-col gap-2 text-sm text-slate-700">
        {box("vwap", "VWAP: long only above VWAP, short only below")}
        {box("emaCross", "EMA 20 vs EMA 50: long only with EMA 20 above EMA 50, short only below")}
        {box("emaSlope", "EMA 20 slope: long only if EMA 20 is higher than 3 candles ago, short only if lower")}
        <div className="flex flex-wrap items-center gap-2">
          {box("adx", "ADX above")}
          <input type="number" min="0" max="100" aria-label="ADX level" value={value.adxMin}
            onChange={(e) => onChange({ ...value, adxMin: e.target.value })}
            className="w-20 px-2 py-1 border rounded-md border-slate-300" />
          <span className="text-xs text-slate-500">(ADX 14, either side)</span>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        On 1-minute NIFTY 50 candles, read from the last candle that closed before the breakout candle. If a ticked
        condition fails, that breakout is not traded, and since only the first breakout counts, there is no trade that
        day. VWAP needs volume, so it comes from the NIFTY futures contract; Kite has no minute data for expired futures,
        so backtests have VWAP only from about early October 2026, and on dates without it the VWAP check is skipped.
      </p>
    </div>
  );
}

export interface FilteredDay {
  date: string;
  time: string;
  side: string;
  failed: string;
  values: { price?: number | null; ema20?: number | null; ema50?: number | null; adx?: number | null; vwap?: number | null };
}

/** The breakouts the indicator filters blocked, with the values they read. */
export function FilteredDays({ rows }: { rows?: FilteredDay[] | null }) {
  if (!rows || rows.length === 0) return null;
  const n = (v?: number | null) => (v == null ? "n/a" : v.toFixed(2));
  return (
    <details className="mb-4 p-3 rounded-lg border border-amber-200 bg-amber-50 text-sm">
      <summary className="cursor-pointer font-medium text-amber-900">
        Indicator filters blocked {rows.length} breakout{rows.length === 1 ? "" : "s"} (no trade on those days)
      </summary>
      <div className="mt-2 overflow-x-auto">
        <table className="min-w-full text-xs">
          <thead>
            <tr className="text-left text-slate-600">
              {["Date", "Breakout", "Failed", "Price", "EMA 20", "EMA 50", "ADX", "VWAP"].map((h) => (
                <th key={h} className="px-2 py-1">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.date} className="border-t border-amber-100">
                <td className="px-2 py-1">{r.date}</td>
                <td className="px-2 py-1">{r.side === "LONG" ? "up" : "down"} at {r.time}</td>
                <td className="px-2 py-1">{r.failed}</td>
                <td className="px-2 py-1">{n(r.values.price)}</td>
                <td className="px-2 py-1">{n(r.values.ema20)}</td>
                <td className="px-2 py-1">{n(r.values.ema50)}</td>
                <td className="px-2 py-1">{n(r.values.adx)}</td>
                <td className="px-2 py-1">{n(r.values.vwap)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// ---------------------------------------------------------------- gross / charges / net

export interface CostFigures {
  gross_profit_loss?: number;
  total_costs?: number;
  total_profit_loss: number;
}

/** ₹1,234 or −₹1,234 (Indian digit grouping, whole rupees). */
const rupees = (n: number) =>
  `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
const tone = (n: number) => (n > 0 ? "text-green-600" : n < 0 ? "text-red-600" : "text-slate-900");

function chargesNote(p?: ChargesParams): string {
  const slip = p?.slippage_points ?? 1;
  const slipText = slip
    ? ` Fills also carry ${slip} point${slip === 1 ? "" : "s"} of slippage on each entry, stop and time exit (in gross P&L).`
    : "";
  if (p?.include_costs === false) return `No charges are deducted.${slipText}`;
  if (p?.charges === "flat") {
    return `Every P&L on this page is net of a flat ₹${p.flat_charges_per_lot} per lot for each buy-and-sell round trip.${slipText}`;
  }
  return "Every P&L on this page is net: brokerage, STT, exchange, SEBI, stamp duty and GST for NIFTY futures are " +
    `deducted from each trade, at the rates in force on its date.${slipText}`;
}

export function CostSummary({ summary, params }: { summary: CostFigures; params?: ChargesParams }) {
  if (summary.gross_profit_loss == null || summary.total_costs == null) return null;
  return (
    <div className="mb-6 p-4 bg-slate-50 rounded-lg">
      <div className="grid grid-cols-3 gap-4">
        <div>
          <div className="text-xs text-slate-500">Gross P&L (before charges)</div>
          <div className={`text-lg font-medium ${tone(summary.gross_profit_loss)}`}>{rupees(summary.gross_profit_loss)}</div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Charges & taxes</div>
          <div className="text-lg font-medium text-red-600">{rupees(-summary.total_costs)}</div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Net P&L</div>
          <div className={`text-lg font-medium ${tone(summary.total_profit_loss)}`}>{rupees(summary.total_profit_loss)}</div>
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">{chargesNote(params)}</p>
    </div>
  );
}

// ---------------------------------------------------------------- analytics

/** One traded day: its date (YYYY-MM-DD), the first entry's time (ISO, IST) and the day's net P&L. */
export interface AnalyticsTrade {
  date: string;
  entry_time: string;
  profit_loss: number;
}

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const SESSIONS: { label: string; from: string; to: string }[] = [
  { label: "Before 9:30", from: "00:00", to: "09:30" },
  { label: "Session 1 (9:30–10:30)", from: "09:30", to: "10:30" },
  { label: "Session 2 (10:30–1:00)", from: "10:30", to: "13:00" },
  { label: "Session 3 (1:00–2:30)", from: "13:00", to: "14:30" },
  { label: "After 2:30", from: "14:30", to: "24:00" },
];

function weekday(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return day >= 1 && day <= 5 ? WEEKDAYS[day - 1] : "Weekend";
}

/** HH:MM straight from the timestamp text: the API sends IST without an offset. */
const hhmm = (iso: string) => iso.slice(11, 16);

interface Bucket {
  label: string;
  trades: number;
  wins: number;
  net: number;
}

function bucketise(trades: AnalyticsTrade[], labels: string[], keyOf: (t: AnalyticsTrade) => string): Bucket[] {
  const map = new Map<string, Bucket>(labels.map((l) => [l, { label: l, trades: 0, wins: 0, net: 0 }]));
  for (const t of trades) {
    const k = keyOf(t);
    if (!map.has(k)) map.set(k, { label: k, trades: 0, wins: 0, net: 0 });
    const b = map.get(k)!;
    b.trades += 1;
    b.wins += t.profit_loss > 0 ? 1 : 0;
    b.net += t.profit_loss;
  }
  return [...map.values()];
}

function BucketTable({ title, rows }: { title: string; rows: Bucket[] }) {
  return (
    <div className="mb-6">
      <h4 className="mb-2 text-sm font-medium text-slate-800">{title}</h4>
      <div className="overflow-x-auto">
        <table className="w-full min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50">
            <tr>
              {["", "Trades", "Wins", "Success rate", "Net P&L", "Avg per trade"].map((h) => (
                <th key={h} className="px-3 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-slate-200">
            {rows.map((b) => (
              <tr key={b.label} className={b.trades === 0 ? "text-slate-400" : "text-slate-900"}>
                <td className="px-3 py-2 whitespace-nowrap font-medium">{b.label}</td>
                <td className="px-3 py-2">{b.trades}</td>
                <td className="px-3 py-2">{b.wins}</td>
                <td className="px-3 py-2">{b.trades ? `${((100 * b.wins) / b.trades).toFixed(0)}%` : "—"}</td>
                <td className={`px-3 py-2 ${b.trades ? tone(b.net) : ""}`}>{b.trades ? rupees(b.net) : "—"}</td>
                <td className={`px-3 py-2 ${b.trades ? tone(b.net) : ""}`}>{b.trades ? rupees(b.net / b.trades) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Analytics({ trades, unitNote, performance }:
  { trades: AnalyticsTrade[]; unitNote?: string; performance?: Performance }) {
  if (trades.length === 0) {
    return <p className="text-sm text-slate-500">No trades in this backtest.</p>;
  }
  const byDay = bucketise(trades, WEEKDAYS, (t) => weekday(t.date));
  const bySession = bucketise(trades, SESSIONS.map((s) => s.label), (t) => {
    const time = hhmm(t.entry_time);
    return SESSIONS.find((s) => time >= s.from && time < s.to)!.label;
  });
  return (
    <div>
      <p className="mb-4 text-xs text-slate-500">
        A success is a trade with a positive net P&L (after charges). {unitNote}
        {trades.length < 30 && " Small sample: with under 30 trades, these splits can be chance."}
      </p>
      {performance && <MonthlyTable rows={performance.periods.monthly} />}
      {performance && <BestWorst periods={performance.periods} />}
      <BucketTable title="By weekday" rows={byDay} />
      <BucketTable title="By entry session" rows={bySession} />
    </div>
  );
}

// ---------------------------------------------------------------- performance figures

/** The API's "performance" block (engine/metrics.py). A trade = one position; P&L net of charges. */
export interface ExitCount { count: number; pct: number }
export interface PerformanceBlock {
  trades: number;
  wins: number;
  losses: number;
  win_rate: number;              // %
  gross_profit: number;
  gross_loss: number;
  profit_factor: number | null;  // null = no losing trade
  net: number;
  charges: number;
  avg_per_trade: number;
  return_pct: number | null;
  exits: Record<"target" | "sl" | "trailed_sl" | "square_off" | "mixed", ExitCount>;
}
export interface Drawdown { rupees: number; pct: number }
export interface PeriodRow { period: string; trades: number; net: number }
export interface MonthRow { month: string; days: number; trades: number; wins: number; win_rate: number;
  gross: number; charges: number; net: number }
export interface Periods {
  monthly: MonthRow[];
  day: { best: PeriodRow | null; worst: PeriodRow | null };
  week: { best: PeriodRow | null; worst: PeriodRow | null };
  month: { best: PeriodRow | null; worst: PeriodRow | null };
}
/** The longest run of losses (or wins) in a row, in order of entry. */
export interface Run { trades: number; rupees: number; from: string; to: string }
export interface Performance extends PerformanceBlock {
  capital: number;
  max_drawdown_closed: Drawdown;
  max_drawdown_intraday: Drawdown;
  recovery_factor: number | null;
  by_side: { LONG: PerformanceBlock; SHORT: PerformanceBlock };
  periods: Periods;
  streaks?: { losing: Run | null; winning: Run | null };  // absent from an API older than 10 Dec 2026
}

export const DEFAULT_CAPITAL = 100000;

/** Starting capital: the base for drawdown % and return %. Empty = the server's default (₹1,00,000). */
export function CapitalField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex-1 mt-4 md:mt-0">
      <label htmlFor="capital" className="block mb-1 text-sm font-medium text-slate-700">Starting capital (₹)</label>
      <input id="capital" type="number" min={1} step="any" placeholder={String(DEFAULT_CAPITAL)} value={value}
        onChange={(e) => onChange(e.target.value)} className={INPUT} />
      <p className="mt-1 text-xs text-slate-500">For drawdown % and return %. Empty = ₹1,00,000.</p>
    </div>
  );
}

export function capitalRequest(value: string): { capital?: number } {
  const n = Number(value);
  return value.trim() !== "" && n > 0 ? { capital: n } : {};
}

const pf = (n: number | null, hasTrades: boolean) => (n == null ? (hasTrades ? "no losses" : "—") : n.toFixed(2));
const pct = (n: number) => `${n.toFixed(1)}%`;
const runValue = (r: Run | null) => (r ? `${r.trades} trade${r.trades === 1 ? "" : "s"}` : "—");
const runSub = (r: Run | null) =>
  r ? `${rupees(r.rupees)}, ${dayLabel(r.from)}${r.to !== r.from ? ` – ${dayLabel(r.to)}` : ""}` : "none";
const exitCell = (e: ExitCount) => `${e.count} (${pct(e.pct)})`;

function Stat({ label, value, sub, className = "text-slate-900" }:
  { label: string; value: string; sub?: string; className?: string }) {
  return (
    <div className="p-3 bg-slate-50 rounded-lg">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-lg font-medium ${className}`}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

/** Profit factor, drawdowns, recovery factor, exit rates, and long vs short. */
export function PerformancePanel({ p }: { p?: Performance }) {
  if (!p) return null;
  const has = p.trades > 0;
  const sides: [string, PerformanceBlock][] = [["All", p], ["Long", p.by_side.LONG], ["Short", p.by_side.SHORT]];
  return (
    <div className="mb-6">
      <h3 className="mb-2 text-md font-medium text-slate-800">Performance</h3>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Profit factor" value={pf(p.profit_factor, has)}
          sub={`${rupees(p.gross_profit)} won / ${rupees(p.gross_loss)} lost`} />
        <Stat label="Recovery factor" value={p.recovery_factor == null ? "—" : p.recovery_factor.toFixed(2)}
          sub="Net P&L ÷ max drawdown (intraday)" className={p.recovery_factor == null ? "text-slate-900" : tone(p.recovery_factor)} />
        <Stat label="Max drawdown (intraday)" value={pct(p.max_drawdown_intraday.pct)} className="text-red-600"
          sub={`${rupees(-p.max_drawdown_intraday.rupees)}, marked to market each minute`} />
        <Stat label="Max drawdown (closed trades)" value={pct(p.max_drawdown_closed.pct)} className="text-red-600"
          sub={`${rupees(-p.max_drawdown_closed.rupees)}, on equity after each trade`} />
        <Stat label="Target rate" value={pct(p.exits.target.pct)} sub={`${p.exits.target.count} of ${p.trades} trades fully at target`} />
        <Stat label="SL rate" value={pct(p.exits.sl.pct)} sub={`${p.exits.sl.count} of ${p.trades} trades fully at the original SL`} />
        <Stat label="Return on capital" value={p.return_pct == null ? "—" : pct(p.return_pct)}
          className={tone(p.net)} sub={`Starting capital ${rupees(p.capital)}`} />
        <Stat label="Other exits" value={`${p.exits.trailed_sl.count} / ${p.exits.square_off.count} / ${p.exits.mixed.count}`}
          sub="trailed SL / square-off / mixed" />
        {p.streaks && (
          <>
            <Stat label="Longest losing run" value={runValue(p.streaks.losing)} className={p.streaks.losing ? "text-red-600" : "text-slate-900"}
              sub={runSub(p.streaks.losing)} />
            <Stat label="Longest winning run" value={runValue(p.streaks.winning)} className={p.streaks.winning ? "text-green-700" : "text-slate-900"}
              sub={runSub(p.streaks.winning)} />
            <Stat label="Capital at 2× the worst drawdown" value={has ? rupees(2 * p.max_drawdown_intraday.rupees) : "—"}
              sub="Twice the intraday max drawdown, for these lots: room to keep trading through the worst stretch again" />
          </>
        )}
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50">
            <tr>
              {["", "Trades", "Win rate", "Net P&L", "Avg per trade", "Profit factor", "Target rate", "SL rate", "Charges"].map((h) => (
                <th key={h} className="px-3 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-slate-200">
            {sides.map(([label, b]) => (
              <tr key={label} className={b.trades === 0 ? "text-slate-400" : "text-slate-900"}>
                <td className="px-3 py-2 whitespace-nowrap font-medium">{label}</td>
                <td className="px-3 py-2">{b.trades}</td>
                <td className="px-3 py-2">{b.trades ? pct(b.win_rate) : "—"}</td>
                <td className={`px-3 py-2 ${b.trades ? tone(b.net) : ""}`}>{b.trades ? rupees(b.net) : "—"}</td>
                <td className={`px-3 py-2 ${b.trades ? tone(b.avg_per_trade) : ""}`}>{b.trades ? rupees(b.avg_per_trade) : "—"}</td>
                <td className="px-3 py-2">{pf(b.profit_factor, b.trades > 0)}</td>
                <td className="px-3 py-2">{b.trades ? exitCell(b.exits.target) : "—"}</td>
                <td className="px-3 py-2">{b.trades ? exitCell(b.exits.sl) : "—"}</td>
                <td className="px-3 py-2">{b.trades ? rupees(b.charges) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        A trade is one position: the parts of a T1/T2 position count as one trade, and an Algo 2 reversal as a
        second. All P&L is after charges. Target rate counts trades where every part hit its target; SL rate,
        trades where every part hit the original stop (a stop moved by trailing counts as "trailed SL").
        Drawdown % is the fall from the highest equity so far (starting capital + P&L).
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- tune period vs test period

/** Test-period dates (optional): the same settings are also run on these, without the pattern analysis. */
export interface TestPeriod { start: string; end: string }
export const NO_TEST_PERIOD: TestPeriod = { start: "", end: "" };

export function TestPeriodFields({ value, onChange }: { value: TestPeriod; onChange: (v: TestPeriod) => void }) {
  return (
    <div className="mb-4 p-4 rounded-lg border border-slate-200">
      <div className="mb-2 text-sm font-medium text-slate-700">Check on another period (optional)</div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
        Test period from
        <input type="date" aria-label="Test period start" value={value.start}
          onChange={(e) => onChange({ ...value, start: e.target.value })} className="px-2 py-1 border rounded-md border-slate-300" />
        to
        <input type="date" aria-label="Test period end" value={value.end}
          onChange={(e) => onChange({ ...value, end: e.target.value })} className="px-2 py-1 border rounded-md border-slate-300" />
        {(value.start || value.end) && (
          <button type="button" className="text-cyan-700 hover:underline" onClick={() => onChange(NO_TEST_PERIOD)}>Clear</button>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Runs the same settings and strategy on these dates too (without the all-pattern analysis) and shows both side by
        side. Tune on the main dates, then pick test dates you did not tune on: if the result holds there, the
        settings are less likely to be fitted to chance. Empty = off.
      </p>
    </div>
  );
}

export interface PeriodResult { label: string; from: string; to: string; p: Performance }

/** The main run and the test run side by side, on the figures that say whether an edge holds. */
export function ComparePanel({ main, test }: { main: PeriodResult; test: PeriodResult }) {
  const days = (p: Performance) => p.periods.monthly.reduce((n, m) => n + m.days, 0);
  const rows: [string, (p: Performance) => string, ((p: Performance) => string)?][] = [
    ["Days tested", (p) => String(days(p))],
    ["Trades", (p) => String(p.trades)],
    ["Win rate", (p) => (p.trades ? pct(p.win_rate) : "—")],
    ["Net P&L", (p) => (p.trades ? rupees(p.net) : "—"), (p) => tone(p.net)],
    ["Avg net per trade", (p) => (p.trades ? rupees(p.avg_per_trade) : "—"), (p) => tone(p.avg_per_trade)],
    ["Net per 100 days tested", (p) => (days(p) ? rupees((p.net / days(p)) * 100) : "—"), (p) => tone(p.net)],
    ["Profit factor", (p) => pf(p.profit_factor, p.trades > 0)],
    ["Max drawdown (intraday)", (p) => (p.trades ? `${rupees(-p.max_drawdown_intraday.rupees)} (${pct(p.max_drawdown_intraday.pct)})` : "—")],
    ["Recovery factor", (p) => (p.recovery_factor == null ? "—" : p.recovery_factor.toFixed(2))],
    ["Longest losing run", (p) => (p.streaks ? runValue(p.streaks.losing) : "—")],
  ];
  const span = (r: PeriodResult) => `${dayLabel(r.from)}${r.to !== r.from ? ` – ${dayLabel(r.to)}` : ""}`;
  return (
    <div className="mb-6">
      <h3 className="mb-2 text-md font-medium text-slate-800">Main period vs test period</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-3 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wider"></th>
              {[main, test].map((r) => (
                <th key={r.label} className="px-3 py-2 text-left text-xs font-medium text-slate-500 tracking-wider">
                  <span className="uppercase">{r.label}</span><div className="font-normal normal-case">{span(r)}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-slate-200">
            {rows.map(([label, value, cls]) => (
              <tr key={label}>
                <td className="px-3 py-2 whitespace-nowrap text-slate-600">{label}</td>
                {[main, test].map((r) => (
                  <td key={r.label} className={`px-3 py-2 whitespace-nowrap ${cls && r.p.trades ? cls(r.p) : "text-slate-900"}`}>{value(r.p)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Periods differ in length, so compare the rates (win rate, average per trade, net per 100 days, profit factor,
        recovery factor), not the totals. The test run trades the same strategy; the main run&apos;s pattern table is not repeated.
      </p>
    </div>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const dayLabel = (iso: string) => `${Number(iso.slice(8, 10))} ${monthLabel(iso.slice(0, 7))}`;

function MonthlyTable({ rows }: { rows: MonthRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="mb-6">
      <h4 className="mb-2 text-sm font-medium text-slate-800">Monthly performance</h4>
      <div className="overflow-x-auto">
        <table className="w-full min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50">
            <tr>
              {["Month", "Days tested", "Trades", "Win rate", "Gross P&L", "Charges", "Net P&L"].map((h) => (
                <th key={h} className="px-3 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-slate-200">
            {rows.map((m) => (
              <tr key={m.month} className={m.trades === 0 ? "text-slate-400" : "text-slate-900"}>
                <td className="px-3 py-2 whitespace-nowrap font-medium">{monthLabel(m.month)}</td>
                <td className="px-3 py-2">{m.days}</td>
                <td className="px-3 py-2">{m.trades}</td>
                <td className="px-3 py-2">{m.trades ? pct(m.win_rate) : "—"}</td>
                <td className={`px-3 py-2 ${m.trades ? tone(m.gross) : ""}`}>{m.trades ? rupees(m.gross) : "—"}</td>
                <td className="px-3 py-2">{m.trades ? rupees(m.charges) : "—"}</td>
                <td className={`px-3 py-2 ${m.trades ? tone(m.net) : ""}`}>{m.trades ? rupees(m.net) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BestWorst({ periods }: { periods: Periods }) {
  const rows: [string, { best: PeriodRow | null; worst: PeriodRow | null }, (k: string) => string][] = [
    ["Day", periods.day, dayLabel],
    ["Week", periods.week, (k) => `week of ${dayLabel(k)}`],
    ["Month", periods.month, monthLabel],
  ];
  const cell = (r: PeriodRow | null, label: (k: string) => string) =>
    r ? <><span className="font-medium">{label(r.period)}</span>{" "}
      <span className={tone(r.net)}>{rupees(r.net)}</span>{" "}
      <span className="text-slate-500">({r.trades} trade{r.trades === 1 ? "" : "s"})</span></> : "—";
  return (
    <div className="mb-6">
      <h4 className="mb-2 text-sm font-medium text-slate-800">Best and worst periods (net P&L)</h4>
      <div className="overflow-x-auto">
        <table className="w-full min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50">
            <tr>
              {["", "Best", "Worst"].map((h) => (
                <th key={h} className="px-3 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-slate-200">
            {rows.map(([name, r, label]) => (
              <tr key={name}>
                <td className="px-3 py-2 whitespace-nowrap font-medium">{name}</td>
                <td className="px-3 py-2">{cell(r.best, label)}</td>
                <td className="px-3 py-2">{cell(r.worst, label)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-slate-500">Only periods with at least one trade. Weeks start on Monday.</p>
    </div>
  );
}

// ---------------------------------------------------------------- tabs

export function Tabs<T extends string>({ tabs, active, onChange }: { tabs: T[]; active: T; onChange: (t: T) => void }) {
  return (
    <div className="mb-4 flex gap-2 border-b border-slate-200">
      {tabs.map((t) => (
        <button
          key={t}
          type="button"
          onClick={() => onChange(t)}
          className={`px-4 py-2 text-sm font-medium -mb-px border-b-2 ${
            active === t ? "border-cyan-600 text-cyan-700" : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          {t}
        </button>
      ))}
    </div>
  );
}
