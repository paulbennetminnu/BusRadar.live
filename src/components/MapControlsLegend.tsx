import { useState } from 'react';
import { ChevronDown, ChevronUp, Compass, Map as MapIcon, Minus, Pause, Play, Plus, X } from 'lucide-react';
import { REGION_VIEWS } from '../data/corridors';
import type { CorridorRegion } from '../types/bus';

const ACTIVE_GTFS_HUBS = [
  { id: 'apsrtc', name: 'APSRTC (Andhra Pradesh)', tier: 'Live GPS', lat: 16.51, lng: 80.65, zoom: 7.5, color: '#10b981' },
  { id: 'bengaluru', name: 'BMTC (Bengaluru)', tier: 'Live GPS', lat: 12.97, lng: 77.6, zoom: 11.5, color: '#10b981' },
  { id: 'delhi', name: 'DTC / Cluster (Delhi)', tier: 'Live GPS', lat: 28.61, lng: 77.21, zoom: 11.25, color: '#10b981' },
  { id: 'tgsrtc', name: 'TGSRTC (Telangana)', tier: 'Live GPS', lat: 17.4, lng: 78.48, zoom: 7.75, color: '#10b981' },
  { id: 'mtc', name: 'MTC (Chennai)', tier: 'Live GPS', lat: 13.06, lng: 80.24, zoom: 11.5, color: '#10b981' },
  { id: 'mumbai', name: 'BEST (Mumbai)', tier: 'Live GPS', lat: 19.07, lng: 72.87, zoom: 11.5, color: '#10b981' },
  { id: 'amts', name: 'AMTS / BRTS (Ahmedabad)', tier: 'Live GPS', lat: 23.02, lng: 72.57, zoom: 11.5, color: '#10b981' },
  { id: 'tricity', name: 'CTU Tricity (Chandigarh)', tier: 'Live GPS', lat: 30.73, lng: 76.78, zoom: 11.75, color: '#10b981' },
  { id: 'hr', name: 'Haryana Roadways (HR)', tier: 'Live GPS', lat: 29.05, lng: 76.08, zoom: 7.75, color: '#10b981' },
  { id: 'osrtc', name: 'OSRTC (Odisha)', tier: 'Live GPS', lat: 20.3, lng: 85.82, zoom: 7.5, color: '#10b981' },
  { id: 'ksrtc', name: 'KSRTC (Karnataka)', tier: 'Schedule-Est.', lat: 13.5, lng: 76.3, zoom: 7.0, color: '#f59e0b' },
  { id: 'tnstc', name: 'TNSTC (Tamil Nadu)', tier: 'Schedule-Est.', lat: 11.1, lng: 78.65, zoom: 7.0, color: '#f59e0b' },
  { id: 'gsrtc', name: 'GSRTC (Gujarat)', tier: 'Schedule-Est.', lat: 22.3, lng: 71.8, zoom: 7.0, color: '#f59e0b' },
  { id: 'msrtc', name: 'MSRTC (Maharashtra)', tier: 'Schedule-Est.', lat: 19.2, lng: 75.5, zoom: 6.75, color: '#f59e0b' },
  { id: 'jksrtc', name: 'JKSRTC (Jammu & Kashmir)', tier: 'Schedule-Est.', lat: 33.2, lng: 75.1, zoom: 7.5, color: '#f59e0b' },
  { id: 'utc', name: 'UTC (Uttarakhand)', tier: 'Schedule-Est.', lat: 30.06, lng: 79.02, zoom: 7.5, color: '#f59e0b' },
  { id: 'rjrtc', name: 'RSRTC (Rajasthan)', tier: 'Schedule-Est.', lat: 26.8, lng: 74.2, zoom: 6.75, color: '#f59e0b' },
  { id: 'punbus', name: 'PUNBUS (Punjab)', tier: 'Schedule-Est.', lat: 31.14, lng: 75.34, zoom: 7.5, color: '#f59e0b' },
  { id: 'bsrtc', name: 'BSRTC (Bihar)', tier: 'Schedule-Est.', lat: 25.59, lng: 85.13, zoom: 7.25, color: '#f59e0b' },
  { id: 'wbtc', name: 'WBTC (West Bengal)', tier: 'Schedule-Est.', lat: 22.57, lng: 88.36, zoom: 7.5, color: '#f59e0b' },
  { id: 'astc', name: 'ASTC (Assam)', tier: 'Schedule-Est.', lat: 26.2, lng: 92.6, zoom: 7.25, color: '#f59e0b' },
  { id: 'apsts', name: 'APSTS (Arunachal Pradesh)', tier: 'Schedule-Est.', lat: 27.5, lng: 94.1, zoom: 7.25, color: '#f59e0b' },
  { id: 'jaipur', name: 'JCTSL (Jaipur)', tier: 'Schedule-Est.', lat: 26.91, lng: 75.79, zoom: 11.5, color: '#f59e0b' },
  { id: 'lucknow', name: 'LCTSL (Lucknow)', tier: 'Schedule-Est.', lat: 26.85, lng: 80.95, zoom: 11.5, color: '#f59e0b' },
  { id: 'indore', name: 'AICTSL (Indore)', tier: 'Schedule-Est.', lat: 22.72, lng: 75.86, zoom: 12, color: '#f59e0b' },
  { id: 'kochi', name: 'Kochi City Bus', tier: 'Schedule-Est.', lat: 9.93, lng: 76.27, zoom: 12, color: '#f59e0b' },
  { id: 'guwahati', name: 'ASTC City (Guwahati)', tier: 'Schedule-Est.', lat: 26.14, lng: 91.74, zoom: 12, color: '#f59e0b' },
  { id: 'hrtc', name: 'HRTC (Himachal Pradesh)', tier: 'Schedule-Est.', lat: 31.1, lng: 77.17, zoom: 8, color: '#f59e0b' },
  { id: 'goa', name: 'KTCL (Goa)', tier: 'Schedule-Est.', lat: 15.49, lng: 73.83, zoom: 9, color: '#f59e0b' },
  { id: 'pepsu', name: 'PRTC (Punjab)', tier: 'Schedule-Est.', lat: 30.34, lng: 76.38, zoom: 8, color: '#f59e0b' },
  { id: 'snt', name: 'SNT (Sikkim)', tier: 'Schedule-Est.', lat: 27.33, lng: 88.61, zoom: 9, color: '#f59e0b' },
  { id: 'manipur-mst', name: 'MST (Manipur)', tier: 'Schedule-Est.', lat: 24.82, lng: 93.94, zoom: 9, color: '#f59e0b' },
  { id: 'mizoram-mst', name: 'MST (Mizoram)', tier: 'Schedule-Est.', lat: 23.73, lng: 92.72, zoom: 9, color: '#f59e0b' },
  { id: 'srinagar', name: 'Srinagar Smart City', tier: 'Schedule-Est.', lat: 34.08, lng: 74.8, zoom: 12, color: '#f59e0b' },
  { id: 'bhopal', name: 'BCLL (Bhopal)', tier: 'Schedule-Est.', lat: 23.26, lng: 77.41, zoom: 12, color: '#f59e0b' },
  { id: 'nagpur', name: 'Aapli Bus (Nagpur)', tier: 'Schedule-Est.', lat: 21.15, lng: 79.09, zoom: 12, color: '#f59e0b' },
  { id: 'varanasi', name: 'VCTSL (Varanasi)', tier: 'Schedule-Est.', lat: 25.32, lng: 82.97, zoom: 12, color: '#f59e0b' },
  { id: 'patna', name: 'BSRTC City (Patna)', tier: 'Schedule-Est.', lat: 25.59, lng: 85.14, zoom: 12, color: '#f59e0b' },
] as const;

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
  const [networksOpen, setNetworksOpen] = useState(false);
  const [activeRegionTab, setActiveRegionTab] = useState<CorridorRegion | 'All'>('All');

  return (
    <div className="pointer-events-none fixed bottom-9 md:bottom-10 right-3 md:right-4 z-[460] flex flex-col items-end gap-2">
      {/* Expandable India_GTFS Network Jump List */}
      {networksOpen && (
        <div
          role="dialog"
          aria-label="Browse live GTFS networks"
          className="pointer-events-auto glass-panel rounded-xl w-[300px] sm:w-[330px] max-h-[340px] flex flex-col overflow-hidden"
        >
          <div className="px-3 py-2 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-semibold text-slate-100">
              Active GTFS Networks ({ACTIVE_GTFS_HUBS.length})
            </span>
            <button
              type="button"
              onClick={() => setNetworksOpen(false)}
              aria-label="Close network list"
              className="p-1 text-slate-400 hover:text-white rounded transition-colors"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto radar-scroll divide-y divide-slate-800/60">
            {ACTIVE_GTFS_HUBS.map((net) => (
              <button
                key={net.id}
                type="button"
                onClick={() => {
                  onFocusCorridor(net.lat, net.lng, net.zoom);
                  setNetworksOpen(false);
                }}
                className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-800/65 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: net.color }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium text-slate-100 truncate">{net.name}</span>
                </div>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                    net.tier === 'Live GPS'
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                  }`}
                >
                  {net.tier}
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
          onClick={() => setNetworksOpen((v) => !v)}
          aria-expanded={networksOpen}
          className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 ${
            networksOpen
              ? 'bg-sky-500 text-slate-950'
              : 'text-sky-300 hover:text-sky-200 hover:bg-slate-800/80'
          }`}
        >
          <MapIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>Networks</span>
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
                <span>Live GPS</span>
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
            aria-label={isPlaying ? 'Pause live radar updates' : 'Resume live radar updates'}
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
