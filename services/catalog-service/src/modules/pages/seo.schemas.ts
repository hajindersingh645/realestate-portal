import { Type, type Static } from 'typebox';

const Uuid = Type.String({ format: 'uuid' });
const Text = (maxLength: number) => Type.Union([Type.String({ maxLength }), Type.Null()]);

export const SaveSeoPageBody = Type.Object(
  {
    categoryId: Uuid,
    /** A city or a locality. */
    locationId: Uuid,
    enabled: Type.Boolean(),
    metaTitle: Text(70),
    metaDescription: Text(160),
    h1: Text(120),
    intro: Text(1000),
    /** HTML; sanitised before it is stored, and at most 20 000 characters after that. */
    content: Text(40_000),
    faqs: Type.Array(
      Type.Object(
        {
          question: Type.String({ minLength: 1, maxLength: 200 }),
          answer: Type.String({ minLength: 1, maxLength: 1000 }),
        },
        { additionalProperties: false },
      ),
      { maxItems: 20 },
    ),
  },
  { additionalProperties: false },
);
export type SaveSeoPageInput = Static<typeof SaveSeoPageBody>;

export const SeoPageAdminView = Type.Object({
  id: Type.String(),
  categoryId: Type.String(),
  locationId: Type.String(),
  /** The page's current path, computed from the category and location slugs. */
  path: Type.String(),
  enabled: Type.Boolean(),
  metaTitle: Type.Union([Type.String(), Type.Null()]),
  metaDescription: Type.Union([Type.String(), Type.Null()]),
  h1: Type.Union([Type.String(), Type.Null()]),
  intro: Type.Union([Type.String(), Type.Null()]),
  content: Type.Union([Type.String(), Type.Null()]),
  faqs: Type.Array(Type.Object({ question: Type.String(), answer: Type.String() })),
  updatedAt: Type.String(),
});
export type SeoPageAdminViewType = Static<typeof SeoPageAdminView>;

export const SeoPageList = Type.Object({ data: Type.Array(SeoPageAdminView) });

/** Both optional; `cityId` matches the city's page and its localities' pages. */
export const ListSeoPagesQuery = Type.Object({
  categoryId: Type.Optional(Uuid),
  cityId: Type.Optional(Uuid),
});

export const SeoPageParams = Type.Object({ id: Uuid });
