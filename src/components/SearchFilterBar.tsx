import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Crown, LocateFixed, Radar, Search, X } from 'lucide-react';
import type { BusState, FilterSource, LiveVehicleRecord, ModeFilter } from '../types/bus';
import {
  checkBusOnWay,
  getBusEndpoints,
  getCityRouteBadge,
  liveVehicleToBusState,
  matchesBusSearch,
  parseOriginDestQuery,
} from '../utils/simulation';
import { SourceBadge } from './SourceBadge';

interface StableCounts {
  all: number;
  intercity: number;
  city: number;
  operatorGps: number;
  scheduleEstimated: number;
}

interface SearchFilterBarProps {
  buses: BusState[];
  visibleCount: number;
  stableCounts?: StableCounts | null;
  modeFilter: ModeFilter;
  filterSource: FilterSource;
  searchQuery: string;
  nearbyOpen: boolean;
  marketOpen?: boolean;
  ownedBusCount?: number;
  onModeChange: (mode: ModeFilter) => void;
  onFilterChange: (filter: FilterSource) => void;
  onSearchChange: (q: string) => void;
  onSelectBus: (busId: string) => void;
  onSelectLiveVehicle?: (bus: BusState) => void;
  onToggleNearby: () => void;
  onToggleMarket?: () => void;
  onOpen3DView: () => void;
}

const MODE_OPTIONS: { id: ModeFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'intercity', label: 'Intercity' },
  { id: 'city', label: 'City Buses' },
];

const FILTER_OPTIONS: { id: FilterSource; label: string; dotColor?: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'operator_gps', label: 'Live GPS', dotColor: '#10b981' },
  { id: 'rider_confirmed', label: 'Rider-Confirmed', dotColor: '#3b82f6' },
  { id: 'schedule_estimated', label: 'Schedule-Estimated', dotColor: '#f59e0b' },
  { id: 'sponsored', label: 'Sponsored', dotColor: '#f43f5e' },
];

