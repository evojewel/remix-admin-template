import React, { useState, useEffect } from "react";
import type { MetaFunction } from "@remix-run/node";
import { useNavigation } from "@remix-run/react";
import { Button } from "~/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";
import { Label } from "~/components/ui/label";
import {
  Analytics, CapitalField, capitalRequest, PerformancePanel, type Performance, ChargesFields, chargesLabel, chargesRequest, CostSummary, EntryLimitsFields, entryLimitsLabel,
  entryLimitsRequest, FilteredDays, IndicatorFields, indicatorsLabel, indicatorsRequest, NO_INDICATORS, NO_TRAILING, Tabs, TargetsFields, targetsLabel, TRADE_DAYS, targetsRequest, TrailingFields,
  trailingLabel, trailingRequest, useCharges, type ChargesParams, type EntryLimits, type EntryLimitsParams,
  type PartialTargetParam, type TargetRow, type TrailingParams, type TrailingValues,
  type FilteredDay, type IndicatorParams, type IndicatorValues,
  ComparePanel, NO_TEST_PERIOD, TestPeriodFields, type TestPeriod, type ChargesValues,
} from "~/app/components/backtest/insights";
import {
  DEFAULT_PATTERNS, DEFAULT_STRATEGY, PatternFields, patternsRequest, PatternTable, StrategyFields, strategyLabel,
  strategyRequest, useCatalogue, type PatternAnalysis, type PatternValues, type StrategyParams, type StrategyValues,
} from "~/app/components/backtest/patterns";
import { fetchSaved, SavedBacktests } from "~/app/components/backtest/saved";

export const meta: MetaFunction = () => {
  return [{ title: "ORB Backtest (opening-range breakout) | Admin Dashboard" }];
};

/** The form as last used in this browser (localStorage), restored when the page loads. */
const SETTINGS_KEY = "algo.orb-settings.v1";
interface SavedSettings {
  startDate: string; endDate: string; xTime: string; yTime: string; entryTime: string;
  stopLoss: number; target: number; lotSize: number; capital: string;
  trailing: TrailingValues; targets: TargetRow[]; entryLimits: EntryLimits; indicators: IndicatorValues;
  patterns: PatternValues; testPeriod: TestPeriod;
  strategy: StrategyValues; charges: ChargesValues; // charges: in saved backtests only (kept apart in the browser)
  instrument: number; symbol: Symbol | null; exchange: string;
}

/** A saved backtest's result: the API response plus the test-period figures shown with it. */
type SavedResult = BacktestResponse & { test?: TestResults | null };
type TestResults = { from: string; to: string; performance: Performance };

// Define API URL based on environment - but use useEffect for window access
let API_URL = "https://algo-api.evoqins.dev"; // Default value during server-side rendering

API_URL = import.meta.env.VITE_API_BASE_URL
  ? import.meta.env.VITE_API_BASE_URL
  : "https://algo-api.evoqins.dev";

interface Symbol {
  instrument_token: number;
  tradingsymbol: string;
  name: string;
  exchange: string;
  expiry?: string;
  strike?: number;
  lot_size?: number;
  instrument_type?: string;
  segment?: string;
}

interface BacktestSummary {
  total_trades: number;
  winning_trades: number;
  losing_trades: number;
  break_even_trades: number;
  win_rate: number;
  total_profit_loss: number;
  avg_profit_loss: number;
  max_profit: number;
  max_loss: number;
  gross_profit_loss?: number;
  total_costs?: number;
}

interface BacktestParameters extends TrailingParams, ChargesParams, EntryLimitsParams {
  indicators?: IndicatorParams | null;
  targets?: PartialTargetParam[] | null;
  strategy?: StrategyParams | null;
  x_time: string;
  y_time: string;
  entry_time: string;
  stop_loss: number | null;
  target: number | null;
  lot_size: number; // number of lots
  contract_lot_size?: number; // units per lot
  units?: number;
  instrument: number;
  start_date: string;
  end_date: string;
}

interface BacktestResult {
  date: string;
  open?: number;
  high: number;
  low: number;
  close?: number;
  volume?: number;
  day_change?: number;
  day_change_percent?: number;
  entry_price: number;
  exit_price: number;
  position: string;
  entry_time: string;
  exit_time: string;
  profit_loss: number; // net of charges
  gross_profit_loss?: number;
  costs?: number;
  stop_loss_hit: boolean;
  target_hit: boolean;
  trailing_stop_hit?: boolean;
  signal?: string;      // with ticked patterns: the signal that opened the trade
  signal_name?: string;
  // One entry per tranche when the position was booked at several targets
  exits?: { label: string; lots: number; exit_price: number; exit_time: string; exit_reason: string }[];
}

