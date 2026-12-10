import type { ListingStatus } from '@hanu/contracts';
import { StatusBadge, type StatusBadgeProps } from '@hanu/web-kit';

export interface ListingStatusBadgeProps {
  status: ListingStatus;
}

const LABELS = new Map<ListingStatus, [string, StatusBadgeProps['tone']]>([
  ['draft', ['Draft', 'neutral']],
  ['pending_review', ['Waiting for review', 'warning']],
  ['rejected', ['Not approved', 'danger']],
  ['live', ['Live', 'success']],
  ['expired', ['Expired', 'neutral']],
  ['paused', ['Paused', 'warning']],
  ['hidden', ['Hidden by staff', 'danger']],
  ['removed', ['Removed', 'danger']],
]);

export function ListingStatusBadge({ status }: ListingStatusBadgeProps) {
  const [label, tone] = LABELS.get(status) ?? [status, 'neutral'];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
