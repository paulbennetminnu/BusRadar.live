import { Clock, Satellite, UserCheck } from 'lucide-react';
import { DATA_SOURCE_META } from '../data/corridors';
import type { DataSource } from '../types/bus';

interface SourceBadgeProps {
  source: DataSource;
  compact?: boolean;
}

export function SourceBadge({ source, compact = false }: SourceBadgeProps) {
  const meta = DATA_SOURCE_META[source];

  const Icon =
    source === 'operator_gps'
      ? Satellite
      : source === 'rider_confirmed'
        ? UserCheck
        : Clock;

  return (
    <span
      className={`inline-flex items-center gap-1.5 border rounded-md font-medium whitespace-nowrap shrink-0 ${meta.bgClass} ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-1 text-xs'
      }`}
    >
      <Icon className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} aria-hidden="true" />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}
