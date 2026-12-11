/**
 * Saved backtests ("drafts"): a backtest's settings and results kept on the API server under a name, so they
 * survive a reload or another browser and a new run never changes them (API: /backtest/saved).
 */

import { useCallback, useEffect, useState } from "react";

function apiBase(): string {
  return typeof window !== "undefined" && window.location.hostname === "localhost"
    ? "http://localhost:8000"
    : "https://algo-api.evoqins.dev";
}

export interface SavedListItem {
  id: number;
  name: string;
  page: string;
  created_at: string;
  start_date?: string | null;
  end_date?: string | null;
  trades?: number | null;
  net?: number | null;
  win_rate?: number | null;
}

export interface SavedBacktest<S, R> extends SavedListItem { settings: S; result: R }

export async function fetchSaved<S, R>(id: number): Promise<SavedBacktest<S, R>> {
  const r = await fetch(`${apiBase()}/backtest/saved/${id}`);
  if (!r.ok) throw new Error(r.status === 404 ? "That saved backtest no longer exists." : `Could not open it (${r.status}).`);
  return r.json();
}

const rupees = (n: number) =>
  `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

const shortDate = (d?: string | null) =>
  d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";

/**
 * The save box and the list. `current` = what is on screen (null before a run); `onOpen` loads a saved one.
 * `openId` = the saved backtest on screen, if any.
 */
export function SavedBacktests<S, R>({ page, current, openId, onOpen, onDeleted }: {
  page: string;
  current: { settings: S; result: R } | null; // null before a run, or while one is running
  openId: number | null;
  onOpen: (id: number) => void;
  onDeleted?: (id: number) => void;
}) {
  const [items, setItems] = useState<SavedListItem[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    fetch(`${apiBase()}/backtest/saved?page=${encodeURIComponent(page)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setItems)
      .catch(() => setMessage({ ok: false, text: "Could not load the saved backtests from the API." }));
  }, [page]);

  useEffect(load, [load]);

  const save = async () => {
    if (!current || !name.trim() || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await fetch(`${apiBase()}/backtest/saved`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, page, settings: current.settings, result: current.result }),
      });
      if (!r.ok) {
        const detail = await r.json().then((b) => b?.detail).catch(() => null);
        setMessage({ ok: false, text: `Not saved (${r.status}): ${detail ?? r.statusText}` });
        return;
      }
      setMessage({ ok: true, text: `Saved as “${name.trim()}”.` });
      setName("");
      load();
    } catch {
      setMessage({ ok: false, text: "Not saved: could not reach the API server." });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item: SavedListItem) => {
    if (!window.confirm(`Delete the saved backtest “${item.name}”? This can't be undone.`)) return;
    const r = await fetch(`${apiBase()}/backtest/saved/${item.id}`, { method: "DELETE" }).catch(() => null);
    if (!r || !r.ok) setMessage({ ok: false, text: "Could not delete it." });
    else onDeleted?.(item.id);
    load();
  };

  return (
    <div className="p-6 bg-white rounded-xl shadow-md mt-4">
      <h2 className="mb-1 text-lg font-medium text-slate-900">Saved backtests</h2>
      <p className="mb-3 text-xs text-slate-500">
        Save the backtest on screen, settings and results, under a name. A saved backtest never changes: new runs
        don&apos;t touch it. Open one to see its results exactly as saved and load its settings into the form; open it
        in a new tab to compare it side by side with a new run. Saved on the server, so they are there in any browser.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={120}
          placeholder={current ? "Name, e.g. ORB 10:00 SL 30 Aug–Nov" : "Run a backtest first, then save it here"}
          disabled={!current} aria-label="Name for the saved backtest"
          onKeyDown={(e) => { if (e.key === "Enter") save(); }}
          className="flex-1 px-3 py-2 text-sm border rounded-md border-slate-300 disabled:bg-slate-50" />
        <button type="button" onClick={save} disabled={!current || !name.trim() || busy}
          className="px-4 py-2 text-sm font-medium text-white rounded-md bg-slate-900 disabled:opacity-40">
          {busy ? "Saving..." : "Save as draft"}
        </button>
      </div>
      {message && <p className={`mt-2 text-xs ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.text}</p>}
      {items && items.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
              <tr>
                {["Name", "Dates", "Trades", "Win rate", "Net P&L", "Saved", ""].map((h) => (
                  <th key={h} className="px-2 py-2 text-left font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((s) => (
                <tr key={s.id} className={s.id === openId ? "bg-cyan-50" : ""}>
                  <td className="px-2 py-1.5 font-medium text-slate-900">{s.name}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap text-slate-700">
                    {shortDate(s.start_date)}{s.end_date && s.end_date !== s.start_date ? ` – ${shortDate(s.end_date)}` : ""}
                  </td>
                  <td className="px-2 py-1.5">{s.trades ?? "—"}</td>
                  <td className="px-2 py-1.5">{s.win_rate == null ? "—" : `${s.win_rate.toFixed(1)}%`}</td>
                  <td className={`px-2 py-1.5 whitespace-nowrap ${(s.net ?? 0) >= 0 ? "text-green-700" : "text-red-700"}`}>
                    {s.net == null ? "—" : rupees(s.net)}
                  </td>
                  <td className="px-2 py-1.5 whitespace-nowrap text-xs text-slate-500">
                    {new Date(s.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                  </td>
                  <td className="px-2 py-1.5 whitespace-nowrap text-xs">
                    <button type="button" className="text-cyan-700 underline" onClick={() => onOpen(s.id)}>Open</button>
                    <a className="ml-3 text-cyan-700 underline" href={`?saved=${s.id}`} target="_blank" rel="noreferrer">
                      New tab
                    </a>
                    <button type="button" className="ml-3 text-red-700 underline" onClick={() => remove(s)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {items && items.length === 0 && <p className="mt-3 text-xs text-slate-500">Nothing saved yet.</p>}
    </div>
  );
}
