import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  CheckCircle2,
  Clock,
  Crosshair,
  Crown,
  ExternalLink,
  Film,
  Flame,
  Globe,
  Navigation,
  ShieldCheck,
  Star,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { DATA_SOURCE_META, SPONSOR_PRESETS } from '../data/corridors';
import type { BusState, LiveRouteInfoResponse, SponsorLivery } from '../types/bus';
import { degToCardinal } from '../utils/geo';
import {
  SPONSOR_BID_INCREMENT,
  buildLiveStopTimeline,
  buildStopTimeline,
  getBusEndpoints,
  getCityRouteBadge,
  getMinimumNextBid,
  getSponsorBaseBid,
} from '../utils/simulation';
import { SourceBadge } from './SourceBadge';

const liveRouteClientCache = new Map<string, LiveRouteInfoResponse>();

interface BusDetailDrawerProps {
  bus: BusState;
  paymentsEnabled?: boolean;
  onClose: () => void;
  onFocusBus: (bus: BusState) => void;
  onOpen3DView: (bus: BusState) => void;
  onCheckIn: (busId: string) => void;
  onApplySponsor: (
    targetBusId: string,
    livery: Omit<SponsorLivery, 'appliedAt'>,
    scope: 'bus' | 'corridor'
  ) => Promise<boolean | string> | void;
}

const SWATCH_COLORS = ['#f43f5e', '#e879f9', '#22d3ee', '#facc15', '#fb923c', '#34d399'];
const DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function normalizeDomainInput(raw: string): { domain: string; websiteUrl: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const candidate =
      trimmed.startsWith('https://') || trimmed.startsWith('http://')
        ? trimmed
        : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    parsed.protocol = 'https:';
    const host = parsed.hostname.toLowerCase();
    if (!DOMAIN_RE.test(host)) return null;
    return {
      domain: host.replace(/^www\./, ''),
      websiteUrl: parsed.toString(),
    };
  } catch {
    return null;
  }
}

function isValidAdVideoUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/^\/api\/ads\/media\/[0-9a-f-]{36}\.mp4$/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && /\.mp4$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

function ReliabilityRing({ score }: { score: number }) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.max(0, Math.min(100, score)) / 100);
  const strokeColor = score >= 82 ? '#10b981' : score >= 66 ? '#38bdf8' : '#f59e0b';

  return (
    <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
      <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r={radius} fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="5" />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 320ms cubic-bezier(0.16, 1, 0.3, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono-num text-base font-bold text-slate-50 leading-none">{score}</span>
        <span className="text-[10px] text-slate-400 leading-tight mt-0.5">/100</span>
      </div>
    </div>
  );
}

