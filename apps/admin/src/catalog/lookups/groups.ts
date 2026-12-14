import type { LookupGroup } from '@hanu/contracts';

export const GROUP_LABELS = new Map<LookupGroup, string>([
  ['bhk', 'BHK'],
  ['lost_reason', 'Lost lead reason'],
  ['building_type', 'Building type'],
  ['plot_size', 'Plot size'],
  ['furnishing', 'Furnishing'],
  ['facing', 'Facing'],
  ['possession', 'Possession'],
  ['timeline', 'Timeline'],
  ['amenity', 'Amenities'],
  ['specialisation', 'Specialisations'],
  ['area_unit', 'Area units'],
  ['dispute_reason', 'Dispute reason'],
  ['dispute_action', 'Dispute investigation step'],
  ['dispute_outcome', 'Dispute outcome'],
]);
