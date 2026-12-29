import { Compass, LocateFixed, Navigation, X } from 'lucide-react';
import { DEMO_CITIES } from '../data/corridors';
import type { NearbyBusMatch, NearbyCityOption } from '../types/bus';
import { formatEtaMinutes } from '../utils/geo';
import { SourceBadge } from './SourceBadge';

interface NearbyRadarPanelProps {
  activeLabel: string;
  selectedCityId: string | null;
  radiusKm: number;
  geoError: string | null;
  geoLoading: boolean;
  matches: NearbyBusMatch[];
  onSelectCity: (city: NearbyCityOption) => void;
  onUseGeolocation: () => void;
  onRadiusChange: (km: number) => void;
  onSelectBus: (busId: string) => void;
  onClose: () => void;
}

const RADIUS_OPTIONS = [100, 200, 350];

export function NearbyRadarPanel({
  activeLabel,
  selectedCityId,
  radiusKm,
  geoError,
  geoLoading,
  matches,
  onSelectCity,
  onUseGeolocation,
  onRadiusChange,
  onSelectBus,
  onClose,
}: NearbyRadarPanelProps) {
  return (
    <aside
      aria-label="Nearby bus radar"
      className="drawer-enter glass-panel fixed z-[540] bottom-0 left-0 right-0 max-h-[68vh] rounded-t-2xl md:top-[124px] md:bottom-12 md:left-4 md:right-auto md:w-[348px] md:max-h-none md:rounded-2xl flex flex-col overflow-hidden"
    >
      <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0">
        <span className="w-10 h-1 rounded-full bg-slate-600/80" aria-hidden="true" />
      </div>

      {/* Header */}
      <div className="px-4 pt-2 md:pt-3.5 pb-3 border-b border-slate-800/80 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Compass className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-50 truncate">
              Nearby Radar · {activeLabel}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close nearby radar"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800/70 transition-colors min-w-[36px] min-h-[36px] flex items-center justify-center"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Geolocation + radius controls */}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onUseGeolocation}
            disabled={geoLoading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 border border-sky-400/35 transition-colors whitespace-nowrap shrink-0"
          >
            <LocateFixed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{geoLoading ? 'Locating…' : 'Use my location'}</span>
          </button>

          <div className="flex items-center gap-0.5 p-0.5 bg-slate-900/80 rounded-lg border border-slate-800 shrink-0">
            {RADIUS_OPTIONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onRadiusChange(r)}
                aria-pressed={radiusKm === r}
                className={`px-2 py-1 text-[11px] font-mono-num rounded-md transition-colors ${
                  radiusKm === r
                    ? 'bg-slate-100 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {r}km
              </button>
            ))}
          </div>
        </div>

        {geoError && (
          <p className="text-[11px] text-amber-300 mt-2 leading-snug">{geoError}</p>
        )}

        {/* Demo city selector */}
        <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto radar-scroll pb-0.5">
          {DEMO_CITIES.map((city) => {
            const active = selectedCityId === city.id;
            return (
              <button
                key={city.id}
                type="button"
                onClick={() => onSelectCity(city)}
                aria-pressed={active}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-900/70 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-800'
                }`}
              >
                {city.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Closest passing buses list */}
      <div className="flex-1 overflow-y-auto radar-scroll divide-y divide-slate-800/70">
        {matches.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-sm text-slate-300 font-medium">No buses within {radiusKm} km</p>
            <p className="text-xs text-slate-400 mt-1">
              Expand the radar radius or pick another major city above.
            </p>
          </div>
        ) : (
          matches.map((m) => (
            <button
              key={m.bus.id}
              type="button"
              onClick={() => onSelectBus(m.bus.id)}
              className="w-full px-4 py-3 text-left hover:bg-slate-800/55 transition-colors flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono-num text-xs font-semibold text-slate-50">
                    {m.bus.serviceNumber}
                  </span>
                  <span className="text-xs text-slate-400 truncate">
                    {m.bus.operatorName}
                  </span>
                </div>
                <SourceBadge source={m.bus.dataSource} compact />
              </div>

              <div className="text-xs text-slate-300 truncate">
                {m.originName} → {m.destinationName}
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] font-mono-num text-slate-400">
                <div className="flex items-center gap-2">
                  <span className="text-sky-300 font-semibold">
                    {m.distanceKm.toFixed(1)} km {m.cardinalDirection}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-slate-200">
                    <Navigation
                      className="w-2.5 h-2.5 text-slate-400"
                      style={{ transform: `rotate(${m.bus.headingDeg}deg)` }}
                      aria-hidden="true"
                    />
                    {m.bus.speedKmh} km/h {m.busHeadingCardinal}
                  </span>
                </div>
                <span className="text-slate-200 font-medium">
                  ETA {formatEtaMinutes(m.etaMinutes)}
                </span>
              </div>
            </button>
          ))
        )}
      </div>
    </aside>
  );
}
