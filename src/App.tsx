import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Radio, X } from 'lucide-react';
import { Bus3DView } from './components/Bus3DView';
import { BusDetailDrawer } from './components/BusDetailDrawer';
import { MapControlsLegend } from './components/MapControlsLegend';
import { NearbyRadarPanel } from './components/NearbyRadarPanel';
import { OutbidMarketPanel } from './components/OutbidMarketPanel';
import { RadarMap, type MapCameraTarget } from './components/RadarMap';
import { SearchFilterBar } from './components/SearchFilterBar';
import { DEMO_CITIES } from './data/corridors';
import type {
  AdBidEvent,
  AdMarketResponse,
  BusState,
  CityClusterSummary,
  FilterSource,
  LatLng,
  LiveFeedStatusItem,
  LiveFeedsResponse,
  ModeFilter,
  NearbyCityOption,
  SponsorLivery,
} from './types/bus';
import { openRazorpayCheckout } from './utils/razorpayCheckout';
import {
  DEFAULT_SIM_TIME_SCALE,
  applyRiderCheckIn,
  applySponsorLivery,
  createCombinedFleet,
  filterBuses,
  findNearbyBuses,
  getSponsorBaseBid,
  mergeLiveFeedData,
} from './utils/simulation';

const INDIA_CENTER: [number, number] = [22.3, 80.2];
const getIndiaZoom = () => (typeof window !== 'undefined' && window.innerWidth < 640 ? 3.75 : 4.75);
const LIVE_POLL_INTERVAL_MS = 15_000;

