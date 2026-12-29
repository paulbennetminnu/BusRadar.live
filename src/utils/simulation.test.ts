import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bearingDeg,
  computeCumulativeKm,
  degToCardinal,
  formatEtaMinutes,
  haversineKm,
  interpolateAlongPolyline,
} from './geo';
import {
  CITY_SPONSOR_BASE_BID,
  CORRIDOR_BY_ID,
  DEFAULT_SPONSOR_BASE_BID,
  INTERCITY_SPONSOR_BASE_BID,
  advanceBusPosition,
  applyRiderCheckIn,
  applySponsorLivery,
  buildStopTimeline,
  computeCityClusters,
  createCityFleet,
  createCombinedFleet,
  createInitialFleet,
  filterBuses,
  findNearbyBuses,
  getMinimumNextBid,
  getSponsorBaseBid,
  mergeLiveFeedData,
} from './simulation';

test('haversineKm matches known Eluru–Vijayawada distance (~52 km straight-line)', () => {
  const eluru = { lat: 16.7107, lng: 81.0952 };
  const vijayawada = { lat: 16.5062, lng: 80.648 };
  const d = haversineKm(eluru, vijayawada);
  assert.ok(d > 48 && d < 58, `Expected ~53 km, got ${d}`);
});

test('bearingDeg and degToCardinal report cardinal headings accurately', () => {
  assert.equal(degToCardinal(bearingDeg({ lat: 16.0, lng: 80.0 }, { lat: 17.0, lng: 80.0 })), 'N');
  assert.equal(degToCardinal(bearingDeg({ lat: 16.0, lng: 80.0 }, { lat: 16.0, lng: 81.0 })), 'E');
  assert.equal(degToCardinal(bearingDeg({ lat: 17.0, lng: 80.0 }, { lat: 16.0, lng: 80.0 })), 'S');
  assert.equal(degToCardinal(bearingDeg({ lat: 16.0, lng: 81.0 }, { lat: 16.0, lng: 80.0 })), 'W');
});

test('interpolateAlongPolyline reverses heading for reverse direction', () => {
  const pts: [number, number][] = [
    [16.5, 80.5],
    [16.5, 81.5],
  ];
  const cum = computeCumulativeKm(pts);
  const fwd = interpolateAlongPolyline(pts, cum, cum[1] / 2, 1);
  const rev = interpolateAlongPolyline(pts, cum, cum[1] / 2, -1);
  assert.equal(degToCardinal(fwd.headingDeg), 'E');
  assert.equal(degToCardinal(rev.headingDeg), 'W');
  assert.ok(Math.abs(fwd.position.lng - 81.0) < 0.01);
});

test('createInitialFleet seeds honest baseline nationwide buses across all 6 regions', () => {
  const fleet = createInitialFleet();
  assert.equal(fleet.length, 119);

  const regions = new Set(fleet.map((b) => b.region));
  for (const r of ['South', 'West', 'North', 'Central', 'East', 'Northeast']) {
    assert.ok(regions.has(r as never), `Missing buses in region ${r}`);
  }

  // Without live GPS feed or rider check-ins, buses start honestly as schedule_estimated with zero fake sponsors
  assert.ok(fleet.every((b) => b.dataSource === 'schedule_estimated'));
  assert.ok(fleet.every((b) => b.sponsor === null));
});

test('createCityFleet covers all 18 major Indian cities across all 6 regions (271 city buses)', () => {
  const cityFleet = createCityFleet();
  assert.equal(cityFleet.length, 271);

  const clusters = computeCityClusters(cityFleet);
  assert.equal(clusters.length, 18);

  const regions = new Set(cityFleet.map((b) => b.region));
  for (const r of ['South', 'West', 'North', 'Central', 'East', 'Northeast']) {
    assert.ok(regions.has(r as never), `Missing city buses in region ${r}`);
  }

  const byId = Object.fromEntries(clusters.map((c) => [c.id, c.count]));
  assert.equal(byId.delhi, 25);
  assert.equal(byId.mumbai, 20);
  assert.equal(byId.kolkata, 20);
  assert.equal(byId.bengaluru, 22);
  assert.equal(byId.pune, 18);
  assert.equal(byId.ahmedabad, 16);
  assert.equal(byId.chennai, 16);
  assert.equal(byId.jaipur, 14);
  assert.equal(byId.lucknow, 14);
  assert.equal(byId.hyderabad, 14);
  assert.equal(byId.kochi, 12);
  assert.equal(byId.chandigarh, 12);
  assert.equal(byId.surat, 12);
  assert.equal(byId.indore, 12);
  assert.equal(byId.nagpur, 12);
  assert.equal(byId.bhubaneswar, 12);
  assert.equal(byId.guwahati, 10);
  assert.equal(byId.vijayawada, 10);
});