const EXIT_REASON: Record<string, string> = {
  target: "target", stop: "SL", trailing_stop: "trailed SL", time: "square-off", data_end: "data end",
};

interface BacktestResponse {
  summary: BacktestSummary;
  parameters: BacktestParameters;
  results: BacktestResult[];
  filtered?: FilteredDay[];
  performance?: Performance;
  patterns?: PatternAnalysis;
}

export default function BacktestStrategy() {
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  // Form state
  const [instrument, setInstrument] = useState(256265);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [xTime, setXTime] = useState("11:00");
  const [yTime, setYTime] = useState("14:30");
  const [entryTime, setEntryTime] = useState("09:15");
  const [stopLoss, setStopLoss] = useState(50);
  const [target, setTarget] = useState(100);
  const [lotSize, setLotSize] = useState(1);
  const [capital, setCapital] = useState("");
  const [trailing, setTrailing] = useState<TrailingValues>(NO_TRAILING);
  const [charges, setCharges] = useCharges();
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const [entryLimits, setEntryLimits] = useState<EntryLimits>({ noTradesFrom: "", days: [...TRADE_DAYS] });
  const [indicators, setIndicators] = useState<IndicatorValues>(NO_INDICATORS);
  const [patterns, setPatterns] = useState<PatternValues>(DEFAULT_PATTERNS);
  const [testPeriod, setTestPeriod] = useState<TestPeriod>(NO_TEST_PERIOD);
  const [strategy, setStrategy] = useState<StrategyValues>(DEFAULT_STRATEGY);
  const [specs, specsError] = useCatalogue();
  const [endDateBad, setEndDateBad] = useState(false); // the browser holds a date that doesn't exist, e.g. 31/11
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [tab, setTab] = useState<"Trades" | "Analytics">("Trades");

  // Results state
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backtestResults, setBacktestResults] = useState<BacktestResponse | null>(null);
  const [testResults, setTestResults] = useState<TestResults | null>(null);
  // The settings the results on screen came from (the form may have changed since), for "Save as draft".
  const [ranSettings, setRanSettings] = useState<SavedSettings | null>(null);
  // The saved backtest on screen, if one was opened.
  const [openSaved, setOpenSaved] = useState<{ id: number; name: string; created_at: string } | null>(null);

  // API status
  const [apiStatus, setApiStatus] = useState("checking");

  // Symbol search state
  const [searchTerm, setSearchTerm] = useState('');
  const [symbols, setSymbols] = useState<Symbol[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState<Symbol | null>(null);

  // Add exchange state
  const [selectedExchange, setSelectedExchange] = useState("NFO");
  const [exchanges, setExchanges] = useState<Array<{ code: string, name: string }>>([
    { code: "NFO", name: "NSE Futures & Options" },
    { code: "NSE", name: "NSE Cash" },
    { code: "BFO", name: "BSE Futures & Options" },
    { code: "BSE", name: "BSE Cash" },
  ]);

  // Set API URL based on environment but only in the browser
  useEffect(() => {
    // Set API URL based on window.location (client-side only)
    API_URL = window.location.hostname === "localhost"
      ? "http://localhost:8000"
      : "https://algo-api.evoqins.dev";

    // Check API status on mount
    checkApiStatus();
  }, []);

  // The last settings used in this browser, so a reload doesn't mean typing them all again.
  // Charges are kept separately (useCharges). Nothing saved yet: start date = today.
  const applySettings = (saved: Partial<SavedSettings>) => {
      if (saved.startDate) setStartDate(saved.startDate);
      if (saved.endDate !== undefined) setEndDate(saved.endDate);
      if (saved.xTime) setXTime(saved.xTime);
      if (saved.yTime) setYTime(saved.yTime);
      if (saved.entryTime) setEntryTime(saved.entryTime);
      if (saved.stopLoss !== undefined) setStopLoss(saved.stopLoss);
      if (saved.target !== undefined) setTarget(saved.target);
      if (saved.lotSize !== undefined) setLotSize(saved.lotSize);
      if (saved.capital !== undefined) setCapital(saved.capital);
      if (saved.trailing) setTrailing(saved.trailing);
      if (saved.targets) setTargets(saved.targets);
      if (saved.entryLimits) setEntryLimits(saved.entryLimits);
      if (saved.indicators) setIndicators(saved.indicators);
      if (saved.patterns) setPatterns({ ...DEFAULT_PATTERNS, ...saved.patterns });
      if (saved.testPeriod) setTestPeriod(saved.testPeriod);
      setStrategy(saved.strategy ? { ...DEFAULT_STRATEGY, ...saved.strategy } : DEFAULT_STRATEGY);
      if (saved.charges) setCharges(saved.charges);
      if (saved.instrument) {
        setInstrument(saved.instrument);
        setSelectedSymbol(saved.symbol ?? null);
      }
      if (saved.exchange) setSelectedExchange(saved.exchange);
  };

  const currentSettings = (): SavedSettings => ({ startDate, endDate, xTime, yTime, entryTime, stopLoss, target,
    lotSize, capital, trailing, targets, entryLimits, indicators, patterns, testPeriod, strategy, charges, instrument,
    symbol: selectedSymbol, exchange: selectedExchange });

  // Open a saved backtest: its results exactly as saved, and its settings in the form.
  const openSavedBacktest = async (id: number) => {
    if (isLoading) {
      setError("Wait for the running backtest to finish before opening a saved one.");
      return;
    }
    try {
      const saved = await fetchSaved<Partial<SavedSettings>, SavedResult>(id);
      applySettings(saved.settings);
      const { test, ...result } = saved.result;
      setBacktestResults(result);
      setTestResults(test ?? null);
      setRanSettings({ ...currentSettings(), ...saved.settings } as SavedSettings);
      setOpenSaved({ id: saved.id, name: saved.name, created_at: saved.created_at });
      setError(null);
      setTab("Trades");
      // Opened from "New tab": drop ?saved= so a reload keeps later edits instead of reopening it.
      if (window.location.search.includes("saved=")) window.history.replaceState(null, "", window.location.pathname);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the saved backtest.");
    }
  };

  useEffect(() => {
    let saved: Partial<SavedSettings> | null = null;
    try {
      saved = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "null");
    } catch {
      saved = null;
    }
    if (saved) {
      const { charges: _ignored, ...rest } = saved; // charges come from their own browser setting
      applySettings(rest);
    }
    if (!saved?.startDate) {
      const today = new Date();
      const year = today.getFullYear();
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const day = String(today.getDate()).padStart(2, '0');
      setStartDate(`${year}-${month}-${day}`);
    }
    setSettingsLoaded(true);
    // "New tab" from the saved list: ?saved=<id>
    const savedId = Number(new URLSearchParams(window.location.search).get("saved"));
    if (savedId > 0) openSavedBacktest(savedId);
  }, []);

  useEffect(() => {
    if (!settingsLoaded) return; // don't overwrite the saved settings with the defaults before they load
    const { charges: _kept, ...s } = currentSettings(); // charges are kept by useCharges
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    } catch {
      // storage full or blocked: the page still works, it just won't remember
    }
  }, [settingsLoaded, startDate, endDate, xTime, yTime, entryTime, stopLoss, target, lotSize, capital, trailing,
    targets, entryLimits, indicators, patterns, testPeriod, strategy, instrument, selectedSymbol, selectedExchange]);

  // Update symbol search to include exchange
  const searchSymbols = async (query: string) => {
    if (!query.trim()) {
      setSymbols([]);
      return;
    }

    setIsSearching(true);
    try {
      const response = await fetch(`${API_URL}/symbols?search=${encodeURIComponent(query)}&exchange=${selectedExchange}`);
      if (!response.ok) {
        throw new Error(`Failed to fetch symbols: ${response.status} ${response.statusText}`);
      }
      const data = await response.json();
      setSymbols(data);
    } catch (error) {
      console.error('Error searching symbols:', error);
      setError('Failed to search symbols. Please try again.');
    } finally {
      setIsSearching(false);
    }
  };

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchTerm) {
        searchSymbols(searchTerm);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Select symbol and update instrument token
  const handleSelectSymbol = (symbol: Symbol) => {
    setSelectedSymbol(symbol);
    setInstrument(symbol.instrument_token);
    setSearchTerm('');
    setSymbols([]);
  };

  // Add exchange selection handler
  const handleExchangeChange = (value: string) => {
    setSelectedExchange(value);
    setSymbols([]); // Clear symbols when exchange changes
    setSelectedSymbol(null); // Clear selected symbol
  };

  // Run backtest with API call
  const runBacktest = async () => {
    // An impossible date (31/11) reaches us as an empty value, which used to run the start date alone.
    if (endDateBad) {
      setError("The end date is not a real date (for example 31 November). Fix it, or clear it to test only the start date.");
      return;
    }
    if (endDate && endDate < startDate) {
      setError("The end date is before the start date.");
      return;
    }
    if (!strategy.orb && strategy.patterns.length === 0) {
      setError("Tick ORB or at least one candlestick pattern to trade.");
      return;
    }
    const testOn = Boolean(testPeriod.start);
    if (testOn && testPeriod.end && testPeriod.end < testPeriod.start) {
      setError("The test period ends before it starts.");
      return;
    }
    setIsLoading(true);
    setError(null);
    setTestResults(null);
    const settingsUsed = currentSettings();

    const body = {
      start_date: startDate,
      end_date: endDate || startDate,
      instrument,
      x_time: xTime,
      y_time: yTime,
      entry_time: entryTime,
      stop_loss: stopLoss,
      target,
      lot_size: lotSize,
      ...trailingRequest(trailing),
      ...chargesRequest(charges),
      ...targetsRequest(targets),
      ...entryLimitsRequest(entryLimits),
      ...indicatorsRequest(indicators),
      ...capitalRequest(capital),
      ...patternsRequest(patterns),
      ...strategyRequest(strategy),
    };

    try {
      const response = await fetch(`${API_URL}/backtest`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        // Never substitute generated data for a failed backtest: show the server's reason.
        const detail = await response.json().then((b) => b?.detail).catch(() => null);
        setBacktestResults(null);
        setError(`Backtest failed (${response.status}): ${detail ?? response.statusText}`);
        return;
      }

      const data = await response.json();
      setBacktestResults(data);
      setRanSettings(settingsUsed);
      setOpenSaved(null);
      const notes: string[] = Array.isArray(data.warnings) ? [...data.warnings] : [];

      if (testOn) {
        // The same settings and strategy on the test dates, without the all-pattern analysis (that is what makes
        // runs long). The ticked patterns keep their optional switches.
        const from = testPeriod.start, to = testPeriod.end || testPeriod.start;
        try {
          const r = await fetch(`${API_URL}/backtest`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...body, start_date: from, end_date: to,
              patterns: { ...body.patterns, enabled: false } }),
          });
          if (r.ok) {
            const t = await r.json();
            setTestResults({ from, to, performance: t.performance });
          } else {
            const detail = await r.json().then((b) => b?.detail).catch(() => null);
            notes.push(`Test period failed (${r.status}): ${detail ?? r.statusText}.`);
          }
        } catch {
          notes.push("Test period failed: could not reach the API server.");
        }
      }
      if (notes.length > 0) {
        setError(`Warning: ${notes.join(" ")}`);
      }
    } catch (err) {
      console.error("Error running backtest:", err);
      setBacktestResults(null);
      setError("Backtest failed: could not reach the API server.");
    } finally {
      setIsLoading(false);
    }
  };


  const hasSignals = Boolean(backtestResults?.results.some((r) => r.signal));

  // Format date for display
  const formatDate = (dateString: string) => {
    if (!dateString) return '';
    return new Date(dateString).toLocaleDateString();
  };

  // Check API status on mount
  const checkApiStatus = async () => {
    try {
      const response = await fetch(`${API_URL}/`);
      if (response.ok) {
        setApiStatus("online");
        // Load Nifty 50 by default
        try {
          const symbolResponse = await fetch(`${API_URL}/symbols/256265`);
          if (symbolResponse.ok) {
            const symbol = await symbolResponse.json();
            setSelectedSymbol((prev) => prev ?? symbol); // keep an instrument restored from saved settings
          }
        } catch (e) {
          console.error("Error fetching default symbol:", e);
        }
      } else {
        setApiStatus("offline");
      }
    } catch (error) {
      setApiStatus("offline");
    }
  };

  return (
    <div className="container mx-auto p-4">
      <h1 className="text-2xl font-bold mb-4">ORB Backtest (opening-range breakout)</h1>

      <div className="grid lg:grid-cols-2 md:grid-cols-2 sm:grid-cols-1 gap-4 mb-4">
        {/* Add exchange selection */}
        <div className="space-y-2">
          <Label htmlFor="exchange">Exchange</Label>
          <Select value={selectedExchange} onValueChange={handleExchangeChange}>
            <SelectTrigger>
              <SelectValue placeholder="Select exchange" />
            </SelectTrigger>
            <SelectContent>
              {exchanges.map((exchange) => (
                <SelectItem key={exchange.code} value={exchange.code}>
                  {exchange.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Backtest Parameters Form */}
      <div className="p-6 bg-white rounded-xl shadow-md mt-4">
        <h2 className="mb-4 text-lg font-medium text-slate-900">Backtest Parameters</h2>

        {/* Symbol Search */}
        <div className="mb-4">
          <label htmlFor="symbol" className="block mb-1 text-sm font-medium text-slate-700">
            Instrument / Symbol
          </label>
          <div className="relative">
            <input
              type="text"
              id="symbol"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by symbol or name"
              className="block w-full px-3 py-2 border rounded-md border-slate-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
            />
            {isSearching && (
              <div className="absolute right-2 top-2">
                <svg className="w-5 h-5 text-slate-400 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
              </div>
            )}
            {symbols.length > 0 && (
              <div className="absolute z-10 w-full mt-1 bg-white rounded-md shadow-lg border border-slate-300 max-h-60 overflow-y-auto">
                {symbols.map((symbol) => (
                  <div
                    key={symbol.instrument_token}
                    className="px-4 py-2 cursor-pointer hover:bg-slate-100"
                    onClick={() => handleSelectSymbol(symbol)}
                  >
                    <div className="font-medium">{symbol.tradingsymbol}</div>
                    <div className="text-xs text-slate-500">
                      {symbol.exchange} • {symbol.instrument_type || "Index"} • Token: {symbol.instrument_token}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {selectedSymbol && (
            <div className="mt-2 p-2 bg-slate-50 rounded text-sm">
              <div className="font-medium">{selectedSymbol.tradingsymbol}</div>
              <div className="text-xs text-slate-500">
                Token: {selectedSymbol.instrument_token} • {selectedSymbol.exchange}
                {selectedSymbol.lot_size && ` • Lot Size: ${selectedSymbol.lot_size}`}
              </div>
            </div>
          )}
        </div>

        <div className="mb-4 flex flex-col md:flex-row md:items-baseline md:gap-4">
          {/* Start Date */}
          <div className="flex-1">
            <label htmlFor="startDate" className="block mb-1 text-sm font-medium text-slate-700">
              Start Date
            </label>
            <input
              type="date"
              id="startDate"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="block w-full px-3 py-2 border rounded-md border-slate-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
              required
            />
          </div>

          {/* End Date */}
          <div className="flex-1 mt-4 md:mt-0">
            <label htmlFor="endDate" className="block mb-1 text-sm font-medium text-slate-700">
              End Date (Optional)
            </label>
            <input
              type="date"
              id="endDate"
              value={endDate}
              onChange={(e) => { setEndDate(e.target.value); setEndDateBad(e.target.validity.badInput); }}
              onBlur={(e) => setEndDateBad(e.target.validity.badInput)}
              className={`block w-full px-3 py-2 border rounded-md focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 ${endDateBad ? "border-red-500" : "border-slate-300"}`}
            />
            {endDateBad ? (
              <p className="mt-1 text-xs text-red-700">Not a real date (for example 31 November). Fix it or clear it.</p>
            ) : (
              <p className="mt-1 text-xs text-slate-500">
                {endDate ? "Leave empty to backtest only the start date" : "Empty: only the start date is tested"}
              </p>
            )}
          </div>
        </div>

        <div className="mb-4 flex flex-col md:flex-row md:items-baseline md:gap-4">
          {/* X Time */}
          <div className="flex-1">
            <label htmlFor="xTime" className="block mb-1 text-sm font-medium text-slate-700">
              X Time (Observation End)
            </label>
            <input
              type="time"
              id="xTime"
              value={xTime}
              onChange={(e) => setXTime(e.target.value)}
              className="block w-full px-3 py-2 border rounded-md border-slate-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
            />
          </div>

          {/* Y Time */}
          <div className="flex-1 mt-4 md:mt-0">
            <label htmlFor="yTime" className="block mb-1 text-sm font-medium text-slate-700">
              Y Time (Square-off)
            </label>
            <input
              type="time"
              id="yTime"
              value={yTime}
              onChange={(e) => setYTime(e.target.value)}
              className="block w-full px-3 py-2 border rounded-md border-slate-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
            />
          </div>
        </div>


        <div className="mb-4 flex flex-col md:flex-row md:items-baseline md:gap-4">
          {/* Entry Time */}
          <div className="flex-1">
            <label htmlFor="entryTime" className="block mb-1 text-sm font-medium text-slate-700">
              Entry Time (no trades before)
            </label>
            <input
              type="time"
              id="entryTime"
              value={entryTime}
              onChange={(e) => setEntryTime(e.target.value)}
              className="block w-full px-3 py-2 border rounded-md border-slate-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
            />
          </div>

          {/* Stop Loss */}
          <div className="flex-1 mt-4 md:mt-0">
            <label htmlFor="stopLoss" className="block mb-1 text-sm font-medium text-slate-700">
              Stop Loss (points, 0 = off)
            </label>
            <input
              type="number"
              id="stopLoss"
              value={stopLoss}
              onChange={(e) => setStopLoss(Number(e.target.value))}
              className="block w-full px-3 py-2 border rounded-md border-slate-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
            />
          </div>
        </div>

        <div className="mb-4 flex flex-col md:flex-row md:items-baseline md:gap-4">
          {/* Target */}
          <div className="flex-1">
            <label htmlFor="target" className="block mb-1 text-sm font-medium text-slate-700">
              Target (points, 0 = off)
            </label>
            <input
              type="number"
              id="target"
              value={target}
              onChange={(e) => setTarget(Number(e.target.value))}
              className="block w-full px-3 py-2 border rounded-md border-slate-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
            />
          </div>

          {/* Lot Size */}
          <div className="flex-1 mt-4 md:mt-0">
            <label htmlFor="lotSize" className="block mb-1 text-sm font-medium text-slate-700">
              Lots
            </label>
            <input
              type="number"
              id="lotSize"
              min={1}
              value={lotSize}
              onChange={(e) => setLotSize(Number(e.target.value))}
              className="block w-full px-3 py-2 border rounded-md border-slate-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
            />
            <p className="mt-1 text-xs text-slate-500">
              {selectedSymbol?.lot_size
                ? `1 lot = ${selectedSymbol.lot_size} units`
                : "Units per lot come from the contract (NIFTY 50 index: the current NIFTY future's lot size)"}
            </p>
          </div>

          <CapitalField value={capital} onChange={setCapital} />
        </div>

        <IndicatorFields value={indicators} onChange={setIndicators} />
        <StrategyFields value={strategy} onChange={setStrategy} specs={specs} error={specsError} />
        <PatternFields value={patterns} onChange={setPatterns} chosen={strategy.patterns} specs={specs}
          error={specsError} />
        <EntryLimitsFields value={entryLimits} onChange={setEntryLimits}
          note="Empty = until Y time. A trade already open still runs to its SL, target or Y time." />
        <TargetsFields rows={targets} onChange={setTargets} />
        <TrailingFields value={trailing} onChange={setTrailing} />
        <ChargesFields value={charges} onChange={setCharges} />
        <TestPeriodFields value={testPeriod} onChange={setTestPeriod} />

        <div className="flex mt-6">
          <Button
            type="button"
            onClick={runBacktest}
            disabled={isLoading || !startDate}
            className="w-full"
          >
            {isLoading ? "Running..." : "Run Backtest"}
          </Button>
        </div>

        {error && (
          <div className="p-3 mt-4 text-sm text-red-800 bg-red-100 rounded">
            {error}
          </div>
        )}
      </div>

      <SavedBacktests<SavedSettings, SavedResult> page="orb" openId={openSaved?.id ?? null}
        onOpen={openSavedBacktest}
        onDeleted={(id) => { if (openSaved?.id === id) setOpenSaved(null); }}
        current={!isLoading && backtestResults && ranSettings
          ? { settings: ranSettings, result: { ...backtestResults, test: testResults } } : null} />

      {/* Backtest Results Summary */}
      <div className="p-6 bg-white rounded-xl shadow-md lg:col-span-2 mt-4">
        <h2 className="mb-4 text-lg font-medium text-slate-900">Backtest Results</h2>

        {!backtestResults ? (
          <div className="flex items-center justify-center h-40 bg-slate-50 rounded-lg">
            <p className="text-slate-400">
              Run a backtest to see results
            </p>
          </div>
        ) : (
          <div>
            {openSaved && (
              <div className="mb-4 p-3 text-sm rounded-lg bg-cyan-50 text-cyan-900">
                Showing the saved backtest <b>{openSaved.name}</b> (saved{" "}
                {new Date(openSaved.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}),
                as it was saved. Its settings are in the form; running a backtest shows a new result and leaves this one
                unchanged.
              </div>
            )}
            <div className="mb-6">
              <h3 className="mb-2 text-md font-medium text-slate-800">Parameters</h3>
              <div className="p-4 bg-slate-50 rounded-lg">
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  <div>
                    <span className="text-sm text-slate-500">Date Range:</span>
                    <span className="ml-2 font-medium text-slate-900">
                      {formatDate(backtestResults.parameters.start_date)}
                      {backtestResults.parameters.end_date !== backtestResults.parameters.start_date &&
                        ` - ${formatDate(backtestResults.parameters.end_date)}`
                      }
                    </span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-sm text-slate-500">Strategy:</span>
                    <span className="ml-2 font-medium text-slate-900">
                      {strategyLabel(backtestResults.parameters.strategy, specs)}
                    </span>
                  </div>
                  <div>
                    <span className="text-sm text-slate-500">Observation End:</span>
                    <span className="ml-2 font-medium text-slate-900">{backtestResults.parameters.x_time}</span>
                  </div>
                  <div>
                    <span className="text-sm text-slate-500">Square-off Time:</span>
                    <span className="ml-2 font-medium text-slate-900">{backtestResults.parameters.y_time}</span>
                  </div>
                  <div>
                    <span className="text-sm text-slate-500">Entry Time:</span>
                    <span className="ml-2 font-medium text-slate-900">{backtestResults.parameters.entry_time}</span>
                  </div>
                  <div>
                    <span className="text-sm text-slate-500">When:</span>
                    <span className="ml-2 font-medium text-slate-900">
                      {entryLimitsLabel(backtestResults.parameters, backtestResults.parameters.y_time)}
                    </span>
                  </div>
                  <div>
                    <span className="text-sm text-slate-500">Indicators:</span>
                    <span className="ml-2 font-medium text-slate-900">{indicatorsLabel(backtestResults.parameters.indicators)}</span>
                  </div>
                  <div>
                    <span className="text-sm text-slate-500">Stop Loss:</span>
                    <span className="ml-2 font-medium text-slate-900">
                      {backtestResults.parameters.stop_loss ? `${backtestResults.parameters.stop_loss} points` : "Off"}
                    </span>
                  </div>
                  <div>
                    <span className="text-sm text-slate-500">Target:</span>
                    <span className="ml-2 font-medium text-slate-900">
                      {targetsLabel(backtestResults.parameters.targets) ??
                        (backtestResults.parameters.target ? `${backtestResults.parameters.target} points` : "Off")}
                    </span>
                  </div>
                  <div>
                    <span className="text-sm text-slate-500">Lots:</span>
                    <span className="ml-2 font-medium text-slate-900">
                      {backtestResults.parameters.lot_size}
                      {backtestResults.parameters.units != null &&
                        ` (${backtestResults.parameters.units} units, ${backtestResults.parameters.contract_lot_size} per lot)`}
                    </span>
                  </div>
                  <div>
                    <span className="text-sm text-slate-500">Trailing:</span>
                    <span className="ml-2 font-medium text-slate-900">
                      {trailingLabel(backtestResults.parameters)}
                    </span>
                  </div>
                  <div>
                    <span className="text-sm text-slate-500">Charges:</span>
                    <span className="ml-2 font-medium text-slate-900">{chargesLabel(backtestResults.parameters)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mb-6">
              <h3 className="mb-2 text-md font-medium text-slate-800">Summary</h3>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <div className="p-4 bg-slate-50 rounded-lg">
                  <div className="text-xs text-slate-500">Total Trades</div>
                  <div className="text-xl font-medium text-slate-900">{backtestResults.summary.total_trades}</div>
                </div>
                <div className="p-4 bg-slate-50 rounded-lg">
                  <div className="text-xs text-slate-500">Win Rate</div>
                  <div className="text-xl font-medium text-slate-900">{(backtestResults.summary.win_rate * 100).toFixed(1)}%</div>
                </div>
                <div className="p-4 bg-slate-50 rounded-lg">
                  <div className="text-xs text-slate-500">Net P&L</div>
                  <div className={`text-xl font-medium ${backtestResults.summary.total_profit_loss >= 0 ? 'text-green-600' : 'text-red-600'
                    }`}>
                    {backtestResults.summary.total_profit_loss.toFixed(2)}
                  </div>
                </div>
                <div className="p-4 bg-slate-50 rounded-lg">
                  <div className="text-xs text-slate-500">Avg P&L Per Trade</div>
                  <div className={`text-xl font-medium ${backtestResults.summary.avg_profit_loss >= 0 ? 'text-green-600' : 'text-red-600'
                    }`}>
                    {backtestResults.summary.avg_profit_loss.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>

            <CostSummary summary={backtestResults.summary} params={backtestResults.parameters} />
            <PerformancePanel p={backtestResults.performance} />
            {testResults && backtestResults.performance && (
              <ComparePanel
                main={{ label: "Main period", from: backtestResults.parameters.start_date,
                  to: backtestResults.parameters.end_date, p: backtestResults.performance }}
                test={{ label: "Test period", from: testResults.from, to: testResults.to, p: testResults.performance }} />
            )}
            <FilteredDays rows={backtestResults.filtered} />

            <Tabs tabs={["Trades", "Analytics"]} active={tab} onChange={setTab} />
            {tab === "Analytics" ? (
              <>
                <Analytics trades={backtestResults.results} performance={backtestResults.performance}
                  unitNote={backtestResults.parameters.strategy?.patterns?.length
                    ? "One trade per position; a day can have several." : "One trade per day."} />
                <PatternTable data={backtestResults.patterns} />
              </>
            ) : (
            <div className="mt-2">
              <h3 className="mb-2 text-md font-medium text-slate-800">Detailed Results</h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-full divide-y divide-slate-200">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Date</th>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Highest High (HH)</th>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Lowest Low (LL)</th>
                      {hasSignals && <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Signal</th>}
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Position</th>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Entry Price</th>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Exit Price</th>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Breakout Entry Time</th>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Exit Time</th>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Gross P/L</th>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Charges</th>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Net P/L</th>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">SL Hit</th>
                      <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Target Hit</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-slate-200">
                    {backtestResults.results.map((result, index) => (
                      <tr key={index} className="hover:bg-slate-50">
                        <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-900">{formatDate(result.date)}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-900">{result.high?.toFixed(2)}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-900">{result.low?.toFixed(2)}</td>
                        {hasSignals && <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-900">{result.signal_name || "—"}</td>}
                        <td className="px-3 py-2 whitespace-nowrap text-sm">
                          <span className={`inline-flex rounded-full px-2 text-xs font-semibold ${result.position === "LONG"
                            ? "bg-cyan-100 text-cyan-800"
                            : "bg-amber-100 text-amber-800"
                            }`}>
                            {result.position}
                          </span>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-900">{result.entry_price.toFixed(2)}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-900">
                          {result.exits && result.exits.length > 1
                            ? result.exits.map((e) => (
                                <div key={e.label}>
                                  {e.label}: {e.lots} lot{e.lots === 1 ? "" : "s"} @ {e.exit_price.toFixed(2)}{" "}
                                  <span className="text-xs text-slate-500">
                                    ({EXIT_REASON[e.exit_reason] ?? e.exit_reason}, {new Date(e.exit_time).toLocaleTimeString()})
                                  </span>
                                </div>
                              ))
                            : result.exit_price.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-900">{result.entry_time ? new Date(result.entry_time).toLocaleTimeString() : "—"}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-900">{result.exit_time ? new Date(result.exit_time).toLocaleTimeString() : "—"}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-900">{result.gross_profit_loss?.toFixed(2) ?? "—"}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-500">{result.costs?.toFixed(2) ?? "—"}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-sm font-medium">
                          <span className={`${result.profit_loss > 0
                            ? "text-green-600"
                            : result.profit_loss < 0
                              ? "text-red-600"
                              : "text-slate-600"
                            }`}>
                            {result.profit_loss.toFixed(2)}
                          </span>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-sm">
                          {result.stop_loss_hit ? (
                            <span className="inline-flex rounded-full bg-red-100 text-red-800 px-2 text-xs font-semibold">Yes</span>
                          ) : result.trailing_stop_hit ? (
                            <span className="inline-flex rounded-full bg-amber-100 text-amber-800 px-2 text-xs font-semibold">Trailed</span>
                          ) : (
                            <span className="inline-flex rounded-full bg-slate-100 text-slate-800 px-2 text-xs font-semibold">No</span>
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-sm">
                          {result.target_hit ? (
                            <span className="inline-flex rounded-full bg-green-100 text-green-800 px-2 text-xs font-semibold">Yes</span>
                          ) : (
                            <span className="inline-flex rounded-full bg-slate-100 text-slate-800 px-2 text-xs font-semibold">No</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
} 