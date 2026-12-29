import { useState } from 'react';
import { ChevronDown, ChevronUp, Compass, Map, Minus, Pause, Play, Plus, X } from 'lucide-react';
import { REGION_VIEWS } from '../data/corridors';
import type { CorridorRegion } from '../types/bus';
import { COMPUTED_CORRIDORS } from '../utils/simulation';

interface MapControlsLegendProps {
  isPlaying: boolean;
  onTogglePlay: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetIndia: () => void;
  onFocusCorridor: (lat: number, lng: number, zoom: number) => void;
}

export function MapControlsLegend({
  isPlaying,
  onTogglePlay,
  onZoomIn,
  onZoomOut,
  onResetIndia,
  onFocusCorridor,
}: MapControlsLegendProps) {
  const [legendExpanded, setLegendExpanded] = useState(true);
  const [corridorsOpen, setCorridorsOpen] = useState(false);
  const [activeRegionTab, setActiveRegionTab] = useState<CorridorRegion | 'All'>('All');

  const listedCorridors =
    activeRegionTab === 'All'
      ? COMPUTED_CORRIDORS
      : COMPUTED_CORRIDORS.filter((c) => c.region === activeRegionTab);

  return (
    <div className="pointer-events-none fixed bottom-9 md:bottom-10 right-3 md:right-4 z-[460] flex flex-col items-end gap-2">
      {/* Expandable 16-corridor nationwide browser popover */}
      {corridorsOpen && (
        <div
          role="dialog"
          aria-label="Browse all India corridors"
          className="pointer-events-auto glass-panel rounded-xl w-[300px] sm:w-[340px] max-h-[340px] flex flex-col overflow-hidden"
        >
          <div className="px-3 py-2 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-semibold text-slate-100">
              All India Corridors ({COMPUTED_CORRIDORS.length})
            </span>
            <button
              type="button"
              onClick={() => setCorridorsOpen(false)}
              aria-label="Close corridor list"
              className="p-1 text-slate-400 hover:text-white rounded transition-colors"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto radar-scroll divide-y divide-slate-800/60">
            {listedCorridors.map((corridor) => (
              <button
                key={corridor.id}
                type="button"
                onClick={() => {
                  onFocusCorridor(corridor.focusCenter[0], corridor.focusCenter[1], corridor.focusZoom);
                  setCorridorsOpen(false);
                }}
                className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-800/65 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: corridor.color }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-100 truncate">{corridor.name}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {corridor.highway} · {corridor.region}
                    </div>
                  </div>
                </div>
                <span className="font-mono-num text-[10px] text-slate-400 shrink-0">
                  {Math.round(corridor.totalKm)}km
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Compact Pan-India Region Jump Bar */}
      <div className="pointer-events-auto hidden sm:flex glass-panel rounded-xl p-1 items-center gap-0.5">
        {REGION_VIEWS.map((rv) => (
          <button
            key={rv.id}
            type="button"
            onClick={() => {
              setActiveRegionTab(rv.id);
              onFocusCorridor(rv.center[0], rv.center[1], rv.zoom);
            }}
            className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeRegionTab === rv.id
                ? 'bg-slate-100 text-slate-950'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
            }`}
          >
            {rv.label}
          </button>
        ))}
        <span className="w-px h-4 bg-slate-700/80 mx-0.5" aria-hidden="true" />
        <button
          type="button"
          onClick={() => setCorridorsOpen((v) => !v)}
          aria-expanded={corridorsOpen}
          className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 ${
            corridorsOpen
              ? 'bg-sky-500 text-slate-950'
              : 'text-sky-300 hover:text-sky-200 hover:bg-slate-800/80'
          }`}
        >
          <Map className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>Corridors</span>
        </button>
      </div>

      {/* Bottom row: Legend + Map Controls */}
      <div className="flex items-end gap-2">
        <div className="pointer-events-auto glass-panel rounded-xl overflow-hidden text-xs hidden sm:block">
          <button
            type="button"
            onClick={() => setLegendExpanded((v) => !v)}
            aria-expanded={legendExpanded}
            className="w-full px-3 py-1.5 flex items-center justify-between gap-4 text-[11px] font-semibold text-slate-200 hover:bg-slate-800/50 transition-colors"
          >
            <span>Signal Legend</span>
            {legendExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
          </button>
          {legendExpanded && (
            <div className="px-3 pb-2.5 pt-1 space-y-1.5 text-[11px] text-slate-300 border-t border-slate-800/70">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                <span>Operator GPS</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shrink-0" aria-hidden="true" />
                <span>Rider-Confirmed</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
                <span>Schedule-Estimated</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full border-2 border-rose-500 shrink-0" aria-hidden="true" />
                <span>Sponsored livery</span>
              </div>
              <div className="pt-1.5 mt-1.5 border-t border-slate-800/80 space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-3 rounded-[3px] bg-slate-200 shrink-0" aria-hidden="true" />
                  <span>Intercity coach</span>
                </div>
                <div className="flex items-center gap-2">
                  <svg className="w-2.5 h-3.5 shrink-0" viewBox="0 0 12 16" aria-hidden="true">
                    <rect x="2" y="1" width="8" height="14" rx="2.2" fill="#22d3ee" />
                    <rect x="3.2" y="2.6" width="5.6" height="2.4" rx="0.7" fill="#0b1120" />
                    <circle cx="6" cy="9.2" r="1.4" fill="#f59e0b" />
                  </svg>
                  <span>City bus (zoom in)</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Play/Pause + Zoom + Reset */}
        <div className="pointer-events-auto glass-panel rounded-xl p-1 flex flex-col items-center gap-0.5">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause live radar simulation' : 'Resume live radar simulation'}
            aria-pressed={!isPlaying}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-200 hover:text-white hover:bg-slate-800/80 transition-colors"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4 text-sky-400" aria-hidden="true" />
            )}
          </button>
          <span className="w-6 h-px bg-slate-800" aria-hidden="true" />
          <button
            type="button"
            onClick={onZoomIn}
            aria-label="Zoom in"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-200 hover:text-white hover:bg-slate-800/80 transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onZoomOut}
            aria-label="Zoom out"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-200 hover:text-white hover:bg-slate-800/80 transition-colors"
          >
            <Minus className="w-4 h-4" aria-hidden="true" />
          </button>
          <span className="w-6 h-px bg-slate-800" aria-hidden="true" />
          <button
            type="button"
            onClick={() => {
              setActiveRegionTab('All');
              onResetIndia();
            }}
            aria-label="Reset map view to India"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-200 hover:text-sky-300 hover:bg-slate-800/80 transition-colors"
          >
            <Compass className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
