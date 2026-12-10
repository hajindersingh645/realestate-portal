import {
  ConflictError,
  NotFoundError,
  sql,
  withDbErrors,
  type Actor,
  type Em,
} from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { emitReferenceChanged } from '../../reference-changed.js';
import { NOT_RESERVED, recordRename } from '../pages/index.js';
import type {
  CategoryViewType,
  CreateCategoryInput,
  UpdateCategoryInput,
} from './categories.schemas.js';

const VIEW = `id, kind, url_prefix as "urlPrefix", name, purpose, property_kind as "propertyKind",
  account_type as "accountType", is_active as "isActive", sort`;

/**
 * SQL condition: prefix `?` neither extends nor is extended by another category's prefix (with a
 * dash), so a path can only start with one category. Params: id, prefix, prefix.
 */
const NO_OVERLAP = `not exists (
  select 1 from categories o
   where o.id <> ?::uuid and (o.url_prefix like ? || '-%' or ? like o.url_prefix || '-%'))`;

const PREFIX_CLASH =
  'This prefix overlaps another category, or was used before and still redirects there';
const DB_MESSAGES = {
  unique: 'A category with this prefix or for this target already exists',
  check:
    'A property category needs a purpose and a property kind; a directory category needs an account type and nothing else',
};

const prefixFree = (id: string, prefix: string): unknown[] => [
  id,
  prefix,
  prefix,
  'category',
  null,
  prefix,
  id,
];

export async function listCategories(
  em: Em,
  filter: { activeOnly: boolean },
): Promise<CategoryViewType[]> {
  return await sql<CategoryViewType>(
    em,
    `select ${VIEW} from categories
      where deleted_at is null ${filter.activeOnly ? 'and is_active' : ''}
      order by sort, url_prefix`,
  );
}

export async function createCategory(
  em: Em,
  input: CreateCategoryInput,
  actor: Actor,
): Promise<CategoryViewType> {
  const id = randomUUID();
  return await withDbErrors(
    () =>
      em.transactional(async (tx) => {
        const [row] = await sql<CategoryViewType>(
          tx,
          `insert into categories
             (id, kind, url_prefix, name, purpose, property_kind, account_type, is_active, sort, created_at, updated_at)
           select ?, ?, ?, ?, ?, ?, ?, true, ?, now(), now()
            where ${NO_OVERLAP} and ${NOT_RESERVED}
           returning ${VIEW}`,
          [
            id,
            input.kind,
            input.urlPrefix,
            input.name,
            input.purpose ?? null,
            input.propertyKind ?? null,
            input.accountType ?? null,
            input.sort ?? 0,
            ...prefixFree(id, input.urlPrefix),
          ],
        );
        if (row === undefined) throw new ConflictError(PREFIX_CLASH);
        await emitReferenceChanged(tx, actor, 'category', id, { action: 'created', after: row });
        return row;
      }),
    DB_MESSAGES,
  );
}

/** A prefix change keeps old URLs answering with a redirect (`slug_aliases`). */
export async function updateCategory(
  em: Em,
  id: string,
  patch: UpdateCategoryInput,
  actor: Actor,
): Promise<CategoryViewType> {
  return await withDbErrors(
    () =>
      em.transactional(async (tx) => {
        const [before] = await sql<CategoryViewType>(
          tx,
          `select ${VIEW} from categories where id = ? and deleted_at is null for update`,
          [id],
        );
        if (before === undefined) throw new NotFoundError('Category not found');
        const prefix = patch.urlPrefix ?? before.urlPrefix;
        const [after] = await sql<CategoryViewType>(
          tx,
          `update categories set url_prefix = ?, name = ?, is_active = ?, sort = ?, updated_at = now()
            where id = ? and ${NO_OVERLAP} and ${NOT_RESERVED}
           returning ${VIEW}`,
          [
            prefix,
            patch.name ?? before.name,
            patch.isActive ?? before.isActive,
            patch.sort ?? before.sort,
            id,
            ...prefixFree(id, prefix),
          ],
        );
        if (after === undefined) throw new ConflictError(PREFIX_CLASH);
        await recordRename(tx, {
          entityType: 'category',
          entityId: id,
          scopeId: null,
          oldSlug: before.urlPrefix,
          newSlug: prefix,
        });
        await emitReferenceChanged(tx, actor, 'category', id, {
          action: 'updated',
          before,
          after,
        });
        return after;
      }),
    DB_MESSAGES,
  );
}