export default function App() {
  const busesRef = useRef<BusState[]>(createCombinedFleet());
  const [busesSnapshot, setBusesSnapshot] = useState<BusState[]>(() => [...busesRef.current]);
  const [selectedBusId, setSelectedBusId] = useState<string | null>(null);
  const [bus3DId, setBus3DId] = useState<string | null>(null);
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');
  const [filterSource, setFilterSource] = useState<FilterSource>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isPlaying, setIsPlaying] = useState(true);

  // Live backend feed status
  const [feedStatuses, setFeedStatuses] = useState<LiveFeedStatusItem[]>([]);
  const [totalIndexedVehicles, setTotalIndexedVehicles] = useState(0);
  const [totalMovingVehicles, setTotalMovingVehicles] = useState(0);
  const [liveCityCounts, setLiveCityCounts] = useState<Record<string, number>>({});
  const [liveServiceKindCounts, setLiveServiceKindCounts] = useState<{
    intercity: number;
    city: number;
  } | null>(null);
  const [feedPanelOpen, setFeedPanelOpen] = useState(false);
  const viewportRef = useRef<{ south: number; west: number; north: number; east: number; zoom: number } | null>(null);
  const viewportTimerRef = useRef<number | null>(null);

  // Outbid.lol Ad Market state
  const [marketOpen, setMarketOpen] = useState(false);
  const [totalOwnedBuses, setTotalOwnedBuses] = useState(0);
  const [totalMarketValueInr, setTotalMarketValueInr] = useState(0);
  const [bidHistory, setBidHistory] = useState<AdBidEvent[]>([]);
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);

  // Nearby radar state
  const [nearbyOpen, setNearbyOpen] = useState(false);
  const [selectedCityId, setSelectedCityId] = useState<string | null>('eluru');
  const [nearbyLocation, setNearbyLocation] = useState<LatLng | null>(null);
  const [nearbyLabel, setNearbyLabel] = useState<string>('Eluru');
  const [nearbyRadiusKm, setNearbyRadiusKm] = useState<number>(200);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  // Subtle toast feedback on check-in or sponsor wrap
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  // Map camera API & transitions
  const [cameraTarget, setCameraTarget] = useState<MapCameraTarget | null>(null);
  const mapApiRef = useRef<{ zoomIn: () => void; zoomOut: () => void } | null>(null);

  const showFeedback = useCallback((msg: string) => {
    setFeedbackMessage(msg);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setFeedbackMessage(null), 3600);
  }, []);

  const flyTo = useCallback((lat: number, lng: number, zoom: number) => {
    setCameraTarget((prev) => ({ lat, lng, zoom, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  // Fetch outbid.lol Ad Market leaderboard, totals & bid feed
  const syncAdMarket = useCallback(async () => {
    try {
      const res = await fetch('/api/sponsorships/market', { cache: 'no-store' });
      if (!res.ok) return;
      const market = (await res.json()) as AdMarketResponse;
      setTotalOwnedBuses(market.totalOwnedBuses);
      setTotalMarketValueInr(market.totalMarketValueInr);
      setBidHistory(market.history);
      if (typeof market.paymentsEnabled === 'boolean') {
        setPaymentsEnabled(market.paymentsEnabled);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  // Poll real live backend (/api/live/buses) for 11 GTFS-RT feeds, shared check-ins & sponsorships
  const syncLiveFeeds = useCallback(async () => {
    try {
      const vp = viewportRef.current;
      const qs =
        vp && vp.zoom >= 7.5
          ? `?south=${vp.south.toFixed(4)}&west=${vp.west.toFixed(4)}&north=${vp.north.toFixed(4)}&east=${vp.east.toFixed(4)}`
          : '';
      const res = await fetch(`/api/live/buses${qs}`, { cache: 'no-store' });
      if (!res.ok) return;
      const payload = (await res.json()) as LiveFeedsResponse;
      setFeedStatuses(payload.feeds);
      if (typeof payload.totalIndexedVehicles === 'number') {
        setTotalIndexedVehicles(payload.totalIndexedVehicles);
      }
      if (typeof payload.totalMovingVehicles === 'number') {
        setTotalMovingVehicles(payload.totalMovingVehicles);
      }
      if (payload.liveCityCounts) {
        setLiveCityCounts(payload.liveCityCounts);
      }
      if (payload.liveServiceKindCounts) {
        setLiveServiceKindCounts(payload.liveServiceKindCounts);
      }
      const merged = mergeLiveFeedData(busesRef.current, payload);
      busesRef.current = merged;
      setBusesSnapshot([...merged]);
    } catch {
      // Keep running smoothly on cached/timetable-projected view if server is offline
    }
    void syncAdMarket();
  }, [syncAdMarket]);

  const handleViewportChange = useCallback(
    (bbox: { south: number; west: number; north: number; east: number; zoom: number }) => {
      viewportRef.current = bbox;
      if (bbox.zoom < 7.5) return;
      if (viewportTimerRef.current) window.clearTimeout(viewportTimerRef.current);
      viewportTimerRef.current = window.setTimeout(() => {
        void syncLiveFeeds();
      }, 450);
    },
    [syncLiveFeeds]
  );

  const handleSelectLiveVehicle = useCallback(
    (bus: BusState) => {
      const exists = busesRef.current.some((b) => b.id === bus.id);
      if (!exists) {
        busesRef.current = [...busesRef.current, bus];
        setBusesSnapshot([...busesRef.current]);
      }
      setSelectedBusId(bus.id);
      setNearbyOpen(false);
      flyTo(bus.position.lat, bus.position.lng, bus.serviceKind === 'city' ? 12.75 : 10);
    },
    [flyTo]
  );

  useEffect(() => {
    syncLiveFeeds();
    const id = window.setInterval(syncLiveFeeds, LIVE_POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(id);
      if (viewportTimerRef.current) window.clearTimeout(viewportTimerRef.current);
    };
  }, [syncLiveFeeds]);

  // Gentle 1 Hz React snapshot sync for ETAs, distances, and open drawer/nearby panel
  useEffect(() => {
    const id = window.setInterval(() => {
      if (isPlaying) {
        setBusesSnapshot([...busesRef.current]);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  const visibleBuses = useMemo(
    () => filterBuses(busesSnapshot, filterSource, searchQuery, modeFilter),
    [busesSnapshot, filterSource, searchQuery, modeFilter]
  );

  const selectedBus = useMemo(
    () => (selectedBusId ? busesSnapshot.find((b) => b.id === selectedBusId) ?? null : null),
    [busesSnapshot, selectedBusId]
  );

  const active3DBus = useMemo(
    () => (bus3DId ? busesSnapshot.find((b) => b.id === bus3DId) ?? null : null),
    [busesSnapshot, bus3DId]
  );

  const nearbyMatches = useMemo(() => {
    if (!nearbyOpen || !nearbyLocation) return [];
    return findNearbyBuses(visibleBuses, nearbyLocation, nearbyRadiusKm, 12);
  }, [nearbyOpen, nearbyLocation, visibleBuses, nearbyRadiusKm]);

  const liveCounts = useMemo(() => {
    let operatorGps = 0;
    let riderConfirmed = 0;
    let scheduleEst = 0;
    for (const b of busesSnapshot) {
      if (b.dataSource === 'operator_gps') operatorGps++;
      else if (b.dataSource === 'rider_confirmed') riderConfirmed++;
      else scheduleEst++;
    }
    return { operatorGps, riderConfirmed, scheduleEst };
  }, [busesSnapshot]);

  const stableCounts = useMemo(() => {
    if (totalIndexedVehicles <= 0 || !liveServiceKindCounts) return null;
    let baselineIntercity = 0;
    let baselineCity = 0;
    let baselineScheduleEstimated = 0;
    for (const b of busesSnapshot) {
      if (b.id.startsWith('live-')) continue;
      if (b.serviceKind === 'intercity') baselineIntercity++;
      else baselineCity++;
      if (b.dataSource === 'schedule_estimated') baselineScheduleEstimated++;
    }
    const baselineTotal = baselineIntercity + baselineCity;
    return {
      all: totalIndexedVehicles + baselineTotal,
      intercity: liveServiceKindCounts.intercity + baselineIntercity,
      city: liveServiceKindCounts.city + baselineCity,
      operatorGps: totalIndexedVehicles,
      scheduleEstimated: baselineScheduleEstimated,
    };
  }, [busesSnapshot, totalIndexedVehicles, liveServiceKindCounts]);

  const handleModeChange = useCallback(
    (nextMode: ModeFilter) => {
      setModeFilter(nextMode);
      if (selectedBusId && nextMode !== 'all') {
        const current = busesRef.current.find((b) => b.id === selectedBusId);
        if (current && current.serviceKind !== nextMode) {
          setSelectedBusId(null);
        }
      }
    },
    [selectedBusId]
  );

  const handleSelectCluster = useCallback(
    (cluster: CityClusterSummary) => {
      flyTo(cluster.center[0], cluster.center[1], cluster.focusZoom);
    },
    [flyTo]
  );

  const handleSelectBus = useCallback(
    (busId: string) => {
      setSelectedBusId(busId);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setMarketOpen(false);
        setNearbyOpen(false);
      }
      const bus = busesRef.current.find((b) => b.id === busId);
      if (bus) {
        flyTo(bus.position.lat, bus.position.lng, bus.serviceKind === 'city' ? 12.25 : 8);
      }
    },
    [flyTo]
  );

  const handleToggleMarket = useCallback(() => {
    setMarketOpen((prev) => {
      const next = !prev;
      if (next) {
        setNearbyOpen(false);
        setNearbyLocation(null);
        void syncAdMarket();
      }
      return next;
    });
  }, [syncAdMarket]);

  const handleToggleNearby = useCallback(() => {
    setNearbyOpen((prev) => {
      const next = !prev;
      if (next) {
        setMarketOpen(false);
        if (!nearbyLocation) {
          const eluru = DEMO_CITIES[0];
          setSelectedCityId(eluru.id);
          setNearbyLocation({ lat: eluru.lat, lng: eluru.lng });
          setNearbyLabel(eluru.name);
          flyTo(eluru.lat, eluru.lng, 8);
        } else {
          flyTo(nearbyLocation.lat, nearbyLocation.lng, 8);
        }
      } else {
        setNearbyLocation(null);
      }
      return next;
    });
  }, [nearbyLocation, flyTo]);

  const handleSelectCity = useCallback(
    (city: NearbyCityOption) => {
      setGeoError(null);
      setSelectedCityId(city.id);
      setNearbyLocation({ lat: city.lat, lng: city.lng });
      setNearbyLabel(city.name);
      flyTo(city.lat, city.lng, 8);
    },
    [flyTo]
  );

  const handleUseGeolocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoError('Browser geolocation unavailable. Pick a city below.');
      return;
    }
    setGeoLoading(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoLoading(false);
        const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setSelectedCityId(null);
        setNearbyLocation(loc);
        setNearbyLabel('Your location');
        flyTo(loc.lat, loc.lng, 9);
      },
      () => {
        setGeoLoading(false);
        setGeoError('Location permission declined. Showing selected city radar instead.');
        const eluru = DEMO_CITIES[0];
        setSelectedCityId(eluru.id);
        setNearbyLocation({ lat: eluru.lat, lng: eluru.lng });
        setNearbyLabel(eluru.name);
        flyTo(eluru.lat, eluru.lng, 8);
      },
      { timeout: 6000 }
    );
  }, [flyTo]);

  const handleCheckIn = useCallback(
    (busId: string) => {
      const idx = busesRef.current.findIndex((b) => b.id === busId);
      if (idx === -1) return;
      const upgraded = applyRiderCheckIn(busesRef.current[idx]);
      busesRef.current[idx] = upgraded;
      setBusesSnapshot([...busesRef.current]);
      showFeedback(`Checked in to ${upgraded.serviceNumber} · Live status upgraded to Rider-Confirmed`);

      // Share real crowdsourced check-in with backend server (includes GPS only if already granted/nearby)
      const payload: {
        busId: string;
        lat?: number;
        lng?: number;
        speedKmh?: number;
        headingDeg?: number;
      } = {
        busId,
        speedKmh: upgraded.speedKmh,
        headingDeg: upgraded.headingDeg,
      };
      if (selectedCityId === null && nearbyLocation) {
        payload.lat = nearbyLocation.lat;
        payload.lng = nearbyLocation.lng;
      }
      fetch('/api/checkins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then(() => syncLiveFeeds())
        .catch(() => {
          // Local check-in remains applied gracefully
        });
    },
    [showFeedback, selectedCityId, nearbyLocation, syncLiveFeeds]
  );

  const handleApplySponsor = useCallback(
    async (
      targetBusId: string,
      livery: Omit<SponsorLivery, 'appliedAt'>,
      scope: 'bus' | 'corridor'
    ): Promise<boolean | string> => {
      const target = busesRef.current.find((b) => b.id === targetBusId);
      if (!target) return false;

      const targetBusIds: string[] = [];
      for (const b of busesRef.current) {
        if (scope === 'corridor' ? b.corridorId === target.corridorId : b.id === targetBusId) {
          targetBusIds.push(b.id);
        }
      }

      // Payment-gated flow: NEVER place an advertisement until Razorpay payment is verified server-side
      let serverSponsor: SponsorLivery | null = null;
      let action: 'claim' | 'outbid' = target.sponsor ? 'outbid' : 'claim';
      let previousBrand = target.sponsor?.brandName;
      let verifiedPaymentId: string | undefined;

      const requestPayload = {
        targetBusIds,
        brandName: livery.brandName,
        tagline: livery.tagline,
        color: livery.color,
        bidAmount: livery.bidAmount ?? getSponsorBaseBid(target),
        domain: livery.domain ?? livery.websiteUrl ?? '',
        ...(livery.websiteUrl ? { websiteUrl: livery.websiteUrl } : {}),
        ...(livery.adVideoUrl ? { adVideoUrl: livery.adVideoUrl } : {}),
      };

      try {
        const orderRes = await fetch('/api/payments/razorpay/order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestPayload),
        });
        const orderData = (await orderRes.json().catch(() => ({}))) as {
          error?: string;
          orderId?: string;
          amount?: number;
          currency?: string;
          keyId?: string;
          bidAmount?: number;
          busCount?: number;
        };
        if (orderRes.status === 503) {
          setPaymentsEnabled(false);
          const msg =
            'Razorpay keys are not set on this server yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Settings → Secrets (or Render Environment) to open the payment page. No ad was placed.';
          showFeedback(msg);
          return msg;
        }
        if (!orderRes.ok || !orderData.orderId || !orderData.keyId || !orderData.amount) {
          const msg = orderData.error ?? 'Could not start Razorpay payment. No ad was placed.';
          showFeedback(msg);
          void syncAdMarket();
          void syncLiveFeeds();
          return msg;
        }

        setPaymentsEnabled(true);

        const checkoutResult = await openRazorpayCheckout({
          keyId: orderData.keyId,
          orderId: orderData.orderId,
          amountPaise: orderData.amount,
          currency: orderData.currency ?? 'INR',
          brandName: livery.brandName,
          description:
            scope === 'corridor' && targetBusIds.length > 1
              ? `Ad wrap on ${targetBusIds.length} buses (${target.highway})`
              : `Ad wrap on ${target.serviceNumber}`,
          themeColor: livery.color,
        });

        const verifyRes = await fetch('/api/payments/razorpay/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(checkoutResult),
        });
        const verifyData = (await verifyRes.json().catch(() => ({}))) as {
          error?: string;
          sponsor?: SponsorLivery;
          action?: 'claim' | 'outbid';
          paymentId?: string;
        };
        if (!verifyRes.ok) {
          const msg =
            verifyData.error ?? 'Payment could not be verified. Contact support with your payment ID.';
          showFeedback(msg);
          void syncAdMarket();
          void syncLiveFeeds();
          return msg;
        }
        serverSponsor = verifyData.sponsor ?? null;
        if (verifyData.action) action = verifyData.action;
        if (verifyData.sponsor?.previousBrand) previousBrand = verifyData.sponsor.previousBrand;
        verifiedPaymentId = verifyData.paymentId ?? verifyData.sponsor?.paymentId;
      } catch (err) {
        const msg =
          err instanceof Error && err.name === 'RazorpayDismissed'
            ? 'Payment cancelled — no ad was placed and no charge was made.'
            : err instanceof Error && err.message
              ? err.message
              : 'Payment server unreachable — no ad was placed.';
        showFeedback(msg);
        return msg;
      }

      if (!serverSponsor || !verifiedPaymentId) {
        const msg = 'Payment verification incomplete — ad was not placed.';
        showFeedback(msg);
        return msg;
      }

      const appliedLivery: Omit<SponsorLivery, 'appliedAt'> = serverSponsor
        ? {
            brandName: serverSponsor.brandName,
            tagline: serverSponsor.tagline,
            color: serverSponsor.color,
            bidAmount: serverSponsor.bidAmount,
            domain: serverSponsor.domain,
            websiteUrl: serverSponsor.websiteUrl,
            adVideoUrl: serverSponsor.adVideoUrl,
            bidCount: serverSponsor.bidCount,
            previousBrand: serverSponsor.previousBrand,
            ...(serverSponsor.paymentId ? { paymentId: serverSponsor.paymentId } : {}),
          }
        : livery;

      for (let i = 0; i < busesRef.current.length; i++) {
        const b = busesRef.current[i];
        if (targetBusIds.includes(b.id)) {
          busesRef.current[i] = applySponsorLivery(b, appliedLivery);
          if (serverSponsor) {
            busesRef.current[i] = {
              ...busesRef.current[i],
              sponsor: serverSponsor,
              liveryUpdatedAt: serverSponsor.appliedAt,
            };
          }
        }
      }
      setBusesSnapshot([...busesRef.current]);
      void syncAdMarket();

      const bidFormatted = `₹${(appliedLivery.bidAmount ?? getSponsorBaseBid(target)).toLocaleString('en-IN')}`;
      const paySuffix = verifiedPaymentId ? ` · Paid (${verifiedPaymentId})` : '';
      if (action === 'outbid' && previousBrand) {
        showFeedback(
          `${appliedLivery.brandName} outbid ${previousBrand} on ${target.serviceNumber} for ${bidFormatted}${paySuffix}`
        );
      } else {
        showFeedback(
          scope === 'corridor' && targetBusIds.length > 1
            ? `${appliedLivery.brandName} claimed ${targetBusIds.length} buses for ${bidFormatted}${paySuffix}`
            : `${appliedLivery.brandName} claimed ${target.serviceNumber} for ${bidFormatted}${paySuffix}`
        );
      }
      return true;
    },
    [paymentsEnabled, showFeedback, syncAdMarket, syncLiveFeeds]
  );

  const handleOpen3DView = useCallback(
    (bus?: BusState) => {
      if (bus) {
        setBus3DId(bus.id);
        return;
      }
      if (selectedBusId) {
        setBus3DId(selectedBusId);
        return;
      }
      const preferred =
        visibleBuses.find((b) => b.sponsor !== null) ??
        visibleBuses[0] ??
        busesRef.current[0];
      if (preferred) {
        setSelectedBusId(preferred.id);
        setBus3DId(preferred.id);
      }
    },
    [selectedBusId, visibleBuses]
  );

  // Close drawer/popovers with Escape (yields to Bus3DView when 3D view is open)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !bus3DId) {
        if (feedPanelOpen) setFeedPanelOpen(false);
        else if (selectedBusId) setSelectedBusId(null);
        else if (marketOpen) setMarketOpen(false);
        else if (nearbyOpen) {
          setNearbyOpen(false);
          setNearbyLocation(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedBusId, nearbyOpen, marketOpen, bus3DId, feedPanelOpen]);

  const connectedGtfsCount = feedStatuses.filter((f) => f.id !== 'crowdsourced' && f.connected).length;

  return (
    <main className="relative w-full h-screen overflow-hidden bg-[#070B12]">
      <RadarMap
        busesRef={busesRef}
        busesSnapshot={busesSnapshot}
        selectedBusId={selectedBusId}
        modeFilter={modeFilter}
        filterSource={filterSource}
        searchQuery={searchQuery}
        isPlaying={isPlaying}
        simSpeed={DEFAULT_SIM_TIME_SCALE}
        nearbyLocation={nearbyOpen ? nearbyLocation : null}
        nearbyRadiusKm={nearbyRadiusKm}
        nearbyLabel={nearbyLabel}
        liveCityCounts={liveCityCounts}
        cameraTarget={cameraTarget}
        onSelectBus={handleSelectBus}
        onSelectCluster={handleSelectCluster}
        onViewportChange={handleViewportChange}
        onMapReady={(api) => {
          mapApiRef.current = api;
        }}
      />

      <SearchFilterBar
        buses={busesSnapshot}
        visibleCount={visibleBuses.length}
        stableCounts={stableCounts}
        modeFilter={modeFilter}
        filterSource={filterSource}
        searchQuery={searchQuery}
        nearbyOpen={nearbyOpen}
        marketOpen={marketOpen}
        ownedBusCount={totalOwnedBuses}
        onModeChange={handleModeChange}
        onFilterChange={setFilterSource}
        onSearchChange={setSearchQuery}
        onSelectBus={handleSelectBus}
        onSelectLiveVehicle={handleSelectLiveVehicle}
        onToggleNearby={handleToggleNearby}
        onToggleMarket={handleToggleMarket}
        onOpen3DView={() => handleOpen3DView()}
      />

      {/* Transient feedback banner (appears only after user action) */}
      {feedbackMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[128px] md:top-[118px] left-1/2 -translate-x-1/2 z-[620] glass-panel rounded-xl px-4 py-2 text-xs font-medium text-sky-100 border border-sky-400/35 whitespace-nowrap max-w-[92vw] truncate"
        >
          {feedbackMessage}
        </div>
      )}

      {/* Nearby Radar Panel */}
      {nearbyOpen && (
        <NearbyRadarPanel
          activeLabel={nearbyLabel}
          selectedCityId={selectedCityId}
          radiusKm={nearbyRadiusKm}
          geoError={geoError}
          geoLoading={geoLoading}
          matches={nearbyMatches}
          onSelectCity={handleSelectCity}
          onUseGeolocation={handleUseGeolocation}
          onRadiusChange={setNearbyRadiusKm}
          onSelectBus={handleSelectBus}
          onClose={() => {
            setNearbyOpen(false);
            setNearbyLocation(null);
          }}
        />
      )}

      {/* Outbid.lol Bus Ad Market Panel */}
      {marketOpen && (
        <OutbidMarketPanel
          buses={busesSnapshot}
          totalOwnedBuses={totalOwnedBuses}
          totalMarketValueInr={totalMarketValueInr}
          history={bidHistory}
          paymentsEnabled={paymentsEnabled}
          onSelectBus={handleSelectBus}
          onClose={() => setMarketOpen(false)}
        />
      )}

      {/* Slide-over Bus Detail Drawer */}
      {selectedBus && (
        <BusDetailDrawer
          bus={selectedBus}
          paymentsEnabled={paymentsEnabled}
          onClose={() => setSelectedBusId(null)}
          onFocusBus={(bus) =>
            flyTo(bus.position.lat, bus.position.lng, bus.serviceKind === 'city' ? 12.75 : 9)
          }
          onOpen3DView={(bus) => handleOpen3DView(bus)}
          onCheckIn={handleCheckIn}
          onApplySponsor={handleApplySponsor}
        />
      )}

      {/* Live 3D Follow-Cam View */}
      {active3DBus && (
        <Bus3DView bus={active3DBus} onClose={() => setBus3DId(null)} />
      )}

      {/* Legend & Map Controls */}
      {!(selectedBus || nearbyOpen || marketOpen) && (
        <MapControlsLegend
          isPlaying={isPlaying}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onZoomIn={() => mapApiRef.current?.zoomIn()}
          onZoomOut={() => mapApiRef.current?.zoomOut()}
          onResetIndia={() => flyTo(INDIA_CENTER[0], INDIA_CENTER[1], getIndiaZoom())}
          onFocusCorridor={flyTo}
        />
      )}

      {!selectedBus && (nearbyOpen || marketOpen) && (
        <div className="hidden md:block">
          <MapControlsLegend
            isPlaying={isPlaying}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onZoomIn={() => mapApiRef.current?.zoomIn()}
            onZoomOut={() => mapApiRef.current?.zoomOut()}
            onResetIndia={() => flyTo(INDIA_CENTER[0], INDIA_CENTER[1], getIndiaZoom())}
            onFocusCorridor={flyTo}
          />
        </div>
      )}

      {/* Honest Live Feed Status Footer & Popover */}
      <footer className="pointer-events-none fixed bottom-2 left-3 z-[450] max-w-[calc(100vw-24px)]">
        {feedPanelOpen && (
          <div
            role="dialog"
            aria-label="Live data feeds status"
            className="pointer-events-auto mb-2 w-[310px] sm:w-[356px] max-h-[68vh] flex flex-col glass-panel rounded-xl p-3.5 border border-slate-700/80 text-xs text-slate-200 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800 shrink-0">
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-slate-50">
                  <Radio className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Live Data Sources</span>
                </div>
                {totalIndexedVehicles > 0 && (
                  <div className="text-[10px] text-emerald-300/90 font-mono-num mt-0.5">
                    {totalIndexedVehicles.toLocaleString('en-IN')} live buses indexed · {totalMovingVehicles.toLocaleString('en-IN')} moving
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setFeedPanelOpen(false)}
                aria-label="Close live data sources"
                className="p-1 text-slate-400 hover:text-white rounded"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-2.5 space-y-1.5 overflow-y-auto radar-scroll pr-1">
              {feedStatuses.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-2 bg-slate-900/60 border border-slate-800/80 rounded-lg px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-100 truncate">{f.label}</div>
                    <div className="text-[10px] text-slate-400">
                      {f.connected
                        ? `${f.vehicleCount.toLocaleString('en-IN')} live${f.movingCount && f.movingCount > 0 ? ` (${f.movingCount.toLocaleString('en-IN')} moving)` : ''} · ${f.region}`
                        : f.configured
                          ? f.error || 'Connecting…'
                          : 'Standby'}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                      f.connected
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                    }`}
                  >
                    {f.connected ? 'Live' : 'Standby'}
                  </span>
                </div>
              ))}
            </div>

            <p className="mt-2.5 text-[10px] leading-relaxed text-slate-400 shrink-0">
              Live GTFS-RT feeds stream via <span className="text-slate-300">maps.reclaim.city</span>{' '}
              every 25s (no API key needed). Zoom into any covered city to load buses in view, or
              search plates like <span className="font-mono-num text-slate-300">AP40Z</span> /{' '}
              <span className="font-mono-num text-slate-300">KA57F</span>.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => setFeedPanelOpen((v) => !v)}
          aria-expanded={feedPanelOpen}
          className="pointer-events-auto inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#070B12]/85 hover:bg-slate-900 border border-slate-800/90 text-[11px] text-slate-300 backdrop-blur-sm transition-colors"
        >
          <Radio
            className={`w-3 h-3 shrink-0 ${
              connectedGtfsCount > 0 || liveCounts.riderConfirmed > 0
                ? 'text-emerald-400'
                : 'text-amber-400'
            }`}
            aria-hidden="true"
          />
          <span className="font-mono-num">
            {connectedGtfsCount > 0 && totalIndexedVehicles > 0
              ? `${connectedGtfsCount} Live Feeds · ${totalIndexedVehicles.toLocaleString('en-IN')} Buses · ${totalMovingVehicles.toLocaleString('en-IN')} moving`
              : `${liveCounts.operatorGps} GPS · ${liveCounts.riderConfirmed} Rider · ${liveCounts.scheduleEst} Timetable`}
          </span>
        </button>
      </footer>
    </main>
  );
}
