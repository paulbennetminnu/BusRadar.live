import { useMemo, useState } from 'react';
import { Crown, ExternalLink, Flame, History, PlusCircle, Trophy, X } from 'lucide-react';
import type { AdBidEvent, BusState } from '../types/bus';
import {
  CITY_SPONSOR_BASE_BID,
  INTERCITY_SPONSOR_BASE_BID,
  SPONSOR_BID_INCREMENT,
  getCityRouteBadge,
  getMinimumNextBid,
  getSponsorBaseBid,
} from '../utils/simulation';

interface OutbidMarketPanelProps {
  buses: BusState[];
  totalOwnedBuses: number;
  totalMarketValueInr: number;
  history: AdBidEvent[];
  paymentsEnabled?: boolean;
  onSelectBus: (busId: string) => void;
  onClose: () => void;
}

type MarketTab = 'leaderboard' | 'open' | 'feed';

function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

function formatTimeAgo(ts: number): string {
  const sec = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  return `${hr}h ago`;
}

export function OutbidMarketPanel({
  buses,
  totalOwnedBuses,
  totalMarketValueInr,
  history,
  paymentsEnabled = false,
  onSelectBus,
  onClose,
}: OutbidMarketPanelProps) {
  const [tab, setTab] = useState<MarketTab>('leaderboard');

  const ownedBuses = useMemo(() => {
    return buses
      .filter((b) => Boolean(b.sponsor))
      .sort((a, b) => (b.sponsor?.bidAmount ?? 0) - (a.sponsor?.bidAmount ?? 0));
  }, [buses]);

  const openBuses = useMemo(() => {
    // Prioritize live Operator GPS moving buses first so buyers claim real moving vehicles
    const unclaimed = buses.filter((b) => !b.sponsor);
    const liveMoving = unclaimed.filter((b) => b.dataSource === 'operator_gps' && b.speedKmh > 0);
    const pool = liveMoving.length >= 12 ? liveMoving : unclaimed;
    return pool.slice(0, 18);
  }, [buses]);

  const busById = useMemo(() => new Map(buses.map((b) => [b.id, b])), [buses]);

  const totalSlots = Math.max(1, buses.length);
  const ownedPct = Math.min(100, Math.round((ownedBuses.length / totalSlots) * 100));

  return (
    <aside
      aria-label="Bus Ad Market — Outbid Leaderboard"
      className="drawer-enter glass-panel fixed z-[550] bottom-0 left-0 right-0 max-h-[82vh] rounded-t-2xl md:top-[120px] md:bottom-10 md:left-4 md:right-auto md:w-[388px] md:max-h-none md:rounded-2xl flex flex-col overflow-hidden"
    >
      {/* Mobile drag handle */}
      <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0">
        <span className="w-10 h-1 rounded-full bg-slate-600/80" aria-hidden="true" />
      </div>

      {/* Header */}
      <div className="px-4 pt-2 md:pt-4 pb-3 border-b border-slate-800/80 shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Crown className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-bold text-slate-50 tracking-tight">Bus Ad Market</h2>
              <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-400/30">
                Outbid
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1 leading-snug">
              First brand buys the bus. Ads stay <strong className="text-slate-200">forever</strong>{' '}
              until someone outbids them (+{formatInr(SPONSOR_BID_INCREMENT)} min).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ad market"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors shrink-0 min-w-[36px] min-h-[36px] flex items-center justify-center"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Occupancy & Market Stats */}
        <div className="mt-3 rounded-xl bg-slate-900/70 border border-slate-800/90 p-2.5">
          <div className="flex items-center justify-between text-[11px] mb-1.5">
            <span className="text-slate-300 font-medium">
              <span className="font-mono-num text-amber-300 font-semibold">{totalOwnedBuses}</span>{' '}
              owned · <span className="font-mono-num text-slate-100">{Math.max(0, buses.length - ownedBuses.length)}</span> open
            </span>
            <span className="font-mono-num text-emerald-300 font-semibold">
              {formatInr(totalMarketValueInr)} total
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-rose-500 transition-all duration-300"
              style={{ width: `${Math.max(ownedBuses.length > 0 ? 3 : 0, ownedPct)}%` }}
            />
          </div>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Ad market views"
          className="mt-3 grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-900/85 border border-slate-800"
        >
          {(
            [
              { id: 'leaderboard', label: 'Top Bids', icon: Trophy, count: ownedBuses.length },
              { id: 'open', label: 'Open Buses', icon: PlusCircle },
              { id: 'feed', label: 'Bid Feed', icon: History, count: history.length },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-slate-100 text-slate-950'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{t.label}</span>
                {'count' in t && t.count > 0 && (
                  <span
                    className={`font-mono-num text-[10px] ${
                      active ? 'text-slate-700' : 'text-slate-500'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto radar-scroll px-4 py-3 space-y-2.5">
        {tab === 'leaderboard' && (
          <>
            {ownedBuses.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700/80 bg-slate-900/40 px-4 py-7 text-center">
                <Crown className="w-7 h-7 text-amber-400/80 mx-auto mb-2" aria-hidden="true" />
                <div className="text-sm font-semibold text-slate-100">All buses are unclaimed</div>
                <p className="text-xs text-slate-400 mt-1 max-w-[260px] mx-auto leading-relaxed">
                  Be first to buy a live bus from {formatInr(CITY_SPONSOR_BASE_BID)} (city) or{' '}
                  {formatInr(INTERCITY_SPONSOR_BASE_BID)} (intercity) and wrap its 2D icon and 3D
                  coach with your brand ad.
                </p>
                <div className="mt-2.5 flex items-center justify-center gap-1.5">
                  <span className="font-mono-num text-[10px] font-semibold px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-200 border border-cyan-400/30">
                    City · Min {formatInr(CITY_SPONSOR_BASE_BID)}
                  </span>
                  <span className="font-mono-num text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-500/15 text-amber-200 border border-amber-400/30">
                    Intercity · Min {formatInr(INTERCITY_SPONSOR_BASE_BID)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('open')}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold transition-colors"
                >
                  <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  Claim First Bus (From {formatInr(CITY_SPONSOR_BASE_BID)})
                </button>
              </div>
            ) : (
              ownedBuses.map((bus, idx) => {
                const sp = bus.sponsor!;
                const nextMin = getMinimumNextBid(bus);
                return (
                  <div
                    key={bus.id}
                    className="rounded-xl bg-slate-900/70 border border-slate-800 hover:border-slate-700 p-3 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`font-mono-num text-[11px] font-bold w-6 h-6 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                            idx === 0
                              ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          #{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: sp.color }}
                              aria-hidden="true"
                            />
                            <span className="text-xs font-bold text-slate-50 truncate">
                              {sp.brandName}
                            </span>
                            {sp.websiteUrl && (
                              <a
                                href={sp.websiteUrl}
                                target="_blank"
                                rel="noopener noreferrer nofollow"
                                aria-label={`Visit ${sp.brandName}`}
                                className="text-slate-400 hover:text-sky-300 shrink-0"
                              >
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                          {sp.tagline && (
                            <p className="text-[11px] text-slate-400 truncate mt-0.5">
                              {sp.tagline}
                            </p>
                          )}
                          {sp.domain && (
                            <a
                              href={sp.websiteUrl ?? `https://${sp.domain}`}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              className="inline-flex items-center gap-1 text-[10px] text-sky-300 hover:text-sky-200 mt-0.5 truncate max-w-full"
                            >
                              <span className="truncate">{sp.domain}</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            </a>
                          )}
                        <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-1 font-mono-num flex-wrap">
                          <span className="text-slate-300 font-semibold">{bus.serviceNumber}</span>
                          <span>·</span>
                          <span>{bus.operatorName}</span>
                          <span
                            className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border ${
                              bus.serviceKind === 'city'
                                ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30'
                                : 'bg-amber-500/15 text-amber-200 border-amber-400/30'
                            }`}
                          >
                            Min {formatInr(getSponsorBaseBid(bus))}
                          </span>
                          {sp.bidCount && sp.bidCount > 1 && (
                            <>
                              <span>·</span>
                              <span className="text-rose-300">{sp.bidCount}× bids</span>
                            </>
                          )}
                        </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono-num text-xs font-bold text-emerald-300">
                          {formatInr(sp.bidAmount ?? getSponsorBaseBid(bus))}
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectBus(bus.id)}
                          className="mt-1.5 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 text-[10px] font-semibold transition-colors whitespace-nowrap"
                        >
                          <Flame className="w-3 h-3" aria-hidden="true" />
                          Outbid {formatInr(nextMin)}
                        </button>
                      </div>
                    </div>
                    {sp.adVideoUrl && (
                      <div className="mt-2.5 rounded-lg overflow-hidden border border-slate-800 bg-black">
                        <video
                          key={sp.adVideoUrl}
                          src={sp.adVideoUrl}
                          controls
                          muted
                          loop
                          playsInline
                          preload="metadata"
                          aria-label={`${sp.brandName} MP4 advertisement`}
                          className="w-full max-h-[150px] object-contain bg-black"
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </>
        )}

        {tab === 'open' && (
          <div className="space-y-1.5">
            {openBuses.map((bus) => {
              const isCity = bus.serviceKind === 'city';
              const badge = isCity ? getCityRouteBadge(bus) : null;
              const baseBid = getSponsorBaseBid(bus);
              return (
                <button
                  key={bus.id}
                  type="button"
                  onClick={() => onSelectBus(bus.id)}
                  className="w-full rounded-xl bg-slate-900/65 hover:bg-slate-800/80 border border-slate-800 hover:border-sky-400/40 px-3 py-2.5 flex items-center justify-between gap-2.5 text-left transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {badge && (
                        <span className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-400/20 text-cyan-200 border border-cyan-400/40 shrink-0">
                          {badge}
                        </span>
                      )}
                      <span className="font-mono-num text-xs font-semibold text-slate-100 truncate">
                        {badge ? bus.vehicleLabel || bus.operatorName : bus.serviceNumber}
                      </span>
                      {bus.dataSource === 'operator_gps' && (
                        <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/30 shrink-0">
                          LIVE GPS
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {bus.operatorName} · {bus.speedKmh} km/h · {bus.cityName ?? bus.region}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={`font-mono-num text-[9px] font-semibold px-1.5 py-0.5 rounded border ${
                        isCity
                          ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30'
                          : 'bg-amber-500/15 text-amber-200 border-amber-400/30'
                      }`}
                    >
                      Min {formatInr(baseBid)}
                    </span>
                    <span className="font-mono-num text-[11px] font-semibold text-amber-300">
                      Buy {formatInr(baseBid)} →
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {tab === 'feed' && (
          <>
            {history.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 px-4 py-8 text-center text-xs text-slate-400">
                No ad bids yet. Takeovers and first-claims will appear here live.
              </div>
            ) : (
              history.map((ev) => {
                const targetBus = busById.get(ev.primaryBusId);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => onSelectBus(ev.primaryBusId)}
                    className="w-full rounded-xl bg-slate-900/65 hover:bg-slate-800/75 border border-slate-800 px-3 py-2.5 text-left transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: ev.color }}
                          aria-hidden="true"
                        />
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {ev.brandName}
                        </span>
                        <span
                          className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                            ev.action === 'outbid'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {ev.action === 'outbid' ? 'Outbid' : 'Claimed'}
                        </span>
                      </div>
                      <span className="font-mono-num text-xs font-bold text-amber-300 shrink-0">
                        {formatInr(ev.bidAmount)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {ev.previousBrand ? `Took slot from ${ev.previousBrand}` : 'First owner'}
                        {' · '}
                        {targetBus ? targetBus.serviceNumber : `${ev.busIds.length} bus`}
                        {ev.busIds.length > 1 ? ` (+${ev.busIds.length - 1} more)` : ''}
                      </span>
                      <span className="text-[10px] text-slate-500 font-mono-num shrink-0">
                        {formatTimeAgo(ev.timestamp)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </>
        )}
      </div>

      {/* Payment Mode Notice */}
      <div className="px-4 py-2.5 border-t border-slate-800/80 bg-slate-950/60 text-[10px] text-slate-400 flex items-center justify-between gap-2 shrink-0">
        <span className={paymentsEnabled ? 'text-emerald-300' : 'text-amber-300'}>
          {paymentsEnabled
            ? 'Secured by Razorpay · Verified server-side'
            : 'Payment required · Add Razorpay keys on server'}
        </span>
        <span className="font-mono-num text-slate-500 whitespace-nowrap">
          Min {formatInr(CITY_SPONSOR_BASE_BID)} city · {formatInr(INTERCITY_SPONSOR_BASE_BID)} intercity
        </span>
      </div>
    </aside>
  );
}
