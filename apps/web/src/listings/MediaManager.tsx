import { api, Button, FormError } from '@hanu/web-kit';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { LISTINGS_KEY, listingUrl, useListingMedia, type ListingMedia } from './listings-api';
import { PrivatePhoto } from './PrivatePhoto';

export interface MediaManagerProps {
  listingId: string;
  /** False while staff review it or after it was removed: the list is read-only then. */
  editable: boolean;
}

const KINDS = [
  ['photo', 'Photos'],
  ['floor_plan', 'Floor plans'],
] as const;

/** Photos and floor plans: upload, order and delete. The first photo is the cover. */
export function MediaManager({ listingId, editable }: MediaManagerProps) {
  const inputId = useId();
  const [kind, setKind] = useState<'photo' | 'floor_plan'>('photo');
  const media = useListingMedia(listingId);
  const queryClient = useQueryClient();
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: LISTINGS_KEY });
  };
  const base = `${listingUrl(listingId)}/media`;
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) await api(`${base}?kind=${kind}`, { method: 'POST', file });
    },
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`${base}/${id}`, { method: 'DELETE' }),
    onSettled: refresh,
  });
  const reorder = useMutation({
    mutationFn: (ids: string[]) => api(`${base}/order`, { method: 'PUT', body: { ids } }),
    onSettled: refresh,
  });

  function move(list: ListingMedia[], index: number, by: -1 | 1) {
    const ids = list.map((m) => m.id);
    const [moved] = ids.splice(index, 1);
    if (moved === undefined) return;
    ids.splice(index + by, 0, moved);
    reorder.mutate(ids);
  }

  return (
    <section className="flex max-w-3xl flex-col gap-4" aria-label="Photos and floor plans">
      <FormError error={upload.error ?? remove.error ?? reorder.error} />
      {KINDS.map(([k, heading]) => {
        const list = (media.data ?? []).filter((m) => m.kind === k);
        return (
          <div key={k} className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">{heading}</h2>
            {list.length === 0 ? <p className="text-sm text-zinc-500">None yet.</p> : null}
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {list.map((m, i) => (
                <li key={m.id} className="flex flex-col gap-1.5">
                  <PrivatePhoto
                    path={`${base}/${m.id}`}
                    alt={k === 'photo' ? `Photo ${String(i + 1)}` : `Floor plan ${String(i + 1)}`}
                  />
                  {editable ? (
                    <div className="flex gap-1">
                      <Button
                        variant="secondary"
                        aria-label="Move earlier"
                        disabled={i === 0}
                        onClick={() => {
                          move(list, i, -1);
                        }}
                      >
                        <ArrowUp className="size-4" />
                      </Button>
                      <Button
                        variant="secondary"
                        aria-label="Move later"
                        disabled={i === list.length - 1}
                        onClick={() => {
                          move(list, i, 1);
                        }}
                      >
                        <ArrowDown className="size-4" />
                      </Button>
                      <Button
                        variant="secondary"
                        aria-label="Delete"
                        onClick={() => {
                          remove.mutate(m.id);
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {editable ? (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-zinc-700">
            Add as
            <select
              className="rounded-lg border border-zinc-200 px-3 py-2 text-base sm:text-sm"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value === 'floor_plan' ? 'floor_plan' : 'photo');
              }}
            >
              <option value="photo">Photo</option>
              <option value="floor_plan">Floor plan</option>
            </select>
          </label>
          <label
            htmlFor={inputId}
            className="flex flex-col gap-1.5 text-sm font-medium text-zinc-700"
          >
            Choose images (JPEG, PNG or WebP)
            <input
              id={inputId}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={upload.isPending}
              className="text-sm"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                if (files.length > 0) upload.mutate(files);
              }}
            />
          </label>
        </div>
      ) : null}
    </section>
  );
}
