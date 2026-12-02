import { useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, IPriceLine, UTCTimestamp } from "lightweight-charts";
import { getApiBaseUrl } from "~/lib/api-client";

/**
 * Candlestick chart drawn from our own Kite data (POST /historical-data), using
 * TradingView's open-source lightweight-charts library. Replaces the free TradingView
 * embed, which refuses NSE symbols ("This symbol is only available on TradingView").
 *
 * Times: Kite returns IST timestamps; the library shows UTC, so each candle is shifted
 * by +5:30 to display IST on the axis.
 */

const IST_OFFSET_SECONDS = 19800;

const INTERVALS = [
  { value: "minute", label: "1m", lookbackDays: 5 },
  { value: "5minute", label: "5m", lookbackDays: 15 },
  { value: "15minute", label: "15m", lookbackDays: 30 },
  { value: "60minute", label: "1h", lookbackDays: 90 },
  { value: "day", label: "1D", lookbackDays: 365 },
] as const;

type IntervalValue = (typeof INTERVALS)[number]["value"];

interface Instrument {
  token: number;
  label: string;
  /** The strategy's own instrument (current NIFTY future): only here do HH/LL apply. */
  isStrategyInstrument?: boolean;
}

interface SymbolResult {
  instrument_token: number;
  tradingsymbol: string;
  name: string;
  exchange: string;
  expiry?: string | null;
}

interface KiteCandle {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

interface KiteChartProps {
  height?: number;
  /** Strategy levels to draw as horizontal lines (e.g. opening-range high/low). */
  highestHigh?: number | null;
  lowestLow?: number | null;
  /** Chart this instrument and draw the levels on it, instead of the current NIFTY future. */
  strategyInstrument?: { token: number; label: string };
}

const FALLBACK: Instrument = { token: 256265, label: "NIFTY 50 (index)" };

function isoDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function toChartTime(kiteDate: string): UTCTimestamp {
  return (Math.floor(Date.parse(kiteDate) / 1000) + IST_OFFSET_SECONDS) as UTCTimestamp;
}

export function KiteChart({ height = 400, highestHigh, lowestLow, strategyInstrument }: KiteChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const levelLinesRef = useRef<IPriceLine[]>([]);

  const [chartReady, setChartReady] = useState(false);
  const [instrument, setInstrument] = useState<Instrument | null>(null);
  const [interval, setIntervalValue] = useState<IntervalValue>("minute");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [query, setQuery] = useState("");
  const [exchange, setExchange] = useState("NFO");
  const [results, setResults] = useState<SymbolResult[]>([]);

  // Create the chart once, client-side only (the library needs the DOM).
  useEffect(() => {
    let disposed = false;
    (async () => {
      const { createChart, CandlestickSeries, HistogramSeries } = await import("lightweight-charts");
      if (disposed || !containerRef.current) return;
      const chart = createChart(containerRef.current, {
        autoSize: true,
        layout: { background: { color: "#ffffff" }, textColor: "#334155" },
        grid: { vertLines: { color: "#f1f5f9" }, horzLines: { color: "#f1f5f9" } },
        timeScale: { timeVisible: true, secondsVisible: false },
        rightPriceScale: { scaleMargins: { top: 0.1, bottom: 0.25 } },
      });
      candleSeriesRef.current = chart.addSeries(CandlestickSeries, {
        upColor: "#16a34a",
        downColor: "#dc2626",
        borderVisible: false,
        wickUpColor: "#16a34a",
        wickDownColor: "#dc2626",
      });
      volumeSeriesRef.current = chart.addSeries(HistogramSeries, {
        priceScaleId: "volume",
        priceFormat: { type: "volume" },
      });
      chart.priceScale("volume").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
      chartRef.current = chart;
      setChartReady(true);
    })();
    return () => {
      disposed = true;
      chartRef.current?.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      levelLinesRef.current = [];
    };
  }, []);

  // Default instrument: the one the caller names, else the current NIFTY futures contract.
  useEffect(() => {
    if (strategyInstrument) {
      setInstrument({ ...strategyInstrument, isStrategyInstrument: true });
      return;
    }
    (async () => {
      try {
        const res = await fetch(`${getApiBaseUrl()}/nifty_futures`);
        if (!res.ok) throw new Error(`status ${res.status}`);
        const fut = await res.json();
        setInstrument({
          token: fut.instrument_token,
          label: `${fut.tradingsymbol} (${fut.exchange})`,
          isStrategyInstrument: true,
        });
      } catch (e) {
        setNotice("Could not look up the current NIFTY future; showing the NIFTY 50 index instead.");
        setInstrument(FALLBACK);
      }
    })();
  }, []);

  // Load candles for the instrument and interval; refresh every minute for intraday.
  useEffect(() => {
    if (!chartReady || !instrument) return;
    let cancelled = false;
    const spec = INTERVALS.find((i) => i.value === interval)!;

    const load = async (fit: boolean) => {
      setLoading(true);
      const to = new Date();
      const from = new Date(to.getTime() - spec.lookbackDays * 86400000);
      try {
        const res = await fetch(`${getApiBaseUrl()}/historical-data`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            instrument_token: instrument.token,
            from_date: isoDate(from),
            to_date: isoDate(to),
            interval,
          }),
        });
        if (cancelled) return;
        if (res.status === 404) {
          candleSeriesRef.current?.setData([]);
          volumeSeriesRef.current?.setData([]);
          setError(`No ${spec.label} data for ${instrument.label} in the last ${spec.lookbackDays} days.`);
          return;
        }
        if (!res.ok) {
          let detail = res.statusText;
          try {
            detail = (await res.json()).detail ?? detail;
          } catch {
            /* body was not JSON */
          }
          setError(`Chart data failed (${res.status}): ${detail}`);
          return;
        }
        const body = await res.json();
        const candles: KiteCandle[] = body?.data?.candles ?? [];
        candleSeriesRef.current?.setData(
          candles.map((c) => ({ time: toChartTime(c.date), open: c.open, high: c.high, low: c.low, close: c.close }))
        );
        volumeSeriesRef.current?.setData(
          candles.map((c) => ({
            time: toChartTime(c.date),
            value: c.volume ?? 0,
            color: c.close >= c.open ? "rgba(22,163,74,0.4)" : "rgba(220,38,38,0.4)",
          }))
        );
        if (fit) chartRef.current?.timeScale().fitContent();
        setError(null);
        setLastUpdated(new Date());
      } catch (e) {
        if (!cancelled) setError("Chart data failed: could not reach the API server.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load(true);
    const timer =
      interval === "day"
        ? undefined
        : window.setInterval(() => {
            if (document.visibilityState === "visible") load(false);
          }, 60000);
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
    };
  }, [chartReady, instrument, interval]);

