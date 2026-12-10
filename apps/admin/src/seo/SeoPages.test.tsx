import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { useSession } from '@hanu/web-kit';
import { fakeToken, http, HttpResponse, server, TEST_USER } from '@hanu/web-kit/testing';
import { location, MOHALI, PUNJAB } from '../test/catalog-fixtures';
import { renderApp } from '../test/render';

const CAT = '44444444-4444-4444-8444-444444444401';
const SECTOR = '44444444-4444-4444-8444-444444444402';

const FLATS = {
  id: CAT,
  kind: 'property',
  urlPrefix: 'flats-for-sale-in',
  name: 'Flats for sale',
  purpose: 'sale',
  propertyKind: 'flat',
  accountType: null,
  isActive: true,
  sort: 0,
};

beforeEach(() => {
  useSession.getState().signIn({
    accessToken: fakeToken(['admin.seo.manage', 'admin.catalog.manage']),
    user: TEST_USER,
  });
});

function catalogApi(pages: unknown[] = [], resolveStatus = 200) {
  const seen = { resolved: '' };
  server.use(
    http.get('/api/v1/catalog/admin/categories', () => HttpResponse.json({ data: [FLATS] })),
    http.get('/api/v1/catalog/admin/locations', ({ request }) => {
      const type = new URL(request.url).searchParams.get('type');
      if (type === 'locality')
        return HttpResponse.json({
          data: [location({ id: SECTOR, name: 'Sector 70', type: 'locality', parentId: MOHALI })],
        });
      if (type === 'city')
        return HttpResponse.json({
          data: [location({ id: MOHALI, name: 'Mohali', type: 'city', parentId: PUNJAB })],
        });
      return HttpResponse.json({
        data: [location({ id: PUNJAB, name: 'Punjab', type: 'state', code: 'PB' })],
      });
    }),
    http.get('/api/v1/catalog/admin/seo-pages', () => HttpResponse.json({ data: pages })),
    http.get('/api/v1/catalog/pages/resolve', ({ request }) => {
      seen.resolved = new URL(request.url).searchParams.get('path') ?? '';
      return resolveStatus === 200
        ? HttpResponse.json({ type: 'page' })
        : HttpResponse.json(
            { error: { code: 'NOT_FOUND', message: 'Not found' } },
            { status: 404 },
          );
    }),
  );
  return seen;
}

test('CategoriesPage, after changing only the prefix, sends just urlPrefix', async () => {
  catalogApi();
  let patched: unknown;
  server.use(
    http.patch(`/api/v1/catalog/admin/categories/${CAT}`, async ({ request }) => {
      patched = await request.json();
      return HttpResponse.json({ ...FLATS, urlPrefix: 'apartments-for-sale-in' });
    }),
  );
  renderApp('/seo/categories');
  const user = userEvent.setup();

  await user.click(await screen.findByRole('button', { name: 'Edit Flats for sale' }));
  const dialog = screen.getByRole('dialog', { name: 'Edit Flats for sale' });
  expect(within(dialog).getByText(/old addresses redirect \(301\)/)).toBeInTheDocument();
  const prefix = within(dialog).getByLabelText('Address prefix');
  await user.clear(prefix);
  await user.type(prefix, 'apartments-for-sale-in');
  await user.click(within(dialog).getByRole('button', { name: 'Save' }));

  await screen.findByText('Category saved');
  expect(patched).toEqual({ urlPrefix: 'apartments-for-sale-in' });
});

test('CategoriesPage, when the prefix clashes (409), shows the message under the prefix', async () => {
  catalogApi();
  server.use(
    http.patch(`/api/v1/catalog/admin/categories/${CAT}`, () =>
      HttpResponse.json(
        { error: { code: 'CONFLICT', message: 'This prefix overlaps another category' } },
        { status: 409 },
      ),
    ),
  );
  renderApp('/seo/categories');
  const user = userEvent.setup();

  await user.click(await screen.findByRole('button', { name: 'Edit Flats for sale' }));
  const dialog = screen.getByRole('dialog');
  await user.type(within(dialog).getByLabelText('Address prefix'), 'x');
  await user.click(within(dialog).getByRole('button', { name: 'Save' }));

  expect(
    await within(dialog).findByText('This prefix overlaps another category'),
  ).toBeInTheDocument();
});

