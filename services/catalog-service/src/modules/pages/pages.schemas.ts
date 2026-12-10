import { Type, type Static } from 'typebox';

const Slug = Type.String({ pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', maxLength: 120 });
const Nullable = <T extends ReturnType<typeof Type.String>>(schema: T) =>
  Type.Union([schema, Type.Null()]);

export const ResolveQuery = Type.Object({
  path: Type.String({ minLength: 1, maxLength: 300 }),
});

export const FaqView = Type.Object({ question: Type.String(), answer: Type.String() });

export const SeoView = Type.Object({
  metaTitle: Nullable(Type.String()),
  metaDescription: Nullable(Type.String()),
  h1: Nullable(Type.String()),
  intro: Nullable(Type.String()),
  /** HTML, sanitised when staff saved it. */
  content: Nullable(Type.String()),
  faqs: Type.Array(FaqView),
});

const Place = Type.Object({ id: Type.String(), name: Type.String(), slug: Slug });

export const PageView = Type.Object({
  type: Type.Literal('page'),
  path: Type.String(),
  category: Type.Object({
    id: Type.String(),
    kind: Type.String({ enum: ['property', 'directory'] }),
    urlPrefix: Slug,
    name: Type.String(),
    purpose: Nullable(Type.String()),
    propertyKind: Nullable(Type.String()),
    accountType: Nullable(Type.String()),
  }),
  city: Place,
  locality: Type.Union([Place, Type.Null()]),
  /** null: no staff override, the front end uses its template. */
  seo: Type.Union([SeoView, Type.Null()]),
});

export const RedirectView = Type.Object({ type: Type.Literal('redirect'), to: Type.String() });

export const Resolution = Type.Union([PageView, RedirectView]);

export type PageViewType = Static<typeof PageView>;
export type ResolutionType = Static<typeof Resolution>;
