/**
 * Shared pieces of the two backtest pages: trailing stop/target inputs, the
 * gross / charges / net summary, and the analytics tab (success rate by weekday and by
 * entry session).
 */

const INPUT =
  "block w-full px-3 py-2 border rounded-md border-slate-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500";

// ---------------------------------------------------------------- trailing inputs

export interface TrailingValues {
  slTrigger: string;
  slTo: string;
  targetTrigger: string;
  targetTo: string;
}

export const NO_TRAILING: TrailingValues = { slTrigger: "", slTo: "", targetTrigger: "", targetTo: "" };

/** Request fields for the API: an empty trigger turns its rule off. */
export function trailingRequest(v: TrailingValues) {
  const num = (s: string) => (s.trim() === "" ? null : Number(s));
  return {
    trail_sl_trigger: num(v.slTrigger),
    trail_sl_to: num(v.slTo),
    trail_target_trigger: num(v.targetTrigger),
    trail_target_to: num(v.targetTo),
  };
}

interface TrailingParams {
  trail_sl_trigger?: number | null;
  trail_sl_to?: number | null;
  trail_target_trigger?: number | null;
  trail_target_to?: number | null;
}

const signed = (n?: number | null) => (n == null ? "?" : n >= 0 ? `+${n}` : `${n}`);

/** "SL to +2 at +50; Target to +110 at +95", or "Off". */
export function trailingLabel(p: TrailingParams): string {
  const parts = [
    p.trail_sl_trigger ? `SL to ${signed(p.trail_sl_to)} at ${signed(p.trail_sl_trigger)}` : null,
    p.trail_target_trigger ? `Target to ${signed(p.trail_target_to)} at ${signed(p.trail_target_trigger)}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join("; ") : "Off";
}

export function TrailingFields({ value, onChange }: { value: TrailingValues; onChange: (v: TrailingValues) => void }) {
  const field = (key: keyof TrailingValues, label: string, placeholder: string) => (
    <div className="flex-1">
      <label htmlFor={`trail-${key}`} className="block mb-1 text-xs font-medium text-slate-600">{label}</label>
      <input
        id={`trail-${key}`}
        type="number"
        value={value[key]}
        placeholder={placeholder}
        onChange={(e) => onChange({ ...value, [key]: e.target.value })}
        className={INPUT}
      />
    </div>
  );
  return (
    <div className="mb-4 p-4 rounded-lg border border-slate-200">
      <div className="mb-2 text-sm font-medium text-slate-700">Trailing (optional, points from entry)</div>
      <div className="flex flex-col md:flex-row gap-4">
        {field("slTrigger", "When price is ahead by", "e.g. 50")}
        {field("slTo", "move Stop Loss to entry +", "e.g. 2")}
      </div>
      <div className="flex flex-col md:flex-row gap-4 mt-3">
        {field("targetTrigger", "When price is ahead by", "e.g. 95")}
        {field("targetTo", "move Target to entry +", "e.g. 110")}
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Leave a row empty to turn it off. Each rule moves its level once: the stop only ever tightens and the target only moves farther out. With Target off, the target rule sets one.
      </p>
    </div>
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

export function CostSummary({ summary }: { summary: CostFigures }) {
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
      <p className="mt-2 text-xs text-slate-500">
        Every P&L on this page is net: brokerage, STT, exchange, SEBI, stamp duty and GST are already deducted
        from each trade, at the rates in force on its date, plus 1 point of slippage per market fill.
      </p>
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

export function Analytics({ trades, unitNote }: { trades: AnalyticsTrade[]; unitNote?: string }) {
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
      <BucketTable title="By weekday" rows={byDay} />
      <BucketTable title="By entry session" rows={bySession} />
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
