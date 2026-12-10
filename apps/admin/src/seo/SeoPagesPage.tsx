import { useSearchParams } from 'react-router';
import { PageHeader, Select } from '@hanu/web-kit';
import { useCatalogList } from '../catalog/catalog-api';
import type { Location } from '../catalog/locations/types';
import { PageStatus } from './PageStatus';
import { SeoPageForm } from './SeoPageForm';
import type { Category, SeoPage } from './types';

/** Pick a category, a city and optionally a locality, then edit that page's override. */
export function SeoPagesPage() {
  const [params, setParams] = useSearchParams();
  const categoryId = params.get('categoryId') ?? '';
  const cityId = params.get('cityId') ?? '';
  const localityId = params.get('localityId') ?? '';

  const categories = useCatalogList<Category>('categories');
  const cities = useCatalogList<Location>('locations', { type: 'city' });
  const localities = useCatalogList<Location>(
    'locations',
    { type: 'locality', parentId: cityId },
    cityId !== '',
  );
  const pages = useCatalogList<SeoPage>(
    'seo-pages',
    { categoryId, cityId },
    categoryId !== '' && cityId !== '',
  );

  function pick(changes: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes))
      if (value === '') next.delete(key);
      else next.set(key, value);
    setParams(next, { replace: true });
  }

  const category = categories.data?.find((c) => c.id === categoryId);
  const city = cities.data?.find((c) => c.id === cityId);
  const locality = localities.data?.find((l) => l.id === localityId);
  const locationId = localityId === '' ? cityId : localityId;
  const ready =
    category !== undefined &&
    city !== undefined &&
    (localityId === '' || locality !== undefined) &&
    pages.data !== undefined;
  const path = ready
    ? `/${category.urlPrefix}-${city.slug}${locality === undefined ? '' : `/${locality.slug}`}`
    : '';
  const existing = pages.data?.find((p) => p.locationId === locationId);

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <PageHeader title="SEO pages" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Select
          label="Category"
          name="categoryId"
          value={categoryId}
          placeholder="Choose…"
          options={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          onChange={(e) => {
            pick({ categoryId: e.target.value });
          }}
        />
        <Select
          label="City"
          name="cityId"
          value={cityId}
          placeholder="Choose…"
          options={(cities.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          onChange={(e) => {
            pick({ cityId: e.target.value, localityId: '' });
          }}
        />
        <Select
          label="Locality"
          name="localityId"
          value={localityId}
          placeholder="Whole city"
          disabled={cityId === ''}
          options={(localities.data ?? []).map((l) => ({ value: l.id, label: l.name }))}
          onChange={(e) => {
            pick({ localityId: e.target.value });
          }}
        />
      </div>
      {!ready ? (
        <p className="text-sm text-zinc-500">
          Choose a category and a city to edit that page&apos;s title, text and FAQs.
        </p>
      ) : (
        <>
          <PageStatus path={path} override={existing} />
          <SeoPageForm
            key={`${categoryId}:${locationId}:${existing?.updatedAt ?? 'new'}`}
            categoryId={categoryId}
            locationId={locationId}
            {...(existing === undefined ? {} : { initial: existing })}
          />
        </>
      )}
    </div>
  );
}
