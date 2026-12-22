import { useEffect, useState } from "react";
import type { MetaFunction } from "@remix-run/node";
import {
  EntryLimitsFields, entryLimitsLabel, entryLimitsRequest, NO_TRAILING, TargetsFields, targetsLabel, targetsRequest,
  IndicatorFields, indicatorsFromParams, indicatorsLabel, indicatorsRequest, NO_INDICATORS, type IndicatorParams,
  type IndicatorValues, TRADE_DAYS, TrailingFields, trailingLabel, trailingRequest, type Basis, type EntryLimits, type PartialTargetParam,
  type TargetRow, type TradeDay, type TrailingValues, type TrailStepParam,
} from "~/app/components/backtest/insights";

export const meta: MetaFunction = () => [{ title: "Live Trading (ORB) | Admin Dashboard" }];

let API_URL = import.meta.env.VITE_API_BASE_URL ? import.meta.env.VITE_API_BASE_URL : "https://algo-api.evoqins.dev";

const INPUT =
  "block w-full px-3 py-2 border rounded-md border-slate-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500";
const BUTTON = "px-3 py-1.5 text-sm font-medium rounded-md border";

// ---------------------------------------------------------------- API shapes

interface AlgoConfig {
  x_time: string;
  y_time: string;
  entry_time: string;
  stop_loss: number | null;
  target: number | null;
  lot_size: number;
  targets?: PartialTargetParam[] | null;
  trail_sl_steps?: TrailStepParam[] | null;
  trail_target_steps?: TrailStepParam[] | null;
  entry_restriction_time?: string | null;
  trade_days?: string[] | null;
  flat_charges_per_lot: number;
  expiry: "nearest" | "next";
  sl_basis?: Basis;
  target_basis?: Basis;
  indicators?: IndicatorParams | null;
}

interface DayStatus {
  status: string;
  detail: { message?: string; high?: number; low?: number; high_time?: string; low_time?: string; nifty?: number; last_candle?: string; warnings?: string[] };
}

interface Algo {
  id: number;
  name: string;
  config: AlgoConfig;
  active: boolean;
  activated_at?: string | null;
  today?: DayStatus | null;
  has_trades: boolean;
}

interface EngineStatus {
  running: boolean;
  last_tick?: string | null;
  message: string;
  kite_ok?: boolean | null;
  last_error?: string | null;
}

interface PaperTrade {
  id: number;
  algo_id: number;
  algo_name: string;
  day: string;
  label: string;
  status: "placing" | "open" | "closed" | "unresolved" | "skipped" | "failed";
  mode?: string;
  exit_pending?: string | null;
  side: string;
  option_type?: string;
  tradingsymbol?: string;
  strike?: number;
  expiry?: string;
  lots: number;
  lot_size: number;
  quantity: number;
  signal_time: string;
  nifty_entry: number;
  nifty_stop?: number | null;
  nifty_target?: number | null;
  premium_stop?: number | null;
  premium_target?: number | null;
  entry_time?: string | null;
  entry_price?: number | null;
  entry_source?: string | null;
  nifty_exit?: number | null;
  exit_time?: string | null;
  exit_price?: number | null;
  exit_source?: string | null;
  exit_type?: string | null;
  gross?: number | null;
  charges?: number | null;
  entry_charges?: number | null;
  exit_charges?: number | null;
  charges_estimate?: number | null;
  charges_source?: string | null;
  net?: number | null;
  pnl_pct?: number | null;
  remarks: string;
}

interface LiveLimits {
  max_lots: number;
  max_open_positions: number;
  max_entries_per_day: number;
  daily_loss_limit: number;
  latest_exit: string;
  backstop_pct: number;
}

interface Halt {
  reason: string;
  day?: string | null;
  at: string;
}

type Mode = "off" | "dry_run" | "live";

interface Journal {
  summary: { trades: number; closed: number; open: number; skipped?: number; unresolved?: number; wins: number; losses: number; gross: number; charges: number; net: number };
  trades: PaperTrade[];
}

// ---------------------------------------------------------------- form

interface FormValues {
  name: string;
  xTime: string;
  yTime: string;
  entryTime: string;
  stopLoss: string;
  target: string;
  lots: string;
  targets: TargetRow[];
  trailing: TrailingValues;
  limits: EntryLimits;
  chargesPerLot: string;
  expiry: "nearest" | "next";
  slBasis: Basis;
  targetBasis: Basis;
  indicators: IndicatorValues;
}