test('SeoPagesPage, for a locality with no override, shows its path and status, and saves blanks as null with the FAQ', async () => {
  const seen = catalogApi();
  let saved: unknown;
  server.use(
    http.put('/api/v1/catalog/admin/seo-pages', async ({ request }) => {
      saved = await request.json();
      return HttpResponse.json({});
    }),
  );
  renderApp(`/seo/pages?categoryId=${CAT}&cityId=${MOHALI}&localityId=${SECTOR}`);
  const user = userEvent.setup();

  expect(await screen.findByText('/flats-for-sale-in-mohali/sector-70')).toBeInTheDocument();
  expect(await screen.findByText('Live')).toBeInTheDocument();
  expect(screen.getByText('None (template text)')).toBeInTheDocument();
  expect(seen.resolved).toBe('/flats-for-sale-in-mohali/sector-70');
  await user.type(screen.getByLabelText('Heading (H1)'), 'Flats in Sector 70');
  await user.click(screen.getByRole('button', { name: 'Add question' }));
  await user.type(screen.getByLabelText('Question 1'), 'Is parking included?');
  await user.type(screen.getByLabelText('Answer 1'), 'Usually one covered space.');
  await user.click(screen.getByRole('button', { name: 'Save' }));

  await screen.findByText('SEO page saved');
  expect(saved).toEqual({
    categoryId: CAT,
    locationId: SECTOR,
    enabled: true,
    metaTitle: null,
    metaDescription: null,
    h1: 'Flats in Sector 70',
    intro: null,
    content: null,
    faqs: [{ question: 'Is parking included?', answer: 'Usually one covered space.' }],
  });
});

test('SeoPagesPage, with a disabled override on an inactive city page, loads its values and says not live', async () => {
  catalogApi(
    [
      {
        id: 'seo1',
        categoryId: CAT,
        locationId: MOHALI,
        path: '/flats-for-sale-in-mohali',
        enabled: false,
        metaTitle: 'Flats in Mohali',
        metaDescription: null,
        h1: null,
        intro: null,
        content: '<p>Hello</p>',
        faqs: [{ question: 'Q?', answer: 'A.' }],
        updatedAt: '2026-12-10T00:00:00.000Z',
      },
    ],
    404,
  );

  renderApp(`/seo/pages?categoryId=${CAT}&cityId=${MOHALI}`);

  expect(await screen.findByText(/Not live/)).toBeInTheDocument();
  expect(screen.getByText('Off')).toBeInTheDocument();
  expect(screen.getByLabelText('Meta title')).toHaveValue('Flats in Mohali');
  expect(screen.getByLabelText('Body (HTML)')).toHaveValue('<p>Hello</p>');
  expect(screen.getByLabelText('Question 1')).toHaveValue('Q?');
  expect(screen.getByRole('checkbox', { name: /Use this text/ })).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Remove override' })).toBeInTheDocument();
});

test('LocationForm, editing a city slug, warns about redirects and sends the new slug', async () => {
  catalogApi();
  let patched: unknown;
  server.use(
    http.patch(`/api/v1/catalog/admin/locations/${MOHALI}`, async ({ request }) => {
      patched = await request.json();
      return HttpResponse.json({});
    }),
  );
  renderApp(`/catalog/locations?type=city`);
  const user = userEvent.setup();

  await user.click(await screen.findByRole('button', { name: 'Actions for Mohali' }));
  await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
  const dialog = screen.getByRole('dialog', { name: 'Edit Mohali' });
  expect(within(dialog).getByText(/old addresses redirect \(301\)/)).toBeInTheDocument();
  const slug = within(dialog).getByLabelText('Slug');
  await user.clear(slug);
  await user.type(slug, 'sas-nagar');
  await user.click(within(dialog).getByRole('button', { name: 'Save' }));

  await screen.findByText('Location saved');
  expect(patched).toEqual({ name: 'Mohali', slug: 'sas-nagar' });
});

test('LocationForm, editing a state, shows no slug field', async () => {
  catalogApi();
  renderApp('/catalog/locations');
  const user = userEvent.setup();

  await user.click(await screen.findByRole('button', { name: 'Actions for Punjab' }));
  await user.click(screen.getByRole('menuitem', { name: 'Edit' }));

  const dialog = screen.getByRole('dialog', { name: 'Edit Punjab' });
  expect(within(dialog).queryByLabelText('Slug')).not.toBeInTheDocument();
});