test('mergeLiveFeedData injects real GTFS-RT GPS vehicles, rider check-ins, and sponsorships', () => {
  const base = createCombinedFleet();
  const sampleId = base[0].id;
  const merged = mergeLiveFeedData(base, {
    serverTime: Date.now(),
    feeds: [],
    liveVehicles: [
      {
        id: 'live-delhi-otd-DL1PC9999',
        serviceKind: 'city',
        serviceNumber: 'DTC 534',
        operatorCode: 'DTC',
        operatorName: 'Delhi OTD',
        busClass: 'Live GTFS-RT',
        cityId: 'delhi',
        cityName: 'Delhi',
        corridorId: 'delhi-live-otd',
        corridorLabel: 'Delhi Live GTFS-RT Network',
        highway: 'Delhi City',
        region: 'North',
        lat: 28.6139,
        lng: 77.209,
        speedKmh: 34,
        headingDeg: 180,
        timestamp: Date.now(),
        sourceFeed: 'delhi-otd',
      },
    ],
    checkIns: {
      [sampleId]: {
        count: 3,
        lastReportedAt: Date.now(),
        lat: 16.6,
        lng: 80.9,
        speedKmh: 76,
      },
    },
    sponsorships: {
      [sampleId]: {
        brandName: 'Metro Chai',
        tagline: 'Hot masala chai',
        color: '#22d3ee',
        appliedAt: Date.now(),
        bidAmount: 3000,
      },
    },
  });

  const liveBus = merged.find((b) => b.id === 'live-delhi-otd-DL1PC9999');
  assert.ok(liveBus);
  assert.equal(liveBus.dataSource, 'operator_gps');
  assert.equal(liveBus.position.lat, 28.6139);

  const checked = merged.find((b) => b.id === sampleId);
  assert.ok(checked);
  assert.equal(checked.dataSource, 'rider_confirmed');
  assert.equal(checked.checkInCount, 3);
  assert.equal(checked.sponsor?.brandName, 'Metro Chai');
});

test('advanceBusPosition moves buses along polyline and reverses at terminal hub', () => {
  const fleet = createInitialFleet();
  const sample = { ...fleet[0], direction: 1 as const, distanceKm: 5, speedKmh: 80 };
  const moved = advanceBusPosition(sample, 10, 10);
  assert.ok(moved.distanceKm > sample.distanceKm);

  const corridor = CORRIDOR_BY_ID[sample.corridorId];
  const nearEnd = { ...sample, distanceKm: corridor.totalKm - 0.5, direction: 1 as const };
  const bounced = advanceBusPosition(nearEnd, 20, 10);
  assert.equal(bounced.direction, -1);
  assert.ok(bounced.distanceKm <= corridor.totalKm);
});

test('filterBuses supports corridor search, city search, and modeFilter', () => {
  const combined = createCombinedFleet();
  assert.equal(combined.length, 390);

  const kolkata = filterBuses(combined, 'all', 'Kolkata', 'city');
  assert.equal(kolkata.length, 20);
  assert.ok(kolkata.every((b) => b.cityId === 'kolkata'));

  const guwahati = filterBuses(combined, 'all', 'Guwahati', 'city');
  assert.equal(guwahati.length, 10);

  const eluruVja = filterBuses(combined, 'all', 'Eluru–Vijayawada', 'intercity');
  assert.ok(eluruVja.length > 0);
  assert.ok(eluruVja.every((b) => b.corridorId === 'nh16-east'));

  const bmtc = filterBuses(combined, 'all', 'BMTC 500D', 'city');
  assert.ok(bmtc.length > 0);
  assert.ok(bmtc.every((b) => b.serviceNumber === 'BMTC 500D'));
});

test('applyRiderCheckIn upgrades schedule_estimated bus to rider_confirmed', () => {
  const fleet = createInitialFleet();
  const est = fleet[0];
  const checkedIn = applyRiderCheckIn(est);
  assert.equal(checkedIn.dataSource, 'rider_confirmed');
  assert.equal(checkedIn.userCheckedIn, true);
  assert.equal(checkedIn.checkInCount, 1);
  assert.ok(checkedIn.reliability.score >= est.reliability.score);
  assert.ok(checkedIn.reliability.verificationPct > est.reliability.verificationPct);

  const second = applyRiderCheckIn(checkedIn);
  assert.equal(second.checkInCount, checkedIn.checkInCount);
});