const NEW_FORM: FormValues = {
  name: "", xTime: "11:00", yTime: "14:30", entryTime: "09:15", stopLoss: "50", target: "100", lots: "1",
  targets: [], trailing: NO_TRAILING, limits: { noTradesFrom: "", days: [...TRADE_DAYS] }, chargesPerLot: "80",
  expiry: "nearest", slBasis: "nifty", targetBasis: "nifty", indicators: NO_INDICATORS,
};

const str = (n?: number | null) => (n == null ? "" : String(n));

function formFromAlgo(a: Algo): FormValues {
  const c = a.config;
  const steps = (s?: TrailStepParam[] | null) =>
    s && s.length ? s.map((x) => ({ trigger: str(x.trigger), to: str(x.to), basis: x.basis ?? "nifty" }))
      : [{ trigger: "", to: "" }];
  return {
    name: a.name, xTime: c.x_time, yTime: c.y_time, entryTime: c.entry_time, stopLoss: str(c.stop_loss),
    target: str(c.target), lots: String(c.lot_size),
    targets: (c.targets ?? []).map((t) => ({ points: str(t.points), percent: str(t.percent) })),
    trailing: { sl: steps(c.trail_sl_steps), target: steps(c.trail_target_steps) },
    limits: {
      noTradesFrom: c.entry_restriction_time ?? "",
      days: (c.trade_days ?? [...TRADE_DAYS]).filter((d): d is TradeDay => (TRADE_DAYS as readonly string[]).includes(d)),
    },
    chargesPerLot: str(c.flat_charges_per_lot), expiry: c.expiry,
    slBasis: c.sl_basis ?? "nifty", targetBasis: c.target_basis ?? "nifty",
    indicators: indicatorsFromParams(c.indicators),
  };
}

function requestFromForm(f: FormValues) {
  const num = (s: string) => (s.trim() === "" ? null : Number(s));
  return {
    name: f.name, x_time: f.xTime, y_time: f.yTime, entry_time: f.entryTime,
    stop_loss: num(f.stopLoss), target: num(f.target), lot_size: Number(f.lots) || 0,
    ...targetsRequest(f.targets), ...trailingRequest(f.trailing, true), ...entryLimitsRequest(f.limits),
    flat_charges_per_lot: num(f.chargesPerLot) ?? 80, expiry: f.expiry,
    sl_basis: f.slBasis, target_basis: f.targetBasis, ...indicatorsRequest(f.indicators),
  };
}

function settingsLabel(c: AlgoConfig): string {
  const prem = (b?: Basis) => (b === "premium" ? " (premium)" : "");
  const several = targetsLabel(c.targets);
  const target = several ? several + prem(c.target_basis) : c.target ? `Target ${c.target}${prem(c.target_basis)}` : "no target";
  return [
    `Range 09:15-${c.x_time}`, `square-off ${c.y_time}`, c.entry_time !== "09:15" ? `no entries before ${c.entry_time}` : null,
    c.stop_loss ? `SL ${c.stop_loss}${prem(c.sl_basis)}` : "no SL", target, `${c.lot_size} lot${c.lot_size === 1 ? "" : "s"}`,
    `${c.expiry} expiry`, `₹${c.flat_charges_per_lot}/lot charges`,
  ].filter(Boolean).join(" · ");
}

// ---------------------------------------------------------------- helpers

