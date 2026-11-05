import {
  NotFoundError,
  sniffImage,
  sql,
  ValidationError,
  type BlobStore,
  type Em,
} from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';

/** The account the caller owns. Members cannot change the logo. */
const OWNED = `select a.id from account_members m
  join accounts a on a.id = m.account_id and a.deleted_at is null
 where m.user_id = ? and m.status = 'active' and m.member_role = 'owner'`;

/**
 * Brings the public copy in line with the account: one while approved and a logo exists, none
 * otherwise. Safe to repeat; the `where` on the old value stops two runs both writing.
 */
export async function syncLogo(em: Em, blob: BlobStore, accountId: string): Promise<void> {
  const [row] = await sql<{ status: string; blobName: string | null; publicName: string | null }>(
    em,
    `select status, logo_blob_name as "blobName", logo_public_name as "publicName"
       from accounts where id = ? and deleted_at is null`,
    [accountId],
  );
  if (row === undefined) return;
  const wanted = row.status === 'approved' && row.blobName !== null;
  if (wanted && row.publicName === null && row.blobName !== null) {
    const publicName = await blob.publish(row.blobName);
    const [saved] = await sql(
      em,
      `update accounts set logo_public_name = ?, logo_url = ?
        where id = ? and logo_blob_name = ? and logo_public_name is null and status = 'approved'
        returning id`,
      [publicName, blob.publicUrl(publicName), accountId, row.blobName],
    );
    if (saved === undefined) await blob.unpublish(publicName);
  } else if (!wanted && row.publicName !== null) {
    await blob.unpublish(row.publicName);
    await sql(
      em,
      'update accounts set logo_public_name = null, logo_url = null where id = ? and logo_public_name = ?',
      [accountId, row.publicName],
    );
  }
}

/** Hourly: accounts whose public logo is out of step (a crash between commit and copy). */
export async function reconcileLogos(em: Em, blob: BlobStore): Promise<number> {
  const rows = await sql<{ id: string }>(
    em,
    `select id from accounts
      where (status = 'approved' and deleted_at is null and logo_blob_name is not null and logo_public_name is null)
         or ((status <> 'approved' or deleted_at is not null or logo_blob_name is null) and logo_public_name is not null)
      limit 100`,
  );
  for (const { id } of rows) await syncLogo(em, blob, id);
  return rows.length;
}

/** Replaces the owner's logo. The old files go after the new one is saved. */
export async function putLogo(
  em: Em,
  blob: BlobStore,
  userId: string,
  bytes: Buffer,
): Promise<{ logoUrl: string | null }> {
  const contentType = sniffImage(bytes);
  if (contentType === null) throw new ValidationError('body Upload a JPEG, PNG or WebP image');
  const [account] = await sql<{ id: string }>(em, OWNED, [userId]);
  if (account === undefined) throw new NotFoundError('No professional account yet');
  const name = `accounts/${account.id}/logo-${randomUUID()}`;
  await blob.put(name, bytes, contentType);
  const [old] = await sql<{ blobName: string | null; publicName: string | null }>(
    em,
    `update accounts a set logo_blob_name = ?, logo_public_name = null, logo_url = null, updated_at = now()
       from accounts old where a.id = old.id and a.id = ?
     returning old.logo_blob_name as "blobName", old.logo_public_name as "publicName"`,
    [name, account.id],
  );
  await dropFiles(blob, old);
  await syncLogo(em, blob, account.id);
  return await logoOf(em, account.id);
}

export async function removeLogo(em: Em, blob: BlobStore, userId: string): Promise<void> {
  const [account] = await sql<{ id: string }>(em, OWNED, [userId]);
  if (account === undefined) throw new NotFoundError('No professional account yet');
  const [old] = await sql<{ blobName: string | null; publicName: string | null }>(
    em,
    `update accounts a set logo_blob_name = null, logo_public_name = null, logo_url = null, updated_at = now()
       from accounts old where a.id = old.id and a.id = ?
     returning old.logo_blob_name as "blobName", old.logo_public_name as "publicName"`,
    [account.id],
  );
  await dropFiles(blob, old);
}

async function dropFiles(
  blob: BlobStore,
  old: { blobName: string | null; publicName: string | null } | undefined,
): Promise<void> {
  if (old === undefined) return;
  if (old.publicName !== null) await blob.unpublish(old.publicName);
  if (old.blobName !== null) await blob.remove(old.blobName);
}

async function logoOf(em: Em, accountId: string): Promise<{ logoUrl: string | null }> {
  const [row] = await sql<{ logoUrl: string | null }>(
    em,
    'select logo_url as "logoUrl" from accounts where id = ?',
    [accountId],
  );
  return { logoUrl: row?.logoUrl ?? null };
}
