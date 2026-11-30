import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownUp,
  CircleDollarSign,
  Layers,
  Radio,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { api } from '@/lib/api';
import {
  formatDateTime,
  formatNprCompact,
  formatNumber,
  formatPercent,
  formatPrice,
  formatSignedNpr,
  pnlClass,
} from '@/lib/format';
import { useMarketStatusStream, usePriceStream } from '@/lib/streams';
import { PageHeader } from '@/components/ui/PageHeader';
import Card from '@/components/ui/Card';
import StatCard from '@/components/ui/StatCard';
import Badge from '@/components/ui/Badge';
import EmptyState from '@/components/ui/EmptyState';
import { CardsSkeleton, TableSkeleton } from '@/components/ui/Skeletons';
import type { MarketStatusInfo, Stock } from '@/types';

type Filter = 'all' | 'gainers' | 'losers' | 'active';
type SortKey = 'symbol' | 'ltp' | 'changePercent' | 'volume' | 'turnover' | 'lastUpdated';
type SortDir = 'asc' | 'desc';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'gainers', label: 'Gainers' },
  { key: 'losers', label: 'Losers' },
  { key: 'active', label: 'Most active' },
];

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'turnover', label: 'Turnover' },
  { key: 'changePercent', label: 'Change %' },
  { key: 'ltp', label: 'LTP' },
  { key: 'volume', label: 'Volume' },
  { key: 'lastUpdated', label: 'Last updated' },
  { key: 'symbol', label: 'Symbol' },
];

function mergeStocks(current: Stock[], incoming: Stock[]): Stock[] {
  const bySymbol = new Map(current.map((stock) => [stock.symbol, stock]));
  for (const stock of incoming) {
    const existing = bySymbol.get(stock.symbol);
    const incomingAt = new Date(stock.lastUpdated).getTime();
    const existingAt = existing ? new Date(existing.lastUpdated).getTime() : -Infinity;
    if (!existing || incomingAt >= existingAt) {
      bySymbol.set(stock.symbol, stock);
    }
  }
  return Array.from(bySymbol.values());
}