const hhmm = (iso?: string | null) => (iso ? iso.slice(11, 16) : "");
const money = (n?: number | null) =>
  n == null ? "" : `${n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const pnlClass = (n?: number | null) => (n == null ? "" : n > 0 ? "text-green-700" : n < 0 ? "text-red-700" : "");

// Charges: an estimate while the trade is open (the buy's charges + the sell's at the entry price, as Kite's
// order window shows); after the exit, buy + sell from Kite's contract-note calculator.
const chargesNote = (t: { charges?: number | null; charges_estimate?: number | null; charges_source?: string | null }) =>
  [t.charges == null && t.charges_estimate != null ? "Estimated round trip, if it sold at the entry price" : "",
   t.charges_source || ""].filter(Boolean).join(" · ");

const DAY_STATUS: Record<string, string> = {
  watching: "Recording the range", waiting_breakout: "Waiting for breakout", in_trade: "In trade",
  done: "Done for today", not_trade_day: "Not a trading day", waiting: "Waiting for data",
};

const KEY_STORE = "algo.liveKey";

async function call(path: string, init?: RequestInit) {
  const key = typeof window !== "undefined" ? window.localStorage.getItem(KEY_STORE) ?? "" : "";
  const res = await fetch(`${API_URL}${path}`, { ...init, headers: { "Content-Type": "application/json", "X-Live-Key": key } });
  if (!res.ok) {
    const detail = await res.json().then((b) => b?.detail).catch(() => null);
    throw new Error(typeof detail === "string" ? detail : `${res.status} ${res.statusText}`);
  }
  return res.json();
}

function toCsv(rows: PaperTrade[]): string {
  const cols: [string, (t: PaperTrade) => unknown][] = [
    ["Date", (t) => t.day], ["Algo", (t) => t.algo_name], ["Part", (t) => t.label], ["Status", (t) => t.status],
    ["Option", (t) => t.tradingsymbol], ["Strike", (t) => t.strike], ["Type", (t) => t.option_type],
    ["Expiry", (t) => t.expiry], ["Lots", (t) => t.lots], ["Lot size", (t) => t.lot_size], ["Quantity", (t) => t.quantity],
    ["NIFTY signal time", (t) => t.signal_time], ["NIFTY entry", (t) => t.nifty_entry],
    ["NIFTY SL", (t) => t.nifty_stop], ["NIFTY target", (t) => t.nifty_target],
    ["Premium SL", (t) => t.premium_stop], ["Premium target", (t) => t.premium_target],
    ["Entry time", (t) => t.entry_time], ["Entry price", (t) => t.entry_price], ["Entry price source", (t) => t.entry_source],
    ["Exit type", (t) => t.exit_type], ["Exit time", (t) => t.exit_time], ["Exit price", (t) => t.exit_price],
    ["Exit price source", (t) => t.exit_source], ["NIFTY exit", (t) => t.nifty_exit],
    ["P&L", (t) => t.gross], ["P&L %", (t) => t.pnl_pct], ["Charges", (t) => t.charges], ["Buy charges", (t) => t.entry_charges],
    ["Sell charges", (t) => t.exit_charges], ["Estimated charges at entry", (t) => t.charges_estimate],
    ["Charges source", (t) => t.charges_source], ["Net P&L", (t) => t.net],
    ["Remarks", (t) => t.remarks],
  ];
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.map((c) => c[0]).join(","), ...rows.map((r) => cols.map((c) => esc(c[1](r))).join(","))].join("\n");
}

// ---------------------------------------------------------------- page

export default function LiveTrading() {
  const [engine, setEngine] = useState<EngineStatus | null>(null);
  const [algos, setAlgos] = useState<Algo[]>([]);
  const [journal, setJournal] = useState<Journal | null>(null);
  const [filter, setFilter] = useState({ algo: "", start: "", end: "" });
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [form, setForm] = useState<FormValues>(NEW_FORM);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [remarks, setRemarks] = useState<Record<number, string>>({});
  const [mode, setMode] = useState<Mode | null>(null);
  const [limits, setLimits] = useState<LiveLimits | null>(null);
  const [halt, setHalt] = useState<Halt | null>(null);
  const [realised, setRealised] = useState<number | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [hasKey, setHasKey] = useState(false);

  const loadStatus = async () => {
    try {
      const data = await call("/live/status");
      setMode(data.mode);
      setLimits(data.limits);
      setHalt(data.halt ?? null);
      setRealised(data.realised_today ?? null);
      setEngine(data.engine);
      setAlgos(data.algos);
    } catch (e) {
      setEngine(null);
      setMode(null);
      setError(`Could not reach live trading: ${(e as Error).message}`);
    }
  };

  const saveKey = () => {
    window.localStorage.setItem(KEY_STORE, keyInput.trim());
    setHasKey(!!keyInput.trim());
    setKeyInput("");
    setError(null);
    loadStatus();
    loadJournal();
  };

  const forgetKey = () => {
    window.localStorage.removeItem(KEY_STORE);
    setHasKey(false);
    setMode(null);
    setAlgos([]);
    setJournal(null);
  };

  const start = (a: Algo) => {
    if (mode === "live") {
      const typed = window.prompt(
        `"${a.name}" will place REAL orders with real money on the Kite account from its next breakout.\n\n` +
        `Type REAL MONEY to start it.`);
      if (typed !== "REAL MONEY") return;
      act(() => call(`/live/algos/${a.id}/start`, { method: "POST", body: JSON.stringify({ confirm: "REAL MONEY" }) }));
    } else {
      act(() => call(`/live/algos/${a.id}/start`, { method: "POST", body: "{}" }));
    }
  };

  const kill = () => {
    if (!window.confirm("Kill switch: sell every open live position now, stop every live algo, and block new trades " +
      "until you resume. Continue?")) return;
    act(() => call("/live/kill", { method: "POST", body: JSON.stringify({ reason: "kill switch on the page" }) }));
  };

  const resume = () => {
    if (window.confirm("Resume live trading? Algos stay stopped until you start them again.")) {
      act(() => call("/live/resume", { method: "POST" }));
    }
  };

  const loadJournal = async () => {
    const q = new URLSearchParams();
    if (filter.algo) q.set("algo_id", filter.algo);
    if (filter.start) q.set("start", filter.start);
    if (filter.end) q.set("end", filter.end);
    try {
      setJournal(await call(`/live/journal?${q}`));
    } catch (e) {
      setError(`Could not load the journal: ${(e as Error).message}`);
    }
  };

  useEffect(() => {
    API_URL = window.location.hostname === "localhost" ? "http://localhost:8000" : "https://algo-api.evoqins.dev";
    const stored = !!window.localStorage.getItem(KEY_STORE);
    setHasKey(stored);
    if (stored) loadStatus();
  }, []);

  useEffect(() => {
    if (!window.localStorage.getItem(KEY_STORE)) return;
    loadJournal();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && window.localStorage.getItem(KEY_STORE)) {
        loadStatus();
        loadJournal();
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [filter]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await loadStatus();
      await loadJournal();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const body = JSON.stringify(requestFromForm(form));
    const ok = await act(() =>
      editing === "new" ? call("/live/algos", { method: "POST", body }) : call(`/live/algos/${editing}`, { method: "PUT", body }));
    if (ok) setEditing(null);
  };

  const remove = (a: Algo) => {
    const what = a.has_trades
      ? `Archive "${a.name}"? It stops, disappears from this list, and its trades stay in the journal.`
      : `Delete "${a.name}"?`;
    if (window.confirm(what)) act(() => call(`/live/algos/${a.id}`, { method: "DELETE" }));
  };

  const saveRemarks = (t: PaperTrade) => {
    const value = remarks[t.id];
    if (value === undefined || value === t.remarks) return;
    act(() => call(`/live/trades/${t.id}/remarks`, { method: "PUT", body: JSON.stringify({ remarks: value }) }));
  };

  const download = () => {
    if (!journal) return;
    const blob = new Blob([toCsv(journal.trades)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `live-journal-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const set = (patch: Partial<FormValues>) => setForm({ ...form, ...patch });
  // Days booked at several targets show T1, T2, ... on each row.
  const split = new Set((journal?.trades ?? []).filter((t) => t.label !== "T1").map((t) => `${t.algo_id}|${t.day}`));

  return (
    <div className="container mx-auto p-4">
      <h1 className="text-2xl font-bold mb-2">Live Trading (ORB)</h1>
      <p className="mb-4 text-sm text-slate-600">
        The same setups and rules as Paper Trading, but each breakout places a real order: it buys the at-the-money option
        (CE when NIFTY breaks up, PE when it breaks down) and sells it at the SL, target, trailing SL or square-off. Prices
        in the journal are the actual average fills. Intraday (MIS) only. Candle-confirmation patterns are not used here.
      </p>

      {/* Key */}
      {!hasKey ? (
        <div className="mb-4 p-4 bg-white rounded-xl shadow-md text-sm">
          <p className="mb-2"><strong>Enter the live trading key</strong> (set on the server as LIVE_API_KEY). It stays in this browser only.</p>
          <div className="flex gap-2">
            <input type="password" autoComplete="off" className={`${INPUT} max-w-md`} value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)} placeholder="Live trading key" />
            <button type="button" className={`${BUTTON} border-cyan-600 bg-cyan-600 text-white`} onClick={saveKey}
              disabled={!keyInput.trim()}>Unlock</button>
          </div>
        </div>
      ) : (
        <div className="mb-2 text-right text-xs">
          <button type="button" className="underline text-slate-500" onClick={forgetKey}>Lock this page (forget the key)</button>
        </div>
      )}

      {/* Mode, limits, halt, kill switch */}
      {hasKey && mode && (
        <div className={`mb-4 p-4 rounded-xl shadow-md text-sm ${mode === "live" ? "bg-red-50 border border-red-300"
          : mode === "dry_run" ? "bg-amber-50 border border-amber-300" : "bg-slate-50 border border-slate-300"}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <strong className="text-base">
                {mode === "live" ? "LIVE: real orders, real money" : mode === "dry_run" ? "DRY RUN: orders are logged, none is sent"
                  : "OFF: live trading is switched off on the server"}
              </strong>
              {limits && (
                <div className="mt-1 text-xs text-slate-700">
                  Limits (set on the server): max {limits.max_lots} lot(s) per algo · {limits.max_open_positions} open
                  position(s) · {limits.max_entries_per_day} buys a day · stop for the day at a ₹
                  {limits.daily_loss_limit.toLocaleString("en-IN")} loss · square-off by {limits.latest_exit} · exchange
                  backstop stop {limits.backstop_pct}% below the buy price
                </div>
              )}
              {realised != null && <div className="mt-1 text-xs"><strong>Today&apos;s realised net:</strong> ₹{realised.toLocaleString("en-IN")}</div>}
            </div>
            {mode !== "off" && (
              <div className="flex gap-2">
                {halt ? (
                  <button type="button" disabled={busy} className={`${BUTTON} border-green-600 text-green-700 bg-white`} onClick={resume}>
                    Resume trading
                  </button>
                ) : null}
                <button type="button" disabled={busy} className={`${BUTTON} border-red-700 bg-red-700 text-white hover:bg-red-800`} onClick={kill}>
                  Kill switch: exit all now
                </button>
              </div>
            )}
          </div>
          {halt && (
            <div className="mt-2 p-2 rounded bg-red-100 text-red-900">
              <strong>Trading is halted</strong> since {halt.at.replace("T", " ")}: {halt.reason}.
              {halt.day ? " New trades resume tomorrow." : " No new trades until you resume."}
            </div>
          )}
        </div>
      )}

      {/* Engine status */}
      <div className="mb-4 p-4 bg-white rounded-xl shadow-md text-sm">
        {engine ? (
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <span><strong>Engine:</strong> {engine.running ? "Running" : "Not running"}: {engine.message}</span>
            <span>
              <strong>Kite:</strong>{" "}
              {engine.kite_ok == null ? "Not checked yet" : engine.kite_ok ? "OK" : "Not OK: log in on the API Token page"}
            </span>
            <span><strong>Last check:</strong> {engine.last_tick ? engine.last_tick.replace("T", " ") : "never"}</span>
            {engine.last_error && <span className="text-red-700"><strong>Last error:</strong> {engine.last_error}</span>}
          </div>
        ) : (
          <span>Engine status unavailable.</span>
        )}
        <p className="mt-2 text-xs text-slate-500">
          The Kite login expires every morning: log in on the API Token page before 09:15 on each trading day, or nothing is
          traded until you do. Orders are accepted only from the server&apos;s static IP whitelisted in the Kite Connect app.
          A breakout seen more than 2 minutes late is never chased.
        </p>
      </div>

      {error && <div className="mb-4 p-3 rounded-md bg-red-50 text-red-800 text-sm">{error}</div>}

      {/* Algos */}
      <div className="p-6 bg-white rounded-xl shadow-md mb-4">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-medium text-slate-900">Algos</h2>
          {editing === null && (
            <button type="button" className={`${BUTTON} border-cyan-600 bg-cyan-600 text-white hover:bg-cyan-700`}
              onClick={() => { setForm({ ...NEW_FORM, name: `ORB ${algos.length + 1}` }); setEditing("new"); }}>
              + New algo
            </button>
          )}
        </div>

        {algos.length === 0 && editing === null && <p className="text-sm text-slate-500">No algos yet. Create one to start.</p>}

        {editing === null && algos.map((a) => (
          <div key={a.id} className="mb-3 p-4 rounded-lg border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-medium">
                {a.name}{" "}
                <span className={`ml-2 px-2 py-0.5 rounded text-xs ${a.active ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-700"}`}>
                  {a.active ? "Running" : "Stopped"}
                </span>
              </div>
              <div className="flex gap-2">
                {a.active ? (
                  <button type="button" disabled={busy} className={`${BUTTON} border-slate-300 hover:bg-slate-50`}
                    onClick={() => act(() => call(`/live/algos/${a.id}/stop`, { method: "POST" }))}>Stop</button>
                ) : (
                  <button type="button" disabled={busy} className={`${BUTTON} border-green-600 text-green-700 hover:bg-green-50`}
                    onClick={() => start(a)}>Start</button>
                )}
                <button type="button" disabled={busy} className={`${BUTTON} border-slate-300 hover:bg-slate-50`}
                  onClick={() => { setForm(formFromAlgo(a)); setEditing(a.id); }}>Edit</button>
                <button type="button" disabled={busy} className={`${BUTTON} border-red-300 text-red-700 hover:bg-red-50`}
                  onClick={() => remove(a)}>{a.has_trades ? "Archive" : "Delete"}</button>
              </div>
            </div>
            <div className="mt-2 text-xs text-slate-600">{settingsLabel(a.config)}</div>
            <div className="text-xs text-slate-600">
              Trailing: {trailingLabel(a.config)} · {entryLimitsLabel(a.config, a.config.y_time)}
              {a.config.indicators ? ` · Indicators: ${indicatorsLabel(a.config.indicators)}` : ""}
            </div>
            {a.active && (
              <div className="mt-2 text-sm">
                <strong>Today:</strong>{" "}
                {a.today ? (
                  <>
                    {DAY_STATUS[a.today.status] ?? a.today.status}
                    {a.today.detail.message ? `: ${a.today.detail.message}` : ""}
                    {a.today.detail.high != null && (
                      <span className="text-slate-600">
                        {" "}· range high {a.today.detail.high}
                        {a.today.detail.high_time && ` at ${a.today.detail.high_time}`}, low {a.today.detail.low}
                        {a.today.detail.low_time && ` at ${a.today.detail.low_time}`}
                        {a.today.detail.nifty != null && ` · NIFTY ${a.today.detail.nifty} at ${a.today.detail.last_candle}`}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-slate-600">nothing yet (starts with the next market minute)</span>
                )}
              </div>
            )}
          </div>
        ))}

        {editing !== null && (
          <div>
            <h3 className="mb-3 font-medium">{editing === "new" ? "New algo" : "Edit algo"}</h3>
            <div className="grid md:grid-cols-2 gap-4 mb-4">
              <label className="text-sm font-medium text-slate-700">Name
                <input className={INPUT} value={form.name} onChange={(e) => set({ name: e.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Lots
                <input type="number" min="1" className={INPUT} value={form.lots} onChange={(e) => set({ lots: e.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">X Time (opening range ends)
                <input type="time" className={INPUT} value={form.xTime} onChange={(e) => set({ xTime: e.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Y Time (square-off)
                <input type="time" className={INPUT} value={form.yTime} onChange={(e) => set({ yTime: e.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Entry Time (no trades before)
                <input type="time" className={INPUT} value={form.entryTime} onChange={(e) => set({ entryTime: e.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Option expiry
                <select className={INPUT} value={form.expiry} onChange={(e) => set({ expiry: e.target.value as "nearest" | "next" })}>
                  <option value="nearest">Nearest expiry</option>
                  <option value="next">Next expiry</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">Stop Loss (points, 0 = off)
                <div className="flex gap-2">
                  <input type="number" className={INPUT} value={form.stopLoss} onChange={(e) => set({ stopLoss: e.target.value })} />
                  <select aria-label="Stop Loss points on" className={`${INPUT} w-44`} value={form.slBasis}
                    onChange={(e) => set({ slBasis: e.target.value as Basis })}>
                    <option value="nifty">on NIFTY</option>
                    <option value="premium">on option premium</option>
                  </select>
                </div>
              </label>
              <label className="text-sm font-medium text-slate-700">Target, or T1/T2 below (points, 0 = off)
                <div className="flex gap-2">
                  <input type="number" className={INPUT} value={form.target} onChange={(e) => set({ target: e.target.value })} />
                  <select aria-label="Target points on" className={`${INPUT} w-44`} value={form.targetBasis}
                    onChange={(e) => set({ targetBasis: e.target.value as Basis })}>
                    <option value="nifty">on NIFTY</option>
                    <option value="premium">on option premium</option>
                  </select>
                </div>
              </label>
              <label className="text-sm font-medium text-slate-700">Charges (₹ per lot, buy + sell together)
                <input type="number" min="0" className={INPUT} value={form.chargesPerLot} onChange={(e) => set({ chargesPerLot: e.target.value })} />
              </label>
            </div>
            <TargetsFields rows={form.targets} onChange={(targets) => set({ targets })} />
            <TrailingFields withBasis value={form.trailing} onChange={(trailing) => set({ trailing })} />
            <IndicatorFields value={form.indicators} onChange={(indicators) => set({ indicators })} />
            <EntryLimitsFields value={form.limits} onChange={(limits) => set({ limits })}
              note="Empty = new trades until the square-off time. A trade already open runs to its SL, target or square-off." />
            <p className="mb-4 text-xs text-slate-500">
              Each level is in NIFTY points (as in the backtest) or in points on the option premium, measured from the
              option&apos;s buy price: e.g. a premium trailing step &quot;at +20 move SL to +4&quot; moves the SL to the buy
              price + 4 once the option is 20 up. A trailing step&apos;s trigger and new level are both on its series. A
              premium SL fills at its level (at the minute&apos;s open if the option opened through it); a premium target at
              its level. When levels are on different series and both are hit in the same minute, the SL counts. Premium
              levels work only here: the backtest stays on NIFTY, because Kite has no minute data for expired options.
              The journal records the option&apos;s own prices, so its P&amp;L is the option P&amp;L. A change applies from
              the next trading day if this algo has already traded today.
            </p>
            <div className="flex gap-2">
              <button type="button" disabled={busy} className={`${BUTTON} border-cyan-600 bg-cyan-600 text-white hover:bg-cyan-700`} onClick={save}>
                Save
              </button>
              <button type="button" className={`${BUTTON} border-slate-300 hover:bg-slate-50`} onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      {/* Journal */}
      <div className="p-6 bg-white rounded-xl shadow-md">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
          <h2 className="text-lg font-medium text-slate-900">Journal</h2>
          <div className="flex flex-wrap items-end gap-2 text-sm">
            <label>Algo
              <select className={INPUT} value={filter.algo} onChange={(e) => setFilter({ ...filter, algo: e.target.value })}>
                <option value="">All</option>
                {algos.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <label>From
              <input type="date" className={INPUT} value={filter.start} onChange={(e) => setFilter({ ...filter, start: e.target.value })} />
            </label>
            <label>To
              <input type="date" className={INPUT} value={filter.end} onChange={(e) => setFilter({ ...filter, end: e.target.value })} />
            </label>
            <button type="button" className={`${BUTTON} border-slate-300 hover:bg-slate-50`} onClick={download}>Download CSV</button>
          </div>
        </div>

        {journal && (
          <div className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <span>Trades: {journal.summary.trades} ({journal.summary.open} open
              {journal.summary.skipped ? `, ${journal.summary.skipped} not traded` : ""}
              {journal.summary.unresolved ? `, ${journal.summary.unresolved} unresolved` : ""})</span>
            <span>Wins: {journal.summary.wins} · Losses: {journal.summary.losses}</span>
            <span>P&amp;L: <span className={pnlClass(journal.summary.gross)}>{money(journal.summary.gross)}</span></span>
            <span>Charges: {money(journal.summary.charges)}</span>
            <span><strong>Net P&amp;L: <span className={pnlClass(journal.summary.net)}>{money(journal.summary.net)}</span></strong></span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                {["Date", "Algo", "Option", "Qty", "Entry", "SL / Target", "Exit", "P&L", "P&L %", "Charges", "Net P&L", "Remarks"].map((h) => (
                  <th key={h} className="px-2 py-2 font-medium whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {journal?.trades.length === 0 && (
                <tr><td colSpan={12} className="px-2 py-4 text-slate-500">No live trades yet.</td></tr>
              )}
              {journal?.trades.map((t) => (
                <tr key={t.id} className="border-t border-slate-100 align-top">
                  <td className="px-2 py-2 whitespace-nowrap">{t.day}</td>
                  <td className="px-2 py-2">{t.algo_name}{split.has(`${t.algo_id}|${t.day}`) && <div className="text-slate-500">{t.label}</div>}</td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    <div className="font-medium">{t.strike} {t.option_type}</div>
                    <div className="text-slate-500">{t.tradingsymbol}</div>
                    <div className="text-slate-500">expiry {t.expiry}</div>
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap">{t.lots} × {t.lot_size} = {t.quantity}</td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    <div>{t.entry_price ?? "no price"} at {hhmm(t.entry_time)}</div>
                    <div className="text-slate-500">NIFTY {t.nifty_entry} ({t.side === "LONG" ? "up" : "down"}) at {hhmm(t.signal_time)}</div>
                    {t.entry_source && !t.entry_source.startsWith("live") && <div className="text-amber-700">{t.entry_source}</div>}
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    {t.premium_stop != null ? `₹${t.premium_stop} prem` : t.nifty_stop != null ? `${t.nifty_stop} NIFTY` : "none"}
                    {" / "}
                    {t.premium_target != null ? `₹${t.premium_target} prem` : t.nifty_target != null ? `${t.nifty_target} NIFTY` : "none"}
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    {t.status === "open" && t.exit_pending ? (
                      <span className="font-medium text-amber-700">Exiting ({t.exit_pending}), retrying</span>
                    ) : t.status === "open" ? (
                      <span className="font-medium text-cyan-700">Open</span>
                    ) : t.status === "placing" ? (
                      <span className="font-medium text-amber-700">Placing the buy order</span>
                    ) : t.status === "skipped" || t.status === "failed" ? (
                      <span className="font-medium text-slate-500">{t.status === "failed" ? "Buy failed" : "Not traded"} (see remarks)</span>
                    ) : t.status === "unresolved" ? (
                      <span className="font-medium text-red-700">Unresolved: check Kite</span>
                    ) : (
                      <>
                        <div>{t.exit_type}: {t.exit_price ?? "no price"} at {hhmm(t.exit_time)}</div>
                        {t.nifty_exit != null && <div className="text-slate-500">NIFTY {t.nifty_exit}</div>}
                        {t.exit_source && !t.exit_source.startsWith("live") && <div className="text-amber-700">{t.exit_source}</div>}
                      </>
                    )}
                  </td>
                  <td className={`px-2 py-2 whitespace-nowrap ${pnlClass(t.gross)}`}>{money(t.gross)}</td>
                  <td className={`px-2 py-2 whitespace-nowrap ${pnlClass(t.pnl_pct)}`}>{t.pnl_pct == null ? "" : `${t.pnl_pct}%`}</td>
                  <td className="px-2 py-2 whitespace-nowrap" title={chargesNote(t)}>
                    {t.charges != null ? money(t.charges) : t.charges_estimate != null ? `≈ ${money(t.charges_estimate)}` : ""}
                    {t.charges == null && t.charges_estimate != null && <div className="text-xs text-gray-500">estimate</div>}
                    {t.charges != null && t.exit_charges != null && (
                      <div className="text-xs text-gray-500">buy {money(t.entry_charges)} + sell {money(t.exit_charges)}</div>
                    )}
                  </td>
                  <td className={`px-2 py-2 whitespace-nowrap font-medium ${pnlClass(t.net)}`}>{money(t.net)}</td>
                  <td className="px-2 py-2 min-w-[12rem]">
                    <textarea rows={2} className="w-full px-2 py-1 border rounded border-slate-300"
                      value={remarks[t.id] ?? t.remarks}
                      onChange={(e) => setRemarks({ ...remarks, [t.id]: e.target.value })}
                      onBlur={() => saveRemarks(t)} placeholder="Notes (saved when you leave the box)" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Prices: an entry or exit seen within 90 seconds is priced at the option&apos;s live price. If it is seen later
          (for example after a late Kite login), it is priced from the option&apos;s 1-minute candle and marked in amber.
          P&amp;L % is on the premium paid. A breakout from before an algo was started is never traded.
        </p>
      </div>
    </div>
  );
}