test('applySponsorLivery and Outbid bid math work cleanly for intercity (₹500) and city (₹100) buses', () => {
  const intercityFleet = createInitialFleet();
  const cityFleet = createCityFleet();
  const intercityBus = intercityFleet[0];
  const cityBus = cityFleet[0];

  assert.equal(INTERCITY_SPONSOR_BASE_BID, 500);
  assert.equal(CITY_SPONSOR_BASE_BID, 100);
  assert.equal(DEFAULT_SPONSOR_BASE_BID, 500);
  assert.equal(getSponsorBaseBid(intercityBus), 500);
  assert.equal(getSponsorBaseBid(cityBus), 100);
  assert.equal(getMinimumNextBid(intercityBus), 500);
  assert.equal(getMinimumNextBid(cityBus), 100);

  const cityWrapped = applySponsorLivery(cityBus, {
    brandName: 'Metro Chai',
    tagline: 'Hot filter coffee at every stop',
    color: '#06b6d4',
    bidAmount: 100,
  });
  assert.equal(getMinimumNextBid(cityWrapped), 600);

  const wrapped = applySponsorLivery(intercityBus, {
    brandName: 'Coastal Chai',
    tagline: 'Hot masala chai along NH-16',
    color: '#22d3ee',
    bidAmount: 500,
  });
  assert.equal(wrapped.sponsor?.brandName, 'Coastal Chai');
  assert.equal(getMinimumNextBid(wrapped), 1000);
  assert.ok(wrapped.liveryUpdatedAt);

  const outbid = applySponsorLivery(wrapped, {
    brandName: 'Deccan Brew',
    tagline: 'Fresh brew on NH-16',
    color: '#f59e0b',
    bidAmount: 3000,
  });
  assert.equal(getMinimumNextBid(outbid), 3500);

  const cleared = applySponsorLivery(wrapped, null);
  assert.equal(cleared.sponsor, null);
  assert.equal(getMinimumNextBid(cleared), 500);
});

test('findNearbyBuses and buildStopTimeline return sorted ETA results', () => {
  const fleet = createInitialFleet();
  const nearby = findNearbyBuses(fleet, { lat: 16.7107, lng: 81.0952 }, 250, 8);
  assert.ok(nearby.length > 0);
  for (let i = 1; i < nearby.length; i++) {
    assert.ok(nearby[i].distanceKm >= nearby[i - 1].distanceKm);
  }

  const timeline = buildStopTimeline(fleet[0]);
  assert.ok(timeline.length >= 4);
  assert.ok(formatEtaMinutes(12).includes('min'));
  assert.equal(formatEtaMinutes(0.5), 'Due now');
});

import { checkBusOnWay, getCityRouteBadge, parseOriginDestQuery } from './simulation';

test('parseOriginDestQuery and checkBusOnWay filter only buses on the way in the requested direction', () => {
  const od1 = parseOriginDestQuery('vijayawada to eluru');
  assert.deepEqual(od1, { origin: 'vijayawada', destination: 'eluru' });

  const od2 = parseOriginDestQuery('vja -> vizag');
  assert.deepEqual(od2, { origin: 'vijayawada', destination: 'visakhapatnam' });

  const fleet = createInitialFleet();
  const nh16 = fleet.filter((b) => b.corridorId === 'nh16-east');
  assert.ok(nh16.length >= 6);

  // nh16-east goes Visakhapatnam -> Eluru -> Vijayawada -> Chennai (direction = 1)
  // So Vijayawada -> Eluru must match ONLY direction = -1 buses that haven't passed Eluru yet!
  const vjaToEluru = filterBuses(nh16, 'all', 'vijayawada to eluru', 'intercity');
  assert.ok(vjaToEluru.length > 0, 'Expected buses heading from Vijayawada to Eluru');
  assert.ok(vjaToEluru.every((b) => b.direction === -1));

  // Verify a bus going Vijayawada -> Eluru that already passed Eluru is excluded
  const revBus = vjaToEluru[0];
  const pastEluru = { ...revBus, distanceKm: 5 }; // near Visakhapatnam, past Eluru
  assert.equal(checkBusOnWay(pastEluru, 'vijayawada', 'eluru').matches, false);
});

test('getCityRouteBadge highlights city bus numbers like 222 and 500D', () => {
  const cityFleet = createCityFleet();
  const vja222 = cityFleet.find((b) => b.corridorId === 'vja-222');
  assert.ok(vja222);
  assert.equal(getCityRouteBadge(vja222), '222');

  const bmtc500d = cityFleet.find((b) => b.serviceNumber === 'BMTC 500D');
  assert.ok(bmtc500d);
  assert.equal(getCityRouteBadge(bmtc500d), '500D');
});

test('computeCityClusters uses stableLiveCityCounts so counts stay constant while zooming', () => {
  const cityFleet = createCityFleet();
  const clusters = computeCityClusters(cityFleet, { delhi: 5431, vijayawada: 210 });
  const delhi = clusters.find((c) => c.id === 'delhi');
  const vja = clusters.find((c) => c.id === 'vijayawada');
  assert.equal(delhi?.count, 25 + 5431);
  assert.equal(vja?.count, 10 + 210);
});
