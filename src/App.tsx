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
  BusesViewportResponse,
  CityClusterSummary,
  FilterSource,
  LatLng,
  LiveFeedStatusItem,
  LiveRouteInfoResponse,
  ModeFilter,
  NearbyCityOption,
  SponsorLivery,
} from './types/bus';
import { openRazorpayCheckout } from './utils/razorpayCheckout';
import {
  DEFAULT_SIM_TIME_SCALE,
  applyRiderCheckIn,
  applySponsorLivery,
  filterBuses,
  findNearbyBuses,
  getSponsorBaseBid,
  mergeLiveFeedData,
} from './utils/simulation';

const INDIA_CENTER: [number, number] = [22.2, 79.8];
const getIndiaZoom = () => (typeof window !== 'undefined' && window.innerWidth < 640 ? 4 : 5);
const LIVE_POLL_INTERVAL_MS = 12_000;

export default function App() {
  // Start empty — zero dummy buses. Real Tier 1 Live GPS + Tier 2 GTFS Schedule load via /api/buses.
  const busesRef = useRef<BusState[]>([]);
  const [busesSnapshot, setBusesSnapshot] = useState<BusState[]>([]);
  const [selectedBusId, setSelectedBusId] = useState<string | null>(null);
  const [selectedRouteShape, setSelectedRouteShape] = useState<[number, number][] | null>(null);
  const [bus3DId, setBus3DId] = useState<string | null>(null);
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');
  const [filterSource, setFilterSource] = useState<FilterSource>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isPlaying, setIsPlaying] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);

  // Live backend feed status
  const [feedStatuses, setFeedStatuses] = useState<LiveFeedStatusItem[]>([]);
  const [totalIndexedVehicles, setTotalIndexedVehicles] = useState(0);
  const [totalLiveGpsVehicles, setTotalLiveGpsVehicles] = useState(0);
  const [totalScheduleEstimatedVehicles, setTotalScheduleEstimatedVehicles] = useState(0);
  const [totalMovingVehicles, setTotalMovingVehicles] = useState(0);
  const [catalogCount, setCatalogCount] = useState(0);
  const [scheduleFeedCount, setScheduleFeedCount] = useState(0);
  const [liveCityCounts, setLiveCityCounts] = useState<Record<string, number>>({});
  const [liveServiceKindCounts, setLiveServiceKindCounts] = useState<{
    intercity: number;
    city: number;
  } | null>(null);
  const [feedPanelOpen, setFeedPanelOpen] = useState(false);

  const viewportRef = useRef<{ south: number; west: number; north: number; east: number; zoom: number }>({
    south: 6,
    west: 67,
    north: 38,
    east: 98,
    zoom: getIndiaZoom(),
  });
  const modeFilterRef = useRef<ModeFilter>(modeFilter);
  const filterSourceRef = useRef<FilterSource>(filterSource);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const selectedBusRef = useRef<BusState | null>(null);
  const viewportTimerRef = useRef<number | null>(null);

  modeFilterRef.current = modeFilter;
  filterSourceRef.current = filterSource;
  isPlayingRef.current = isPlaying;

  // Outbid.lol Ad Market state
  const [marketOpen, setMarketOpen] = useState(false);
  const [totalOwnedBuses, setTotalOwnedBuses] = useState(0);
  const [totalMarketValueInr, setTotalMarketValueInr] = useState(0);
  const [bidHistory, setBidHistory] = useState<AdBidEvent[]>([]);
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);

  // Nearby radar state
  const [nearbyOpen, setNearbyOpen] = useState(false);
  const [selectedCityId, setSelectedCityId] = useState<string | null>('bengaluru');
  const [nearbyLocation, setNearbyLocation] = useState<LatLng | null>(null);
  const [nearbyLabel, setNearbyLabel] = useState<string>('Bengaluru');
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

  // Poll viewport-filtered two-tier endpoint (/api/buses) for real Live GPS + IST GTFS Schedule-Estimated buses
  const syncLiveFeeds = useCallback(async () => {
    try {
      const vp = viewportRef.current;
      const params = new URLSearchParams({
        minLat: vp.south.toFixed(4),
        maxLat: vp.north.toFixed(4),
        minLng: vp.west.toFixed(4),
        maxLng: vp.east.toFixed(4),
        type: modeFilterRef.current,
        source: filterSourceRef.current,
        limit: '440',
      });
      const res = await fetch(`/api/buses?${params.toString()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const payload = (await res.json()) as BusesViewportResponse;
      const incoming = payload.buses ?? payload.liveVehicles ?? [];

      setFeedStatuses(payload.feeds);
      if (typeof payload.totalIndexedVehicles === 'number') {
        setTotalIndexedVehicles(payload.totalIndexedVehicles);
      }
      if (typeof payload.totalLiveGpsVehicles === 'number') {
        setTotalLiveGpsVehicles(payload.totalLiveGpsVehicles);
      }
      if (typeof payload.totalScheduleEstimatedVehicles === 'number') {
        setTotalScheduleEstimatedVehicles(payload.totalScheduleEstimatedVehicles);
      }
      if (typeof payload.totalMovingVehicles === 'number') {
        setTotalMovingVehicles(payload.totalMovingVehicles);
      }
      if (typeof payload.catalogCount === 'number') {
        setCatalogCount(payload.catalogCount);
      }
      if (typeof payload.scheduleFeedCount === 'number') {
        setScheduleFeedCount(payload.scheduleFeedCount);
      }
      if (payload.liveCityCounts) {
        setLiveCityCounts(payload.liveCityCounts);
      }
      if (payload.liveServiceKindCounts) {
        setLiveServiceKindCounts(payload.liveServiceKindCounts);
      }

      const merged = mergeLiveFeedData(busesRef.current, {
        ...payload,
        liveVehicles: incoming,
      });

      // Keep the currently selected bus pinned in memory while its detail drawer is open
      const activeSelected = selectedBusRef.current;
      if (activeSelected && !merged.some((b) => b.id === activeSelected.id)) {
        merged.push(activeSelected);
      }

      busesRef.current = merged;
      setBusesSnapshot([...merged]);
      if (incoming.length > 0 || (payload.totalIndexedVehicles ?? 0) > 0) {
        setInitialLoading(false);
      }
    } catch {
      // Preserve last fetched state on transient errors
    } finally {
      setInitialLoading(false);
    }
    void syncAdMarket();
  }, [syncAdMarket]);

  const handleViewportChange = useCallback(
    (bbox: { south: number; west: number; north: number; east: number; zoom: number }) => {
      viewportRef.current = bbox;
      if (viewportTimerRef.current) window.clearTimeout(viewportTimerRef.current);
      viewportTimerRef.current = window.setTimeout(() => {
        void syncLiveFeeds();
      }, 300);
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
      flyTo(bus.position.lat, bus.position.lng, bus.serviceKind === 'city' ? 12.75 : 9.5);
    },
    [flyTo]
  );

  useEffect(() => {
    void syncLiveFeeds();
    const id = window.setInterval(() => {
      if (isPlayingRef.current) {
        void syncLiveFeeds();
      }
    }, LIVE_POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(id);
      if (viewportTimerRef.current) window.clearTimeout(viewportTimerRef.current);
    };
  }, [syncLiveFeeds]);

  // Re-query server viewport whenever network type or source filter changes
  useEffect(() => {
    const t = window.setTimeout(() => {
      void syncLiveFeeds();
    }, 60);
    return () => window.clearTimeout(t);
  }, [modeFilter, filterSource, syncLiveFeeds]);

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
  selectedBusRef.current = selectedBus;

  // Fetch real road shape / stop geometry for the selected bus to draw on the map
  useEffect(() => {
    if (!selectedBus || !selectedBus.sourceFeed) {
      setSelectedRouteShape(null);
      return;
    }
    const isGtfs = selectedBus.id.startsWith('gtfs-');
    const isLive = selectedBus.id.startsWith('live-');
    const routeKey = selectedBus.rawRouteId || selectedBus.routeNumber;
    if (!isGtfs && (!isLive || !routeKey)) {
      setSelectedRouteShape(null);
      return;
    }
    let cancelled = false;
    const params = new URLSearchParams({
      feed: selectedBus.sourceFeed,
      route: routeKey || selectedBus.id,
      lat: String(selectedBus.position.lat),
      lng: String(selectedBus.position.lng),
    });
    if (isGtfs) {
      params.set('trip', selectedBus.id);
    }
    fetch(`/api/live/route-info?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LiveRouteInfoResponse | null) => {
        if (cancelled) return;
        if (data?.available && Array.isArray(data.shapePoints) && data.shapePoints.length >= 2) {
          setSelectedRouteShape(data.shapePoints);
        } else if (data?.available && Array.isArray(data.stops) && data.stops.length >= 2) {
          setSelectedRouteShape(data.stops.map((s) => [s.lat, s.lon]));
        } else {
          setSelectedRouteShape(null);
        }
      })
      .catch(() => {
        if (!cancelled) setSelectedRouteShape(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBus?.id, selectedBus?.sourceFeed, selectedBus?.rawRouteId, selectedBus?.routeNumber]);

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
    return {
      all: totalIndexedVehicles,
      intercity: liveServiceKindCounts.intercity,
      city: liveServiceKindCounts.city,
      operatorGps: totalLiveGpsVehicles,
      scheduleEstimated: totalScheduleEstimatedVehicles,
    };
  }, [
    totalIndexedVehicles,
    totalLiveGpsVehicles,
    totalScheduleEstimatedVehicles,
    liveServiceKindCounts,
  ]);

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
        flyTo(bus.position.lat, bus.position.lng, bus.serviceKind === 'city' ? 12.25 : 8.5);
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
          const defaultCity = DEMO_CITIES.find((c) => c.id === 'bengaluru') ?? DEMO_CITIES[0];
          setSelectedCityId(defaultCity.id);
          setNearbyLocation({ lat: defaultCity.lat, lng: defaultCity.lng });
          setNearbyLabel(defaultCity.name);
          flyTo(defaultCity.lat, defaultCity.lng, 8);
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
        const defaultCity = DEMO_CITIES.find((c) => c.id === 'bengaluru') ?? DEMO_CITIES[0];
        setSelectedCityId(defaultCity.id);
        setNearbyLocation({ lat: defaultCity.lat, lng: defaultCity.lng });
        setNearbyLabel(defaultCity.name);
        flyTo(defaultCity.lat, defaultCity.lng, 8);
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

      const appliedLivery: Omit<SponsorLivery, 'appliedAt'> = {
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
      };

      for (let i = 0; i < busesRef.current.length; i++) {
        const b = busesRef.current[i];
        if (targetBusIds.includes(b.id)) {
          busesRef.current[i] = applySponsorLivery(b, appliedLivery);
          busesRef.current[i] = {
            ...busesRef.current[i],
            sponsor: serverSponsor,
            liveryUpdatedAt: serverSponsor.appliedAt,
          };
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
    [showFeedback, syncAdMarket, syncLiveFeeds]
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

  const connectedLiveCount = feedStatuses.filter((f) => f.tier === 'live_gps' && f.connected).length;
  const connectedScheduleCount = feedStatuses.filter((f) => f.tier === 'schedule_estimated' && f.connected).length;

  return (
    <main className="relative w-full h-screen overflow-hidden bg-[#070B12]">
      <RadarMap
        busesRef={busesRef}
        busesSnapshot={busesSnapshot}
        selectedBusId={selectedBusId}
        selectedRouteShape={selectedRouteShape}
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

      {/* Initial real-feed loading pill (only while fetching first real GTFS snapshot) */}
      {initialLoading && busesSnapshot.length === 0 && (
        <div
          role="status"
          className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[480] glass-panel rounded-xl px-4 py-2.5 text-xs font-medium text-sky-100 border border-sky-400/35 flex items-center gap-2"
        >
          <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse" aria-hidden="true" />
          <span>Loading live GTFS-RT &amp; India_GTFS schedules…</span>
        </div>
      )}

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

      {/* Honest Two-Tier Live & GTFS Schedule Feed Footer & Popover */}
      <footer className="pointer-events-none fixed bottom-7 sm:bottom-2 left-2.5 sm:left-3 z-[450] max-w-[calc(100vw-88px)] sm:max-w-[calc(100vw-24px)]">
        {feedPanelOpen && (
          <div
            role="dialog"
            aria-label="Live data feeds status"
            className="pointer-events-auto mb-2 w-[310px] sm:w-[372px] max-h-[68vh] flex flex-col glass-panel rounded-xl p-3.5 border border-slate-700/80 text-xs text-slate-200 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800 shrink-0">
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-slate-50">
                  <Radio className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>India_GTFS &amp; Live Feeds</span>
                </div>
                {totalIndexedVehicles > 0 && (
                  <div className="text-[10px] text-emerald-300/90 font-mono-num mt-0.5">
                    {totalLiveGpsVehicles.toLocaleString('en-IN')} Live GPS ·{' '}
                    {totalScheduleEstimatedVehicles.toLocaleString('en-IN')} Schedule-Est. ·{' '}
                    {totalMovingVehicles.toLocaleString('en-IN')} moving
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
              {feedStatuses.map((f) => {
                const isSchedule = f.tier === 'schedule_estimated';
                return (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 bg-slate-900/60 border border-slate-800/80 rounded-lg px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-100 truncate">{f.label}</div>
                      <div className="text-[10px] text-slate-400">
                        {f.connected
                          ? `${f.vehicleCount.toLocaleString('en-IN')} active${f.movingCount && f.movingCount > 0 ? ` (${f.movingCount.toLocaleString('en-IN')} moving)` : ''} · ${f.region}`
                          : f.configured
                            ? f.error || 'Connecting…'
                            : 'Standby'}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                        !f.connected
                          ? 'bg-slate-800/80 text-slate-400 border-slate-700'
                          : isSchedule
                            ? 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                      }`}
                    >
                      {!f.connected ? 'Standby' : isSchedule ? 'Schedule-Est.' : 'Live GPS'}
                    </span>
                  </div>
                );
              })}
            </div>

            <p className="mt-2.5 text-[10px] leading-relaxed text-slate-400 shrink-0">
              Tier 1 streams real GTFS-RT GPS via <span className="text-slate-300">maps.reclaim.city</span>.
              Tier 2 computes IST positions from real{' '}
              <span className="text-slate-300">India_GTFS</span> timetables &amp; road shapes
              {catalogCount > 0 ? ` (${catalogCount} feeds in catalog, ${scheduleFeedCount} active)` : ''}.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => setFeedPanelOpen((v) => !v)}
          aria-expanded={feedPanelOpen}
          className="pointer-events-auto inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 rounded-md bg-[#070B12]/88 hover:bg-slate-900 border border-slate-800/90 text-[10px] sm:text-[11px] text-slate-300 backdrop-blur-sm transition-colors max-w-full"
        >
          <Radio
            className={`w-3 h-3 shrink-0 ${
              connectedLiveCount > 0 || connectedScheduleCount > 0
                ? 'text-emerald-400'
                : 'text-amber-400'
            }`}
            aria-hidden="true"
          />
          <span className="font-mono-num truncate">
            {totalIndexedVehicles > 0
              ? `${connectedLiveCount} Live · ${connectedScheduleCount} GTFS · ${totalIndexedVehicles.toLocaleString('en-IN')} Buses`
              : `${liveCounts.operatorGps} Live GPS · ${liveCounts.riderConfirmed} Rider · ${liveCounts.scheduleEst} Schedule-Est.`}
          </span>
        </button>
      </footer>
    </main>
  );
}