export function BusDetailDrawer({
  bus,
  paymentsEnabled = false,
  onClose,
  onFocusBus,
  onOpen3DView,
  onCheckIn,
  onApplySponsor,
}: BusDetailDrawerProps) {
  const isCity = bus.serviceKind === 'city';
  const cityRouteBadge = isCity ? getCityRouteBadge(bus) : null;
  const baseBid = getSponsorBaseBid(bus);
  const minNextBid = getMinimumNextBid(bus);

  const [drawerTab, setDrawerTab] = useState<'bid' | 'track'>(() =>
    bus.sponsor ? 'track' : 'bid'
  );
  const [showAllStops, setShowAllStops] = useState(false);
  const [customBrand, setCustomBrand] = useState('');
  const [customTagline, setCustomTagline] = useState('');
  const [customDomain, setCustomDomain] = useState('');
  const [customVideoUrl, setCustomVideoUrl] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [submittingBid, setSubmittingBid] = useState(false);
  const [customColor, setCustomColor] = useState(bus.sponsor?.color ?? SWATCH_COLORS[0]);
  const [bidInput, setBidInput] = useState<string>(String(minNextBid));
  const [scope, setScope] = useState<'bus' | 'corridor'>('bus');
  const [sponsorError, setSponsorError] = useState('');

  useEffect(() => {
    setDrawerTab(bus.sponsor ? 'track' : 'bid');
    setCustomBrand('');
    setCustomTagline('');
    setCustomDomain('');
    setCustomVideoUrl('');
    setUploadedFileName('');
    setUploadingVideo(false);
    setSubmittingBid(false);
    setCustomColor(bus.sponsor?.color ?? SWATCH_COLORS[0]);
    setBidInput(String(getMinimumNextBid(bus)));
    setScope('bus');
    setShowAllStops(false);
    setSponsorError('');
  }, [bus.id]);

  useEffect(() => {
    setBidInput(String(minNextBid));
  }, [minNextBid]);

  const [liveRoute, setLiveRoute] = useState<LiveRouteInfoResponse | null>(null);
  const [loadingLiveRoute, setLoadingLiveRoute] = useState(false);

  // Fetch real start/end points & stop-by-stop sequence for both Tier 1 Live GPS and Tier 2 GTFS buses
  useEffect(() => {
    const isLiveBus = bus.id.startsWith('live-');
    const isGtfsBus = bus.id.startsWith('gtfs-');
    const routeKey = bus.rawRouteId || bus.routeNumber || (isGtfsBus ? bus.id : '');
    if ((!isLiveBus && !isGtfsBus) || !bus.sourceFeed || !routeKey) {
      setLiveRoute(null);
      setLoadingLiveRoute(false);
      return;
    }
    const cacheKey = isGtfsBus
      ? `${bus.sourceFeed}:trip:${bus.id}`
      : `${bus.sourceFeed}:${routeKey.toLowerCase()}`;
    const cached = liveRouteClientCache.get(cacheKey);
    if (cached) {
      setLiveRoute(cached);
      setLoadingLiveRoute(false);
      return;
    }
    let cancelled = false;
    setLiveRoute(null);
    setLoadingLiveRoute(true);
    const params = new URLSearchParams({
      feed: bus.sourceFeed,
      route: routeKey,
      lat: String(bus.position.lat),
      lng: String(bus.position.lng),
    });
    if (isGtfsBus) {
      params.set('trip', bus.id);
    }
    fetch(`/api/live/route-info?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LiveRouteInfoResponse | null) => {
        if (cancelled) return;
        if (data) {
          liveRouteClientCache.set(cacheKey, data);
          setLiveRoute(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingLiveRoute(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bus.id, bus.sourceFeed, bus.rawRouteId, bus.routeNumber]);

  const baseEndpoints = useMemo(() => getBusEndpoints(bus), [bus]);
  const originName =
    liveRoute?.available && liveRoute.originName ? liveRoute.originName : baseEndpoints.originName;
  const destinationName =
    liveRoute?.available && liveRoute.destinationName
      ? liveRoute.destinationName
      : baseEndpoints.destinationName;
  const liveResolvedBadge =
    liveRoute?.available && liveRoute.route
      ? liveRoute.route.trim().split(/\s+/)[0].slice(0, 8)
      : null;
  const displayCityBadge = cityRouteBadge ?? (isCity ? liveResolvedBadge : null);

  const staticTimeline = useMemo(() => buildStopTimeline(bus), [bus]);
  const timeline = useMemo(() => {
    if (liveRoute?.available && liveRoute.stops.length > 0) {
      return buildLiveStopTimeline(bus, liveRoute.stops);
    }
    return staticTimeline;
  }, [bus, liveRoute, staticTimeline]);

  const nextFourStops = useMemo(() => {
    const activeIdx = timeline.findIndex((t) => t.status === 'current' || t.status === 'upcoming');
    if (activeIdx === -1) return timeline.slice(-4);
    return timeline.slice(activeIdx, activeIdx + 4);
  }, [timeline]);

  const hasLongStopList = timeline.length > 6;
  const visibleTimeline = (isCity || hasLongStopList) && !showAllStops ? nextFourStops : timeline;

  const nextStop =
    timeline.find((t) => t.status === 'current') ??
    timeline.find((t) => t.status === 'upcoming') ??
    timeline[timeline.length - 1];

  const sourceMeta = DATA_SOURCE_META[bus.dataSource];
  const cardinal = degToCardinal(bus.headingDeg);

  const handleVideoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.mp4') && file.type !== 'video/mp4') {
      setSponsorError('Please choose an .mp4 video file for your company ad.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setSponsorError('MP4 video must be 10 MB or smaller.');
      return;
    }
    setSponsorError('');
    setUploadingVideo(true);
    try {
      const res = await fetch('/api/ads/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'video/mp4' },
        body: file,
      });
      const data = (await res.json().catch(() => ({}))) as {
        adVideoUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.adVideoUrl) {
        setSponsorError(data.error ?? 'Could not upload MP4 video.');
        return;
      }
      setCustomVideoUrl(data.adVideoUrl);
      setUploadedFileName(file.name);
    } catch {
      setSponsorError('Upload failed. Please check your connection and try again.');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleApplyCustomSponsor = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customBrand.trim();
    if (!trimmed) {
      setSponsorError('Enter your company name to claim this bus.');
      return;
    }
    const domainInfo = normalizeDomainInput(customDomain);
    if (!domainInfo) {
      setSponsorError('Enter your company domain (e.g. yourcompany.com) to claim this bus.');
      return;
    }
    const trimmedVideo = customVideoUrl.trim();
    if (trimmedVideo && !isValidAdVideoUrl(trimmedVideo)) {
      setSponsorError('Upload an MP4 file or paste a valid https:// .mp4 video URL.');
      return;
    }
    const parsedBid = Math.round(Number(bidInput));
    if (!Number.isFinite(parsedBid) || parsedBid < minNextBid) {
      setBidInput(String(minNextBid));
      setSponsorError(
        bus.sponsor?.bidAmount
          ? `Bid must beat ${formatInr(bus.sponsor.bidAmount)} (min ${formatInr(minNextBid)} to outbid).`
          : `Minimum opening bid for ${isCity ? 'city' : 'intercity'} buses is ${formatInr(minNextBid)}.`
      );
      return;
    }
    const trimmedTagline = customTagline.trim();
    setSponsorError('');
    setSubmittingBid(true);
    try {
      const result = await onApplySponsor(
        bus.id,
        {
          brandName: trimmed,
          tagline:
            trimmedTagline ||
            (isCity
              ? `Route ${bus.serviceNumber} partner · ${bus.cityName}`
              : `Live ad partner on ${bus.highway}`),
          color: customColor,
          bidAmount: parsedBid,
          domain: domainInfo.domain,
          websiteUrl: domainInfo.websiteUrl,
          ...(trimmedVideo ? { adVideoUrl: trimmedVideo } : {}),
        },
        scope
      );
      if (result === true) {
        setDrawerTab('track');
      } else if (typeof result === 'string' && result) {
        setSponsorError(result);
      }
    } finally {
      setSubmittingBid(false);
    }
  };

  return (
    <aside
      aria-label={`Details for bus ${bus.serviceNumber}`}
      className="drawer-enter glass-panel fixed z-[550] bottom-0 left-0 right-0 max-h-[82vh] rounded-t-2xl md:top-[120px] md:bottom-4 md:left-auto md:right-4 md:w-[396px] md:max-h-none md:rounded-2xl flex flex-col overflow-hidden"
    >
      {/* Mobile sheet grab handle */}
      <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0">
        <span className="w-10 h-1 rounded-full bg-slate-600/80" aria-hidden="true" />
      </div>

      {/* Header */}
      <div className="px-4 pt-2 md:pt-4 pb-3 border-b border-slate-800/80 shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {displayCityBadge ? (
                <>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-mono-num text-base font-bold leading-tight tracking-tight">
                    {displayCityBadge}
                  </span>
                  <h2 className="font-mono-num text-sm font-semibold leading-tight text-slate-100 truncate">
                    {bus.operatorCode} City Bus
                  </h2>
                </>
              ) : (
                <h2
                  className={`font-mono-num text-lg font-semibold leading-tight ${
                    isCity ? 'text-cyan-300' : 'text-slate-50'
                  }`}
                >
                  {bus.serviceNumber}
                </h2>
              )}
              <SourceBadge source={bus.dataSource} />
            </div>
            <p className="text-xs text-slate-300 mt-1 truncate">
              {bus.operatorName} <span aria-hidden="true">·</span> {bus.busClass}
              {bus.depot && (
                <>
                  {' '}
                  <span aria-hidden="true">·</span> {bus.depot}
                </>
              )}
              {isCity && bus.cityName && (
                <>
                  {' '}
                  <span aria-hidden="true">·</span> {bus.cityName}
                </>
              )}
              {isCity && bus.vehicleLabel && bus.vehicleLabel !== displayCityBadge && (
                <>
                  {' '}
                  <span aria-hidden="true">·</span>{' '}
                  <span className="font-mono-num text-slate-400">{bus.vehicleLabel}</span>
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onFocusBus(bus)}
              aria-label={`Center map on ${bus.serviceNumber}`}
              className="p-2 text-slate-300 hover:text-sky-300 hover:bg-slate-800/70 rounded-lg transition-colors min-w-[38px] min-h-[38px] flex items-center justify-center"
            >
              <Crosshair className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close bus details"
              className="p-2 text-slate-300 hover:text-white hover:bg-slate-800/70 rounded-lg transition-colors min-w-[38px] min-h-[38px] flex items-center justify-center"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Origin → Destination & Frequency / Highway */}
        <div className="mt-3 flex items-center justify-between gap-3 text-sm">
          {(() => {
            const isLiveUnresolved =
              bus.id.startsWith('live-') &&
              !(liveRoute?.available && liveRoute.originName && liveRoute.destinationName) &&
              !(bus.originName && bus.destinationName);
            const stopTotal =
              liveRoute?.available && liveRoute.stopsCount > 0
                ? liveRoute.stopsCount
                : bus.stopsCount ?? 0;
            if (isLiveUnresolved) {
              return (
                <div className="min-w-0 flex items-center gap-1.5 text-slate-200 font-medium">
                  <span className="truncate">
                    {loadingLiveRoute ? 'Loading start & end stops…' : bus.corridorLabel}
                  </span>
                </div>
              );
            }
            return (
              <>
                <div className="min-w-0 flex items-center gap-1.5 text-slate-100 font-medium">
                  <span className="truncate">{originName}</span>
                  <span className="text-slate-500 shrink-0" aria-hidden="true">→</span>
                  <span className="truncate">{destinationName}</span>
                </div>
                {stopTotal > 0 ? (
                  <span className="inline-flex items-center gap-1 text-xs font-mono-num text-cyan-300 shrink-0">
                    {stopTotal} stops
                  </span>
                ) : null}
              </>
            );
          })()}
          {!(
            (liveRoute?.available && liveRoute.stopsCount > 0) ||
            (bus.stopsCount && bus.stopsCount > 0)
          ) &&
            (isCity && bus.routeFrequencyMin ? (
              <span className="inline-flex items-center gap-1 text-xs font-mono-num text-cyan-300 shrink-0">
                <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                Every {bus.routeFrequencyMin} min
              </span>
            ) : (
              <span className="text-xs font-mono-num text-slate-400 shrink-0">{bus.highway}</span>
            ))}
        </div>

        <div className="mt-2.5 flex items-center gap-3 text-xs text-slate-300">
          <span>
            Speed <strong className="font-mono-num text-slate-100">{bus.speedKmh} km/h</strong>
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <Navigation
              className="w-3 h-3 text-sky-400"
              style={{ transform: `rotate(${bus.headingDeg}deg)` }}
              aria-hidden="true"
            />
            <span className="font-mono-num text-slate-100">{Math.round(bus.headingDeg)}° {cardinal}</span>
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span>
            {bus.delayMin > 3
              ? `${bus.delayMin}m behind`
              : bus.delayMin < -2
                ? `${Math.abs(bus.delayMin)}m early`
                : bus.scheduleStatus === 'at_stop'
                  ? 'At scheduled stop'
                  : 'On time'}
          </span>
        </div>

        {bus.prevStopName && bus.nextStopName && (
          <div className="mt-2 rounded-lg bg-amber-500/10 border border-amber-400/25 px-2.5 py-1.5 text-[11px] text-amber-200 flex items-center justify-between gap-2">
            <span className="truncate">
              {bus.scheduleStatus === 'at_stop' ? 'At stop: ' : 'Between '}
              <strong className="text-amber-100">{bus.prevStopName}</strong>
              {bus.scheduleStatus === 'at_stop' ? '' : ' → '}
              {bus.scheduleStatus === 'at_stop' ? null : (
                <strong className="text-amber-100">{bus.nextStopName}</strong>
              )}
            </span>
            <span className="text-[10px] text-amber-300/80 shrink-0">IST</span>
          </div>
        )}

        {bus.sponsor && (
          <div className="mt-2.5 pt-2.5 border-t border-slate-800/70 space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: bus.sponsor.color }}
                  aria-hidden="true"
                />
                <span className="text-slate-100 font-semibold truncate">
                  Held by {bus.sponsor.brandName}
                </span>
                {bus.sponsor.websiteUrl && (
                  <a
                    href={bus.sponsor.websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    aria-label={`Visit ${bus.sponsor.brandName}`}
                    className="text-sky-400 hover:text-sky-300 shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {bus.sponsor.bidAmount && (
                  <span className="font-mono-num text-[11px] font-bold text-emerald-300">
                    {formatInr(bus.sponsor.bidAmount)}
                  </span>
                )}
                {drawerTab !== 'bid' && (
                  <button
                    type="button"
                    onClick={() => setDrawerTab('bid')}
                    className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-500 hover:bg-rose-400 text-white transition-colors"
                  >
                    Outbid {formatInr(minNextBid)}
                  </button>
                )}
              </div>
            </div>
            {bus.sponsor.tagline && (
              <p className="text-[11px] text-slate-400 truncate pl-5">
                &ldquo;{bus.sponsor.tagline}&rdquo;
                {bus.sponsor.previousBrand ? ` · Took over from ${bus.sponsor.previousBrand}` : ''}
              </p>
            )}
          </div>
        )}

        {/* Primary drawer mode tabs: Bid Ad Slot | Track & Stops */}
        <div
          role="tablist"
          aria-label="Bus panel views"
          className="mt-3 grid grid-cols-2 gap-1 p-1 bg-slate-900/90 rounded-lg border border-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={drawerTab === 'bid'}
            onClick={() => setDrawerTab('bid')}
            className={`py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors flex items-center justify-center gap-1.5 ${
              drawerTab === 'bid'
                ? bus.sponsor
                  ? 'bg-rose-500 text-white'
                  : 'bg-amber-400 text-slate-950'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            }`}
          >
            {bus.sponsor ? (
              <Flame className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Crown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{bus.sponsor ? 'Outbid Slot' : 'Bid Ad Slot'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={drawerTab === 'track'}
            onClick={() => setDrawerTab('track')}
            className={`py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors flex items-center justify-center gap-1.5 ${
              drawerTab === 'track'
                ? 'bg-slate-100 text-slate-950'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            }`}
          >
            <Navigation className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Track &amp; Stops</span>
          </button>
        </div>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto radar-scroll px-4 py-3.5 space-y-5">
        {drawerTab === 'track' && (
        <>
        {/* Latest Company Advertisement Spotlight (with MP4 player) */}
        {bus.sponsor && (
          <section
            aria-label="Latest company advertisement"
            className="rounded-xl overflow-hidden border border-slate-700/80 bg-slate-900/85"
          >
            <div className="px-3 py-2 flex items-center justify-between gap-2 border-b border-slate-800/80">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: bus.sponsor.color }}
                  aria-hidden="true"
                />
                <span className="text-xs font-bold text-slate-50 truncate">
                  {bus.sponsor.brandName}
                </span>
                {bus.sponsor.domain && (
                  <a
                    href={bus.sponsor.websiteUrl ?? `https://${bus.sponsor.domain}`}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200 truncate"
                  >
                    <Globe className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{bus.sponsor.domain}</span>
                  </a>
                )}
              </div>
              <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-300 shrink-0">
                Latest Ad
              </span>
            </div>
            {bus.sponsor.adVideoUrl && (
              <div className="bg-black">
                <video
                  key={bus.sponsor.adVideoUrl}
                  src={bus.sponsor.adVideoUrl}
                  controls
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  aria-label={`${bus.sponsor.brandName} MP4 advertisement`}
                  className="w-full max-h-[210px] object-contain bg-black"
                />
              </div>
            )}
            <div className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
              <p className="text-slate-300 truncate">{bus.sponsor.tagline}</p>
              {bus.sponsor.websiteUrl && (
                <a
                  href={bus.sponsor.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 font-semibold shrink-0"
                >
                  <span>Visit</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
            </div>
          </section>
        )}

        {/* Next stop + Crowdsourced Check-in */}
        <section aria-label="Next stop and rider check-in">
          {bus.id.startsWith('live-') && (
            <div className="mb-3 rounded-xl bg-emerald-500/10 border border-emerald-400/30 px-3 py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 text-emerald-300 font-semibold">
                <span>Live GTFS-RT Telemetry</span>
                <span className="font-mono-num text-[11px] text-emerald-200">
                  {bus.lastUpdatedAt
                    ? `${Math.max(1, Math.round((Date.now() - bus.lastUpdatedAt) / 1000))}s ago`
                    : 'Active'}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-300 font-mono-num">
                {bus.vehicleLabel && <span>Plate: {bus.vehicleLabel}</span>}
                <span>
                  {bus.position.lat.toFixed(4)}°N, {bus.position.lng.toFixed(4)}°E
                </span>
              </div>
            </div>
          )}
          {timeline.length > 0 && (
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">Next stop</div>
                <div className="text-sm font-semibold text-slate-50 truncate">
                  {nextStop ? nextStop.stop.name : destinationName}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] text-slate-400">ETA</div>
                <div className="font-mono-num text-sm font-semibold text-sky-300">
                  {nextStop ? nextStop.etaLabel : '—'}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-5 gap-2">
            <button
              type="button"
              onClick={() => onCheckIn(bus.id)}
              disabled={bus.userCheckedIn}
              className={`col-span-3 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all min-h-[44px] focus-visible:outline-2 focus-visible:outline-sky-400 ${
                bus.userCheckedIn
                  ? 'bg-blue-500/15 text-blue-200 border border-blue-400/40 cursor-default'
                  : 'bg-sky-500 hover:bg-sky-400 text-slate-950 active:scale-[0.99]'
              }`}
            >
              {bus.userCheckedIn ? (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">Confirmed ({bus.checkInCount})</span>
                </>
              ) : (
                <>
                  <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">I&apos;m on this bus</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onOpen3DView(bus)}
              className="col-span-2 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-cyan-400/35 transition-colors min-h-[44px] focus-visible:outline-2 focus-visible:outline-cyan-400"
            >
              <Box className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>3D View</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 leading-relaxed">
            {bus.userCheckedIn
              ? 'Thanks! Your check-in upgraded this bus to Rider-Confirmed in real time.'
              : `${sourceMeta.description} Check in to upgrade status to Rider-Confirmed.`}
          </p>
        </section>

        {/* Stop Timeline (shown when route stop sequence is available, with loading / honest empty state) */}
        {(timeline.length > 0 || loadingLiveRoute || bus.id.startsWith('live-')) && (
        <section
          aria-label="Route stop timeline"
          className="pt-4 border-t border-slate-800/80"
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <h3 className="text-xs font-semibold text-slate-300">
              {timeline.length > 0
                ? (isCity || hasLongStopList) && !showAllStops
                  ? `Next stops (${timeline.length} total)`
                  : `Full route (${timeline.length} stops)`
                : 'Route stops'}
            </h3>
            {(isCity || hasLongStopList) && timeline.length > nextFourStops.length && (
              <button
                type="button"
                onClick={() => setShowAllStops((v) => !v)}
                className="text-[11px] text-sky-300 hover:text-sky-200 transition-colors"
              >
                {showAllStops ? 'Show next 4' : `All ${timeline.length} stops`}
              </button>
            )}
          </div>
          {liveRoute?.available && (liveRoute.firstTime || liveRoute.runMin) && (
            <p className="text-[11px] text-slate-400 mb-3 font-mono-num">
              {liveRoute.route ? `Route ${liveRoute.route}` : ''}
              {liveRoute.runMin ? ` · ~${liveRoute.runMin} min run` : ''}
              {liveRoute.firstTime && liveRoute.lastTime
                ? ` · ${liveRoute.firstTime}–${liveRoute.lastTime}`
                : ''}
            </p>
          )}
          {loadingLiveRoute && timeline.length === 0 ? (
            <p className="text-xs text-slate-400 py-2">Loading live route stops…</p>
          ) : timeline.length === 0 ? (
            <p className="text-xs text-slate-400 py-1 leading-relaxed">
              This operator feed did not publish a stop-by-stop schedule for this trip.
            </p>
          ) : (
          <ol className="space-y-0">
            {visibleTimeline.map((item, idx) => {
              const isLast = idx === visibleTimeline.length - 1;
              const isCompleted = item.status === 'completed';
              const isCurrent = item.status === 'current';
              const isFirstUpcoming =
                idx === 0 && isCity && !showAllStops && item.status === 'upcoming';
              return (
                <li key={item.stop.id} className="flex items-stretch gap-3 min-h-[34px]">
                  <div className="flex flex-col items-center w-4 shrink-0 pt-1">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        isCurrent || isFirstUpcoming
                          ? 'bg-cyan-400 ring-4 ring-cyan-400/20'
                          : isCompleted
                            ? 'bg-emerald-500/80'
                            : 'bg-slate-700 border border-slate-500'
                      }`}
                      aria-hidden="true"
                    />
                    {!isLast && (
                      <span
                        className={`w-px flex-1 my-1 ${
                          isCompleted ? 'bg-emerald-500/50' : 'bg-slate-700/80'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <div className="flex-1 flex items-baseline justify-between gap-2 pb-2.5 min-w-0">
                    <div className="min-w-0">
                      <span
                        className={`text-xs truncate block ${
                          isCurrent || isFirstUpcoming
                            ? 'text-cyan-100 font-semibold'
                            : isCompleted
                              ? 'text-slate-400'
                              : 'text-slate-200'
                        }`}
                      >
                        {item.stop.name}
                      </span>
                    </div>
                    <span
                      className={`font-mono-num text-[11px] whitespace-nowrap shrink-0 ${
                        isCurrent || isFirstUpcoming
                          ? 'text-cyan-300 font-semibold'
                          : isCompleted
                            ? 'text-slate-500'
                            : 'text-slate-300'
                      }`}
                    >
                      {item.etaLabel}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
          )}
        </section>
        )}

        {/* Reliability Score */}
        <section
          aria-label="Reliability score"
          className="pt-4 border-t border-slate-800/80"
        >
          <h3 className="text-xs font-semibold text-slate-300 mb-3">Reliability score</h3>
          <div className="flex items-center gap-4">
            <ReliabilityRing score={bus.reliability.score} />
            <div className="flex-1 grid grid-cols-3 gap-2 text-left">
              <div>
                <div className="text-[11px] text-slate-400">Avg delay</div>
                <div className="font-mono-num text-sm font-semibold text-slate-100 mt-0.5">
                  {bus.reliability.avgDelayMin}m
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">ETA conf.</div>
                <div className="text-sm font-semibold text-slate-100 mt-0.5">
                  {bus.reliability.etaConfidence}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Verified</div>
                <div className="font-mono-num text-sm font-semibold text-slate-100 mt-0.5">
                  {bus.reliability.verificationPct}%
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Opt-In Crew Card */}
        <section
          aria-label="Crew profile"
          className="pt-4 border-t border-slate-800/80"
        >
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h3 className="text-xs font-semibold text-slate-300">Verified crew profile</h3>
            <span className="text-[11px] text-slate-400">Strictly opt-in</span>
          </div>

          {bus.crew ? (
            <div className="flex items-center gap-3 py-1">
              <div className="w-10 h-10 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-mono-num text-xs font-semibold text-slate-100 shrink-0">
                {bus.crew.initials}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-100 truncate">
                    {bus.crew.roleLabel} · {bus.crew.yearsExperience} yrs exp.
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5 flex-wrap">
                  <span>{bus.crew.experienceBadge}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-0.5 text-amber-300 font-mono-num">
                    <Star className="w-3 h-3 fill-amber-300" aria-hidden="true" />
                    {bus.crew.riderRating.toFixed(1)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{bus.crew.verifiedTrips} trips</span>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400 leading-relaxed">
              No crew profile submitted for this service. Operator crew cards are shown only when
              drivers explicitly opt in.
            </p>
          )}
        </section>

        </>
        )}

        {/* Permanent Outbid-Style Ad Slot (opened directly for unclaimed buses) */}
        {drawerTab === 'bid' && (
        <section
          aria-label="Buy or outbid ad slot on this bus"
          className="space-y-3 pb-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {bus.sponsor ? (
                <Flame className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
              ) : (
                <Crown className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              )}
              <div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-sm font-semibold text-slate-50 leading-tight">
                    {bus.sponsor ? 'Outbid & Take Over This Bus' : 'Claim This Bus Ad Slot'}
                  </h3>
                  <span
                    className={`font-mono-num text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${
                      isCity
                        ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35'
                        : 'bg-amber-500/15 text-amber-200 border-amber-400/35'
                    }`}
                  >
                    Min {formatInr(baseBid)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {bus.sponsor?.bidAmount
                    ? `Held at ${formatInr(bus.sponsor.bidAmount)} · Outbid from ${formatInr(minNextBid)}`
                    : `First to claim wins the slot · From ${formatInr(minNextBid)}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpen3DView(bus)}
              className="shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-cyan-400/35 inline-flex items-center gap-1 transition-colors"
            >
              <Box className="w-3.5 h-3.5" aria-hidden="true" />
              <span>3D Wrap</span>
            </button>
          </div>

          <div className="space-y-3">
              {/* Current holder & permanent-until-outbid rule */}
              <div className="px-3 py-2 rounded-lg bg-slate-900/75 border border-slate-800 space-y-1 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 truncate">
                    {bus.sponsor
                      ? `Held by ${bus.sponsor.brandName}`
                      : `Unclaimed ${isCity ? 'city' : 'intercity'} bus slot`}
                  </span>
                  <span
                    className={`font-mono-num text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${
                      isCity
                        ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35'
                        : 'bg-amber-500/15 text-amber-200 border-amber-400/35'
                    }`}
                  >
                    {bus.sponsor ? `Min ${formatInr(minNextBid)}` : `Min ${formatInr(baseBid)}`}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500">
                  Ads stay live on the 2D icon &amp; 3D coach until another brand outbids you.
                </p>
              </div>

              {/* Scope switch */}
              <div className="flex items-center gap-1 p-1 bg-slate-900/90 rounded-lg border border-slate-800">
                <button
                  type="button"
                  onClick={() => setScope('bus')}
                  className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors ${
                    scope === 'bus' ? 'bg-slate-100 text-slate-950' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  This bus
                </button>
                <button
                  type="button"
                  onClick={() => setScope('corridor')}
                  className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors truncate ${
                    scope === 'corridor' ? 'bg-slate-100 text-slate-950' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {isCity ? `All ${bus.serviceNumber} buses` : `All ${bus.highway} buses`}
                </button>
              </div>

              {/* Quick preset companies (prefill form — domain & optional MP4 ready) */}
              <div className="space-y-1.5">
                {SPONSOR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      const slug = preset.brandName.toLowerCase().replace(/[^a-z0-9]/g, '');
                      setCustomBrand(preset.brandName);
                      setCustomDomain(`${slug}.com`);
                      setCustomTagline(preset.tagline);
                      setCustomColor(preset.color);
                      setSponsorError('');
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-800 hover:border-slate-600 bg-slate-900/60 hover:bg-slate-800/70 transition-colors flex items-center justify-between gap-2 text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: preset.color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-100 truncate">
                          {preset.brandName}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          Tap to prefill · {preset.category}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono-num text-[11px] text-amber-300 font-medium shrink-0">
                      Fill
                    </span>
                  </button>
                ))}
              </div>

              {/* Required Company name + Domain + Latest MP4 Ad Video form */}
              <form
                noValidate
                onSubmit={handleApplyCustomSponsor}
                className="space-y-2.5 pt-2 border-t border-slate-800/70"
              >
                <div className="grid grid-cols-5 gap-2">
                  <div className="col-span-3">
                    <label htmlFor="sponsor-brand-input" className="block text-[11px] text-slate-300 mb-1">
                      Company name <span className="text-rose-400">*</span>
                    </label>
                    <input
                      id="sponsor-brand-input"
                      type="text"
                      required
                      maxLength={40}
                      value={customBrand}
                      onChange={(e) => {
                        setCustomBrand(e.target.value);
                        if (sponsorError) setSponsorError('');
                      }}
                      placeholder={isCity ? 'e.g. Metro Roasters' : 'e.g. Chai Point'}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-950/80 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div className="col-span-2">
                    <label
                      htmlFor="sponsor-bid-input"
                      className="flex items-center justify-between gap-1 text-[11px] text-slate-300 mb-1"
                    >
                      <span>Bid (₹)</span>
                      <span
                        className={`font-mono-num text-[9px] font-semibold px-1 py-0.5 rounded border leading-none ${
                          isCity
                            ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35'
                            : 'bg-amber-500/15 text-amber-200 border-amber-400/35'
                        }`}
                      >
                        Min {formatInr(minNextBid)}
                      </span>
                    </label>
                    <input
                      id="sponsor-bid-input"
                      type="number"
                      min={minNextBid}
                      step={SPONSOR_BID_INCREMENT}
                      value={bidInput}
                      onChange={(e) => {
                        setBidInput(e.target.value);
                        if (sponsorError) setSponsorError('');
                      }}
                      onBlur={() => {
                        const parsed = Math.round(Number(bidInput));
                        if (!Number.isFinite(parsed) || parsed < minNextBid) {
                          setBidInput(String(minNextBid));
                        }
                      }}
                      className="w-full px-2.5 py-2 text-xs font-mono-num rounded-lg bg-slate-950/80 border border-slate-700 text-slate-100 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="sponsor-domain-input" className="block text-[11px] text-slate-300 mb-1">
                    Company domain <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="sponsor-domain-input"
                    type="text"
                    required
                    value={customDomain}
                    onChange={(e) => {
                      setCustomDomain(e.target.value);
                      if (sponsorError) setSponsorError('');
                    }}
                    placeholder="e.g. yourcompany.com"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-950/80 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label htmlFor="sponsor-tagline-input" className="block text-[11px] text-slate-400 mb-1">
                    Ad tagline (shown on 3D bus wrap)
                  </label>
                  <input
                    id="sponsor-tagline-input"
                    type="text"
                    maxLength={100}
                    value={customTagline}
                    onChange={(e) => setCustomTagline(e.target.value)}
                    placeholder="e.g. Fresh filter coffee at every stop"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-950/80 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>

                {/* Latest Company Advertisement MP4 (Upload OR Direct URL) */}
                <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="sponsor-video-url-input"
                      className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-200"
                    >
                      <Film className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                      <span>Latest company ad (.mp4)</span>
                    </label>
                    <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-[10px] font-semibold cursor-pointer transition-colors">
                      <Upload className="w-3 h-3" aria-hidden="true" />
                      <span>{uploadingVideo ? 'Uploading…' : 'Upload MP4'}</span>
                      <input
                        type="file"
                        accept="video/mp4,.mp4"
                        onChange={handleVideoFileChange}
                        disabled={uploadingVideo}
                        className="sr-only"
                      />
                    </label>
                  </div>
                  <input
                    id="sponsor-video-url-input"
                    type="url"
                    value={customVideoUrl}
                    onChange={(e) => {
                      setCustomVideoUrl(e.target.value);
                      setUploadedFileName('');
                      if (sponsorError) setSponsorError('');
                    }}
                    placeholder="Or paste https://cdn.yourcompany.com/ad.mp4"
                    className="w-full px-2.5 py-1.5 text-[11px] rounded-md bg-slate-900/90 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                  {uploadedFileName && (
                    <div className="flex items-center justify-between gap-2 text-[10px] text-emerald-300">
                      <span className="truncate">Uploaded: {uploadedFileName}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomVideoUrl('');
                          setUploadedFileName('');
                        }}
                        className="text-slate-400 hover:text-white shrink-0"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                  {customVideoUrl && isValidAdVideoUrl(customVideoUrl) && (
                    <video
                      key={customVideoUrl}
                      src={customVideoUrl}
                      controls
                      muted
                      loop
                      playsInline
                      preload="metadata"
                      className="w-full max-h-[140px] rounded-md bg-black mt-1"
                    />
                  )}
                </div>

                {sponsorError && (
                  <p role="alert" className="text-[11px] text-amber-300">
                    {sponsorError}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5" role="group" aria-label="Brand livery color">
                    {SWATCH_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Select color ${hex}`}
                        aria-pressed={customColor === hex}
                        onClick={() => setCustomColor(hex)}
                        className={`w-6 h-6 rounded-full transition-transform ${
                          customColor === hex ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                  <button
                    type="submit"
                    disabled={uploadingVideo || submittingBid}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                      bus.sponsor
                        ? 'bg-rose-500 hover:bg-rose-400 text-white'
                        : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                    }`}
                  >
                    {submittingBid
                      ? 'Opening Razorpay…'
                      : bus.sponsor
                        ? `Pay & Outbid (${formatInr(Math.max(minNextBid, Number(bidInput) || minNextBid))})`
                        : `Pay & Claim (${formatInr(Math.max(minNextBid, Number(bidInput) || minNextBid))})`}
                  </button>
                </div>

                <p className="text-[10px] text-center pt-0.5 text-slate-400">
                  {paymentsEnabled ? (
                    <span className="text-emerald-300/90">
                      Secured by Razorpay · Ad goes live only after verified payment
                    </span>
                  ) : (
                    <span className="text-amber-300/90">
                      Payment required · Add Razorpay keys in Settings → Secrets to enable checkout
                    </span>
                  )}
                </p>
              </form>
            </div>
        </section>
        )}
      </div>
    </aside>
  );
}