  // Strategy levels as horizontal lines, only on the strategy's own instrument.
  const showLevels = !!instrument?.isStrategyInstrument;
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!chartReady || !series) return;
    levelLinesRef.current.forEach((line) => series.removePriceLine(line));
    levelLinesRef.current = [];
    if (!showLevels) return;
    const add = (price: number | null | undefined, title: string, color: string) => {
      if (price == null || !Number.isFinite(price)) return;
      levelLinesRef.current.push(series.createPriceLine({ price, color, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title }));
    };
    add(highestHigh, "HH", "#2563eb");
    add(lowestLow, "LL", "#9333ea");
  }, [chartReady, highestHigh, lowestLow, showLevels]);

  // Symbol search (debounced).
  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `${getApiBaseUrl()}/symbols?search=${encodeURIComponent(query.trim())}&exchange=${exchange}`
        );
        setResults(res.ok ? (await res.json()).slice(0, 10) : []);
      } catch {
        setResults([]);
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [query, exchange]);

  const pick = (s: SymbolResult) => {
    setInstrument({ token: s.instrument_token, label: `${s.tradingsymbol} (${s.exchange})` });
    setQuery("");
    setResults([]);
    setNotice(null);
  };

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <div className="relative">
          <div className="flex gap-1">
            <select
              value={exchange}
              onChange={(e) => setExchange(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1 text-sm"
              aria-label="Exchange"
            >
              {["NFO", "NSE", "BSE"].map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search symbol"
              className="border border-slate-300 rounded px-2 py-1 text-sm w-48"
            />
          </div>
          {results.length > 0 && (
            <ul className="absolute z-10 mt-1 w-72 max-h-64 overflow-auto bg-white border border-slate-200 rounded shadow">
              {results.map((s) => (
                <li key={s.instrument_token}>
                  <button
                    type="button"
                    onClick={() => pick(s)}
                    className="w-full text-left px-3 py-1.5 text-sm hover:bg-slate-100"
                  >
                    <span className="font-medium">{s.tradingsymbol}</span>
                    <span className="text-slate-500"> {s.exchange}{s.expiry ? ` · ${s.expiry}` : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex rounded border border-slate-300 overflow-hidden">
          {INTERVALS.map((i) => (
            <button
              key={i.value}
              type="button"
              onClick={() => setIntervalValue(i.value)}
              className={`px-2.5 py-1 text-sm ${
                interval === i.value ? "bg-slate-800 text-white" : "bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              {i.label}
            </button>
          ))}
        </div>

        <span className="text-sm font-medium text-slate-800">{instrument?.label ?? "Loading…"}</span>
        <span className="text-xs text-slate-500">
          {loading ? "Loading…" : lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : ""}
        </span>
      </div>

      {notice && <div className="mb-2 text-xs text-amber-700">{notice}</div>}
      {error && <div className="mb-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">{error}</div>}

      <div ref={containerRef} style={{ height }} className="w-full" />
    </div>
  );
}
