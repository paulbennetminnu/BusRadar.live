import type { OsmPoi, PoiCategory } from '../types/surroundings';
import { getPoiBadgeVisual, type PoiBadgeVisual } from './appleMapStyle';

const SVG_ICONS: Record<PoiBadgeVisual['symbol'], string> = {
  bus: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6v6"/><path d="M16 6v6"/><path d="M2 12h20"/><path d="M4 18h16"/><rect x="4" y="3" width="16" height="16" rx="2"/><circle cx="8" cy="20" r="1"/><circle cx="16" cy="20" r="1"/></svg>',
  utensils:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>',
  bag: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>',
  cap: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>',
  cross:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  parking:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/></svg>',
  bank: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 10 9-6 9 6"/><path d="M4 10h16M6 10v8M10 10v8M14 10v8M18 10v8M3 18h18"/></svg>',
  fuel: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 22h12"/><path d="M4 9h10"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0V9.83a2 2 0 0 0-.59-1.42L18 5"/></svg>',
  temple:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 10h16z"/><path d="M6 10v10M18 10v10M10 20v-5a2 2 0 0 1 4 0v5M4 20h16"/></svg>',
  tree: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22v-6"/><path d="M12 2 5 11h4l-3 5h12l-3-5h4z"/></svg>',
  pin: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="5"/></svg>',
};

function inferCategory(poi: OsmPoi): PoiCategory {
  if (poi.category) return poi.category;
  if (poi.kind === 'bus_stop') return 'bus_stop';
  return 'landmark';
}

export function createApplePoiElement(poi: OsmPoi): HTMLDivElement {
  const category = inferCategory(poi);
  const visual = getPoiBadgeVisual(category);

  const root = document.createElement('div');
  root.className = 'apple-poi-marker';
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', poi.name);
  root.title = poi.name;

  const circle = document.createElement('div');
  circle.className = 'apple-poi-circle';
  circle.style.backgroundColor = visual.bg;
  circle.style.borderColor = visual.ring;
  circle.innerHTML = SVG_ICONS[visual.symbol];

  const label = document.createElement('span');
  label.className = 'apple-poi-label';
  label.style.color = visual.textColor;
  label.textContent = poi.name;

  root.appendChild(circle);
  root.appendChild(label);
  return root;
}

export function createAppleBusMarkerElements(options: {
  label: string;
  accentColor: string;
}): {
  root: HTMLDivElement;
  puck: HTMLDivElement;
  pill: HTMLDivElement;
} {
  const root = document.createElement('div');
  root.className = 'apple-bus-marker';

  const pill = document.createElement('div');
  pill.className = 'apple-bus-pill';
  pill.style.backgroundColor = options.accentColor;
  pill.textContent = options.label;

  const puck = document.createElement('div');
  puck.className = 'apple-bus-puck';
  puck.style.backgroundColor = options.accentColor;
  puck.innerHTML =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="#ffffff" aria-hidden="true"><path d="M12 2 20 20l-8-4-8 4L12 2z"/></svg>';

  root.appendChild(pill);
  root.appendChild(puck);
  return { root, puck, pill };
}