export default function LiveMarket() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('turnover');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [prices, setPrices] = useState<Stock[]>([]);

  useMarketStatusStream();

  const { data, isLoading } = useQuery<Stock[]>({
    queryKey: ['market-stocks'],
    queryFn: async () => (await api.get('/market/stocks')).data,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  const { data: status } = useQuery<MarketStatusInfo>({
    queryKey: ['market-status'],
    queryFn: async () => (await api.get('/market/status')).data,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (data?.length) {
      setPrices((current) => mergeStocks(current, data));
    }
  }, [data]);

  usePriceStream((updates) => {
    setPrices((current) => mergeStocks(current, updates));
  });

  const equities = useMemo(
    () => prices.filter((stock) => stock.active && stock.instrumentType === 'Equity' && stock.ltp > 0),
    [prices],
  );

  const filteredEquities = useMemo(() => {
    if (filter !== 'active') return equities;
    return [...equities]
      .sort((a, b) => Number(b.volume ?? 0) - Number(a.volume ?? 0))
      .slice(0, 25);
  }, [equities, filter]);

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    const filtered = filteredEquities.filter((stock) => {
      if (filter === 'gainers' && stock.changePercent <= 0) return false;
      if (filter === 'losers' && stock.changePercent >= 0) return false;
      if (!term) return true;
      return stock.symbol.toLowerCase().includes(term)
        || stock.companyName.toLowerCase().includes(term);
    });

    const direction = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortKey === 'symbol') {
        return a.symbol.localeCompare(b.symbol) * direction;
      }
      if (sortKey === 'lastUpdated') {
        const aTime = new Date(a.lastUpdated).getTime();
        const bTime = new Date(b.lastUpdated).getTime();
        return (aTime - bTime) * direction;
      }
      return (a[sortKey] - b[sortKey]) * direction;
    });
  }, [filteredEquities, query, filter, sortKey, sortDir]);

  const gainers = equities.filter((stock) => stock.changePercent > 0).length;
  const losers = equities.filter((stock) => stock.changePercent < 0).length;
  const totalTurnover = equities.reduce((sum, stock) => sum + Number(stock.turnover ?? 0), 0);
  const isOpen = status?.marketStatus?.open ?? true;

  function chooseSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(key);
    setSortDir(key === 'symbol' ? 'asc' : 'desc');
  }

  return (
    <div className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Live Market"
        subtitle="NEPSE quotes with session highs, lows, volume and turnover — updated live during market hours."
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={isOpen ? 'gain' : 'neutral'}>
              <Radio className={`h-3 w-3 ${isOpen ? 'animate-pulse' : ''}`} />
              {isOpen ? 'Live' : 'Closed'}
            </Badge>
            <span className="text-xs text-slate-400">
              {status?.lastRows ?? 0} quotes · {formatDateTime(status?.lastAttempt)}
            </span>
          </div>
        )}
      />

      {isLoading ? (
        <>
          <CardsSkeleton />
          <div className="card mt-6"><TableSkeleton rows={8} /></div>
        </>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Tracked securities"
              value={formatNumber(equities.length)}
              sub={<span className="muted">Active equities with a live price</span>}
              icon={<Layers className="h-5 w-5" />}
            />
            <StatCard
              label="Gainers"
              value={formatNumber(gainers)}
              sub={<span className="text-gain">Positive session change</span>}
              icon={<TrendingUp className="h-5 w-5" />}
              accent="gain"
              delay={0.05}
            />
            <StatCard
              label="Losers"
              value={formatNumber(losers)}
              sub={<span className="text-loss">Negative session change</span>}
              icon={<TrendingDown className="h-5 w-5" />}
              accent="loss"
              delay={0.1}
            />
            <StatCard
              label="Total turnover"
              value={formatNprCompact(totalTurnover)}
              sub={<span className="muted">Across tracked equities</span>}
              icon={<CircleDollarSign className="h-5 w-5" />}
              accent="violet"
              delay={0.15}
            />
          </div>

          <Card className="mt-6 p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative w-full lg:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  className="input pl-9"
                  placeholder="Search symbol or company"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  aria-label="Search live market"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                {FILTERS.map(({ key, label }) => (
                  <button
                    key={key}
                    onClick={() => setFilter(key)}
                    className={cnFilterButton(filter === key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <select
                  className="input w-full py-2 lg:w-44"
                  value={sortKey}
                  onChange={(event) => chooseSort(event.target.value as SortKey)}
                  aria-label="Sort market data by"
                >
                  {SORTS.map((option) => (
                    <option key={option.key} value={option.key}>{option.label}</option>
                  ))}
                </select>
                <button
                  className="btn-ghost shrink-0 px-3 py-2"
                  onClick={() => setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'))}
                  title={`Sort ${sortDir === 'asc' ? 'descending' : 'ascending'}`}
                  aria-label={`Sort ${sortDir === 'asc' ? 'descending' : 'ascending'}`}
                >
                  <ArrowDownUp className="h-4 w-4" />
                </button>
              </div>
            </div>
            <p className="mt-3 text-[11px] text-slate-400">
              Showing {rows.length} of {equities.length} securities · sorted by{' '}
              {SORTS.find((option) => option.key === sortKey)?.label.toLowerCase()} ({sortDir})
            </p>
          </Card>

          <Card className="mt-4 overflow-hidden">
            {rows.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={<Radio className="h-6 w-6" />}
                  title="No market data to show"
                  description={query || filter !== 'all'
                    ? 'Try a different search or filter.'
                    : 'Market data will appear after the first NEPSE feed refresh.'}
                />
              </div>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[1180px]">
                    <thead>
                      <tr className="border-y border-slate-100 bg-slate-50/60 dark:border-white/5 dark:bg-white/[0.02]">
                        <th className="table-th">Symbol</th>
                        <th className="table-th text-right">LTP</th>
                        <th className="table-th text-right">Change</th>
                        <th className="table-th text-right">Change %</th>
                        <th className="table-th text-right">Open</th>
                        <th className="table-th text-right">High</th>
                        <th className="table-th text-right">Low</th>
                        <th className="table-th text-right">Prev close</th>
                        <th className="table-th text-right">Volume</th>
                        <th className="table-th text-right">Turnover</th>
                        <th className="table-th text-right">Updated</th>
                        <th className="table-th text-right">Source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {rows.map((stock) => (
                        <tr key={stock.symbol} className="transition hover:bg-slate-50/70 dark:hover:bg-white/[0.03]">
                          <td className="table-td">
                            <Link
                              to={`/stocks/${stock.symbol}`}
                              className="font-bold text-slate-800 hover:text-brand-600 dark:text-white dark:hover:text-brand-300"
                            >
                              {stock.symbol}
                            </Link>
                            <p className="max-w-[220px] truncate text-[11px] text-slate-400">{stock.companyName}</p>
                            {stock.sector && <p className="text-[10px] text-slate-400">{stock.sector}</p>}
                          </td>
                          <td className="table-td text-right font-semibold text-slate-900 dark:text-white">
                            {formatPrice(stock.ltp)}
                          </td>
                          <td className={cnText(stock.change)}>{formatSignedNpr(stock.change)}</td>
                          <td className={cnText(stock.changePercent)}>{formatPercent(stock.changePercent)}</td>
                          <td className="table-td text-right muted">{formatPrice(stock.openPrice)}</td>
                          <td className="table-td text-right muted">{formatPrice(stock.highPrice)}</td>
                          <td className="table-td text-right muted">{formatPrice(stock.lowPrice)}</td>
                          <td className="table-td text-right muted">{formatPrice(stock.prevClose)}</td>
                          <td className="table-td text-right muted">{formatNumber(stock.volume)}</td>
                          <td className="table-td text-right font-semibold muted">{formatNprCompact(stock.turnover)}</td>
                          <td className="table-td text-right text-xs muted">{formatDateTime(stock.lastUpdated)}</td>
                          <td className="table-td text-right">
                            <Badge variant={isLiveSource(stock.source) ? 'info' : 'neutral'}>
                              {sourceLabel(stock.source)}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="grid gap-3 p-4 md:hidden">
                  {rows.map((stock) => (
                    <div key={stock.symbol} className="rounded-xl border border-slate-100 p-4 dark:border-white/5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link to={`/stocks/${stock.symbol}`} className="font-bold text-slate-900 dark:text-white">
                            {stock.symbol}
                          </Link>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">{stock.companyName}</p>
                        </div>
                        <Badge
                          variant={stock.changePercent > 0 ? 'gain' : stock.changePercent < 0 ? 'loss' : 'neutral'}
                        >
                          {formatPercent(stock.changePercent)}
                        </Badge>
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-slate-400">LTP</p>
                          <p className="font-semibold text-slate-800 dark:text-white">{formatPrice(stock.ltp)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-slate-400">Volume</p>
                          <p className="font-semibold text-slate-700 dark:text-slate-200">{formatNumber(stock.volume)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-slate-400">Turnover</p>
                          <p className="font-semibold text-slate-700 dark:text-slate-200">
                            {formatNprCompact(stock.turnover)}
                          </p>
                        </div>
                      </div>
                      <div className="mt-3 grid grid-cols-4 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-white/5">
                        <div><span className="text-slate-400">O </span>{formatPrice(stock.openPrice)}</div>
                        <div><span className="text-slate-400">H </span>{formatPrice(stock.highPrice)}</div>
                        <div><span className="text-slate-400">L </span>{formatPrice(stock.lowPrice)}</div>
                        <div><span className="text-slate-400">PC </span>{formatPrice(stock.prevClose)}</div>
                      </div>
                      <div className="mt-3 flex items-center justify-between text-[10px] text-slate-400">
                        <span>{formatDateTime(stock.lastUpdated)}</span>
                        <span>{sourceLabel(stock.source)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function cnFilterButton(active: boolean): string {
  return active
    ? 'rounded-xl bg-brand-500 px-3.5 py-2 text-xs font-semibold text-ink-950 transition'
    : 'rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-brand-500/40 hover:text-brand-600 dark:border-white/10 dark:text-slate-300 dark:hover:text-brand-300';
}

function cnText(value: number): string {
  return `table-td text-right font-semibold ${pnlClass(value)}`;
}

function isLiveSource(source: string): boolean {
  const value = source?.toUpperCase();
  return value === 'SCRAPED' || value === 'NEPSE';
}

function sourceLabel(source: string): string {
  const value = source?.toUpperCase();
  if (value === 'SCRAPED' || value === 'NEPSE') return 'Live feed';
  if (value === 'HISTORY') return 'History';
  return 'Seeded';
}