export function SearchFilterBar({
  buses,
  visibleCount,
  stableCounts,
  modeFilter,
  filterSource,
  searchQuery,
  nearbyOpen,
  marketOpen = false,
  ownedBusCount = 0,
  onModeChange,
  onFilterChange,
  onSearchChange,
  onSelectBus,
  onSelectLiveVehicle,
  onToggleNearby,
  onToggleMarket,
  onOpen3DView,
}: SearchFilterBarProps) {
  const [focused, setFocused] = useState(false);
  const [remoteMatches, setRemoteMatches] = useState<BusState[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setRemoteMatches([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/live/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { matches?: LiveVehicleRecord[] };
        if (Array.isArray(data.matches)) {
          setRemoteMatches(data.matches.map((lv) => liveVehicleToBusState(lv)));
        }
      } catch {
        // Ignore aborted or transient search errors
      }
    }, 240);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const modeCounts = useMemo(() => {
    if (stableCounts) {
      return {
        all: stableCounts.all,
        intercity: stableCounts.intercity,
        city: stableCounts.city,
      };
    }
    let intercity = 0;
    let city = 0;
    for (const b of buses) {
      if (b.serviceKind === 'city') city++;
      else intercity++;
    }
    return { all: buses.length, intercity, city };
  }, [buses, stableCounts]);

  const modeScopedBuses = useMemo(
    () => (modeFilter === 'all' ? buses : buses.filter((b) => b.serviceKind === modeFilter)),
    [buses, modeFilter]
  );

  const counts = useMemo(() => {
    const c = {
      all: modeScopedBuses.length,
      operator_gps: 0,
      rider_confirmed: 0,
      schedule_estimated: 0,
      sponsored: 0,
    };
    for (const b of modeScopedBuses) {
      c[b.dataSource]++;
      if (b.sponsor) c.sponsored++;
    }
    if (stableCounts && modeFilter === 'all') {
      c.all = stableCounts.all;
      c.operator_gps = stableCounts.operatorGps;
      c.schedule_estimated = stableCounts.scheduleEstimated;
    }
    return c;
  }, [modeScopedBuses, stableCounts, modeFilter]);

  const odQuery = useMemo(() => parseOriginDestQuery(searchQuery), [searchQuery]);

  const headerTotalCount = searchQuery.trim()
    ? visibleCount
    : filterSource === 'all' && modeFilter === 'all' && stableCounts
      ? stableCounts.all
      : filterSource === 'all' && modeFilter === 'city' && stableCounts
        ? stableCounts.city
        : filterSource === 'all' && modeFilter === 'intercity' && stableCounts
          ? stableCounts.intercity
          : filterSource === 'operator_gps' && modeFilter === 'all' && stableCounts
            ? stableCounts.operatorGps
            : filterSource === 'schedule_estimated' && modeFilter === 'all' && stableCounts
              ? stableCounts.scheduleEstimated
              : visibleCount;

  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const seen = new Set<string>();
    const merged: BusState[] = [];
    // Show live server-side matches first (e.g. real license plates across 31,000+ buses)
    for (const rb of remoteMatches) {
      if (modeFilter !== 'all' && rb.serviceKind !== modeFilter) continue;
      if (seen.has(rb.id)) continue;
      seen.add(rb.id);
      merged.push(rb);
      if (merged.length >= 6) break;
    }
    for (const lb of modeScopedBuses) {
      if (!matchesBusSearch(lb, searchQuery)) continue;
      if (seen.has(lb.id)) continue;
      seen.add(lb.id);
      merged.push(lb);
      if (merged.length >= 10) break;
    }
    return merged;
  }, [modeScopedBuses, remoteMatches, searchQuery, modeFilter]);

  const showDropdown = focused && searchQuery.trim().length > 0;

  return (
    <header className="pointer-events-none fixed top-0 left-0 right-0 z-[500] p-2.5 md:p-4 flex flex-col gap-2 max-w-[1440px] mx-auto">
      <div className="pointer-events-auto relative z-[600] flex flex-nowrap items-center justify-between gap-2 md:gap-2.5">
        {/* Glassmorphic Brand + Search cluster */}
        <div className="glass-panel rounded-xl px-2.5 md:px-3 py-1.5 md:py-2 flex items-center gap-2 md:gap-3 flex-1 md:flex-initial min-w-0 md:min-w-[460px] lg:min-w-[540px] relative">
          <div className="flex items-center gap-1.5 md:gap-2 shrink-0 pr-2 md:pr-2.5 border-r border-slate-700/70">
            <Radar className="w-4 h-4 md:w-5 md:h-5 text-sky-400 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline text-sm md:text-[15px] font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
              BusRadar India
            </span>
            <span className="sm:hidden text-xs font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
              BusRadar
            </span>
          </div>

          <div className="relative flex-1 min-w-0 flex items-center">
            <Search className="w-4 h-4 text-slate-400 shrink-0 mr-2" aria-hidden="true" />
            <label htmlFor="radar-search" className="sr-only">
              Search bus number, city, or corridor
            </label>
            <input
              ref={inputRef}
              id="radar-search"
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setTimeout(() => setFocused(false), 180)}
              placeholder="Search KSRTC, GSRTC, BMTC, or AP40Z"
              className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none min-w-0"
              autoComplete="off"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="p-1 text-slate-400 hover:text-slate-100 rounded transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="hidden sm:flex items-center text-xs text-slate-400 pl-2 border-l border-slate-700/70 whitespace-nowrap shrink-0">
            <span className="font-mono-num text-slate-200 font-medium mr-1">
              {headerTotalCount.toLocaleString('en-IN')}
            </span>
            <span>buses</span>
          </div>

          {/* Live Search Results Dropdown */}
          {showDropdown && (
            <div
              role="listbox"
              aria-label="Matching buses"
              className="bg-[#0B1220] border border-slate-700/90 shadow-2xl rounded-xl absolute top-[calc(100%+8px)] left-0 right-0 max-h-[360px] overflow-y-auto radar-scroll z-[650] py-1.5"
            >
              {odQuery && (
                <div className="px-3.5 py-2 text-[11px] font-semibold text-sky-200 border-b border-slate-800 bg-[#0F2138] flex items-center justify-between gap-2">
                  <span className="capitalize truncate">
                    On the way: {odQuery.origin} → {odQuery.destination}
                  </span>
                  <span className="font-mono-num text-sky-300 shrink-0">
                    {searchResults.length} found
                  </span>
                </div>
              )}
              {searchResults.length === 0 ? (
                <div className="px-4 py-5 text-center text-sm text-slate-400">
                  {odQuery
                    ? `No buses currently on the way from ${odQuery.origin} to ${odQuery.destination}.`
                    : `No buses or routes match \u201C${searchQuery}\u201D.`}
                </div>
              ) : (
                searchResults.map((bus) => {
                  const { originName, destinationName } = getBusEndpoints(bus);
                  const isCity = bus.serviceKind === 'city';
                  const routeBadge = isCity ? getCityRouteBadge(bus) : null;
                  const onWay = odQuery ? checkBusOnWay(bus, odQuery.origin, odQuery.destination) : null;
                  return (
                    <button
                      key={bus.id}
                      type="button"
                      role="option"
                      aria-selected={false}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        if (
                          (bus.id.startsWith('live-') || bus.id.startsWith('gtfs-')) &&
                          onSelectLiveVehicle
                        ) {
                          onSelectLiveVehicle(bus);
                        } else {
                          onSelectBus(bus.id);
                        }
                        setFocused(false);
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-800/70 transition-colors border-b border-slate-800/60 last:border-b-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {routeBadge && (
                            <span className="font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded bg-cyan-400/20 text-cyan-200 border border-cyan-400/40 shrink-0">
                              {routeBadge}
                            </span>
                          )}
                          <span
                            className={`font-mono-num text-xs font-semibold ${
                              isCity ? 'text-slate-100' : 'text-slate-100'
                            }`}
                          >
                            {routeBadge ? bus.vehicleLabel || bus.operatorName : bus.serviceNumber}
                          </span>
                          <span className="text-xs text-slate-400 truncate">
                            {routeBadge ? bus.busClass : `${bus.operatorName} · ${bus.busClass}`}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 truncate mt-0.5">
                          {originName} → {destinationName}
                          {typeof onWay?.etaToDestinationMin === 'number' && (
                            <span className="text-emerald-300 font-mono-num">
                              {' '}· ETA {onWay.etaToDestinationMin === 0 ? 'Arriving' : `${onWay.etaToDestinationMin}m`}
                            </span>
                          )}
                          {' · '}
                          {isCity && bus.routeFrequencyMin
                            ? `${bus.cityName} City · Every ${bus.routeFrequencyMin}m`
                            : bus.highway}
                        </div>
                      </div>
                      <SourceBadge source={bus.dataSource} compact />
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Top-Right Action Buttons */}
        <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
          {onToggleMarket && (
            <button
              type="button"
              onClick={onToggleMarket}
              aria-pressed={marketOpen}
              aria-label="Bus Ad Market — Outbid Leaderboard"
              className={`flex items-center justify-center gap-1.5 px-2.5 md:px-3.5 py-2 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold whitespace-nowrap shrink-0 transition-all min-h-[40px] md:min-h-[42px] focus-visible:outline-2 focus-visible:outline-amber-400 ${
                marketOpen
                  ? 'bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/25'
                  : 'glass-panel text-amber-200 hover:bg-slate-800/90 border border-amber-400/30'
              }`}
            >
              <Crown className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline">Ad Market</span>
              {ownedBusCount > 0 && (
                <span
                  className={`font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none ${
                    marketOpen ? 'bg-slate-950/20 text-slate-950' : 'bg-amber-400/20 text-amber-300'
                  }`}
                >
                  {ownedBusCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpen3DView}
            className="glass-panel flex items-center justify-center gap-1.5 px-2.5 md:px-3.5 py-2 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold text-cyan-200 hover:bg-slate-800/90 border border-cyan-400/30 whitespace-nowrap shrink-0 transition-all min-h-[40px] md:min-h-[42px] focus-visible:outline-2 focus-visible:outline-cyan-400"
          >
            <Box className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">3D View</span>
            <span className="sm:hidden">3D</span>
          </button>

          <button
            type="button"
            onClick={onToggleNearby}
            aria-pressed={nearbyOpen}
            className={`flex items-center justify-center gap-1.5 md:gap-2 px-3 md:px-4 py-2 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold whitespace-nowrap shrink-0 transition-all min-h-[40px] md:min-h-[42px] focus-visible:outline-2 focus-visible:outline-sky-400 ${
              nearbyOpen
                ? 'bg-sky-500 text-slate-950 shadow-lg shadow-sky-500/25'
                : 'glass-panel text-slate-100 hover:bg-slate-800/90'
            }`}
          >
            <LocateFixed className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Nearby</span>
            <span className="sm:hidden">Near</span>
          </button>
        </div>
      </div>

      {/* Horizontal Mode Switcher + Confidence Filter Bar */}
      <nav
        aria-label="Filter buses by network and data source"
        className="pointer-events-auto relative z-[10] flex items-center gap-2 overflow-x-auto radar-scroll pb-0.5 max-w-full"
      >
        {/* Network Mode Switcher */}
        <div
          role="group"
          aria-label="Bus network type"
          className="glass-panel rounded-xl p-1 flex items-center gap-0.5 shrink-0"
        >
          {MODE_OPTIONS.map((opt) => {
            const active = modeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onModeChange(opt.id)}
                aria-pressed={active}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 min-h-[34px] md:min-h-[30px] ${
                  active
                    ? opt.id === 'city'
                      ? 'bg-cyan-400 text-slate-950'
                      : 'bg-sky-400 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <span>{opt.label}</span>
                <span
                  className={`font-mono-num text-[11px] ${
                    active ? 'text-slate-900' : 'text-slate-400'
                  }`}
                >
                  {modeCounts[opt.id].toLocaleString('en-IN')}
                </span>
              </button>
            );
          })}
        </div>

        {/* Data-Source Confidence Filter Bar */}
        <div
          role="group"
          aria-label="Data source filter"
          className="glass-panel rounded-xl p-1 flex items-center gap-1 shrink-0"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = filterSource === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onFilterChange(opt.id)}
                aria-pressed={active}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 min-h-[34px] md:min-h-[30px] ${
                  active
                    ? 'bg-slate-100 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                {opt.dotColor && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: opt.dotColor }}
                    aria-hidden="true"
                  />
                )}
                <span>{opt.label}</span>
                <span
                  className={`font-mono-num text-[11px] ${
                    active ? 'text-slate-700' : 'text-slate-400'
                  }`}
                >
                  {counts[opt.id].toLocaleString('en-IN')}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </header>
  );
}
