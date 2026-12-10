export interface Category {
  id: string;
  kind: 'property' | 'directory';
  urlPrefix: string;
  name: string;
  purpose: string | null;
  propertyKind: string | null;
  accountType: string | null;
  isActive: boolean;
  sort: number;
}

export interface Faq {
  question: string;
  answer: string;
}

export interface SeoPage {
  id: string;
  categoryId: string;
  locationId: string;
  path: string;
  enabled: boolean;
  metaTitle: string | null;
  metaDescription: string | null;
  h1: string | null;
  intro: string | null;
  content: string | null;
  faqs: Faq[];
  updatedAt: string;
}

/** What a category's pages list: "sale · flat" or "agent". */
export function targetOf(c: Category): string {
  return c.kind === 'property'
    ? `${c.purpose ?? ''} · ${c.propertyKind ?? ''}`
    : `${c.accountType ?? ''} directory`;
}
