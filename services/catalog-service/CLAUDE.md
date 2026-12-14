# catalog-service

- Location pages (public): `GET /api/v1/catalog/pages/resolve?path=/flats-for-sale-in-mohali[/sector-70]` answers the page, a redirect (send it as 301) or 404; counts at `/api/v1/listing/listings/count`, `/api/v1/lead/requirements/count` and `/api/v1/professionals/count` (capped at 1000, `more: true` above). Categories and SEO overrides are edited in the admin under SEO
