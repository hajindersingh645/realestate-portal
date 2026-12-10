import { ACCOUNT_TYPES, LISTING_PURPOSES, PROPERTY_KINDS } from '@hanu/contracts';
import { Type, type Static } from 'typebox';

const Prefix = Type.String({ minLength: 2, maxLength: 60, pattern: '^[a-z0-9]+(-[a-z0-9]+)*$' });
const Name = Type.String({ minLength: 1, maxLength: 100 });
const Sort = Type.Integer({ minimum: 0, maximum: 10_000 });

export const CategoryView = Type.Object({
  id: Type.String(),
  kind: Type.String({ enum: ['property', 'directory'] }),
  urlPrefix: Type.String(),
  name: Type.String(),
  purpose: Type.Union([Type.String(), Type.Null()]),
  propertyKind: Type.Union([Type.String(), Type.Null()]),
  accountType: Type.Union([Type.String(), Type.Null()]),
  isActive: Type.Boolean(),
  sort: Type.Integer(),
});
export type CategoryViewType = Static<typeof CategoryView>;

export const CategoryList = Type.Object({ data: Type.Array(CategoryView) });

/** A property category needs `purpose` and `propertyKind`; a directory one `accountType` (checked by the database). */
export const CreateCategoryBody = Type.Object(
  {
    kind: Type.String({ enum: ['property', 'directory'] }),
    urlPrefix: Prefix,
    name: Name,
    purpose: Type.Optional(Type.String({ enum: [...LISTING_PURPOSES] })),
    propertyKind: Type.Optional(Type.String({ enum: [...PROPERTY_KINDS] })),
    accountType: Type.Optional(Type.String({ enum: [...ACCOUNT_TYPES] })),
    sort: Type.Optional(Sort),
  },
  { additionalProperties: false },
);
export type CreateCategoryInput = Static<typeof CreateCategoryBody>;

/** The target (kind, purpose, property kind, account type) never changes: make a new category. */
export const UpdateCategoryBody = Type.Object(
  {
    urlPrefix: Type.Optional(Prefix),
    name: Type.Optional(Name),
    isActive: Type.Optional(Type.Boolean()),
    sort: Type.Optional(Sort),
  },
  {
    additionalProperties: false,
    anyOf: [
      { required: ['urlPrefix'] },
      { required: ['name'] },
      { required: ['isActive'] },
      { required: ['sort'] },
    ],
  },
);
export type UpdateCategoryInput = Static<typeof UpdateCategoryBody>;

export const CategoryParams = Type.Object({ id: Type.String({ format: 'uuid' }) });
