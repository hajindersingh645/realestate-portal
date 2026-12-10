import { LISTING_PURPOSES } from '@hanu/contracts';
import { ApiError, Button, FormError, Select, TextField, textOf } from '@hanu/web-kit';
import { useId, useState, type SubmitEvent } from 'react';
import { useReference } from '../api';
import { toMajor, toMinor } from '../requirements/requirements-api';
import type { ListingBody } from './listings-api';

export interface ListingFormProps {
  /** Absent: a new listing. */
  listing?: ListingBody;
  error: unknown;
  pending: boolean;
  onSave: (body: ListingBody) => void;
}

type Field = [key: string, label: string, type: 'count' | 'feet' | 'yes' | 'facing' | 'furnishing'];

/** The extra fields for each property kind; listing-service checks the same set. */
const ATTRIBUTES = new Map<string, Field[]>([
  [
    'flat',
    [
      ['floor', 'Floor', 'count'],
      ['totalFloors', 'Total floors', 'count'],
      ['bathrooms', 'Bathrooms', 'count'],
      ['balconies', 'Balconies', 'count'],
      ['parking', 'Parking spaces', 'count'],
      ['lift', 'Lift', 'yes'],
      ['facing', 'Facing', 'facing'],
      ['furnishing', 'Furnishing', 'furnishing'],
    ],
  ],
  [
    'house',
    [
      ['totalFloors', 'Floors', 'count'],
      ['bathrooms', 'Bathrooms', 'count'],
      ['parking', 'Parking spaces', 'count'],
      ['gated', 'Gated community', 'yes'],
      ['facing', 'Facing', 'facing'],
      ['furnishing', 'Furnishing', 'furnishing'],
    ],
  ],
  [
    'plot',
    [
      ['frontageFt', 'Frontage (ft)', 'feet'],
      ['depthFt', 'Depth (ft)', 'feet'],
      ['roadWidthFt', 'Road width (ft)', 'feet'],
      ['corner', 'Corner plot', 'yes'],
      ['boundaryWall', 'Boundary wall', 'yes'],
      ['facing', 'Facing', 'facing'],
    ],
  ],
  [
    'commercial',
    [
      ['floor', 'Floor', 'count'],
      ['totalFloors', 'Total floors', 'count'],
      ['washrooms', 'Washrooms', 'count'],
      ['parking', 'Parking spaces', 'count'],
      ['frontageFt', 'Frontage (ft)', 'feet'],
      ['furnishing', 'Furnishing', 'furnishing'],
    ],
  ],
]);
const AREA =
  'rounded-lg border border-zinc-200 px-3 py-2 text-base outline-none sm:text-sm focus:border-accent focus:ring-2 focus:ring-accent/20';

/** One form for create and edit. Field errors from the server show under their fields. */
export function ListingForm({ listing, error, pending, onSave }: ListingFormProps) {
  const descriptionId = useId();
  const reference = useReference();
  const data = reference.data;
  const currency = data?.platform.currency ?? 'INR';
  const [typeId, setTypeId] = useState(listing?.propertyTypeId ?? '');
  const [cityId, setCityId] = useState(listing?.cityId ?? '');
  const fields = error instanceof ApiError ? error.fields : {};
  const types = (data?.propertyTypes ?? []).filter((t) => t.isActive);
  const kind = types.find((t) => t.id === typeId)?.kind ?? '';
  const places = (data?.locations ?? []).filter((p) => p.isActive);
  const lookups = (group: string) =>
    (data?.lookups ?? [])
      .filter((l) => l.group === group && l.isActive)
      .map((l) => ({ value: l.code, label: l.label }));
  const attrs = listing?.attributes ?? {};

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => textOf(form, name).trim();
    const optional = (name: string) => (text(name) === '' ? {} : { [name]: text(name) });
    const attributes: Record<string, number | boolean | string> = {};
    for (const [key, , type] of ATTRIBUTES.get(kind) ?? []) {
      const value = text(`attr.${key}`);
      if (type === 'yes')
        attributes[key] = form.has(`attr.${key}`); // eslint-disable-line security/detect-object-injection -- keys from ATTRIBUTES
      else if (value !== '')
        attributes[key] = type === 'count' || type === 'feet' ? Number(value) : value; // eslint-disable-line security/detect-object-injection -- keys from ATTRIBUTES
    }
    onSave({
      purpose: text('purpose') as ListingBody['purpose'],
      propertyTypeId: typeId,
      title: text('title'),
      description: text('description'),
      price: toMinor(text('price'), currency),
      priceNegotiable: form.has('priceNegotiable'),
      cityId,
      ...optional('localityId'),
      ...optional('projectName'),
      ...optional('address'),
      ...(text('bedrooms') === '' ? {} : { bedrooms: Number(text('bedrooms')) }),
      areaValue: text('areaValue'),
      areaUnit: text('areaUnit'),
      attributes,
      amenities: form.getAll('amenities').map(String),
      ...optional('projectLicenseNumber'),
    });
  }

  return (
    <form className="flex max-w-2xl flex-col gap-4" onSubmit={save}>
      <FormError error={Object.keys(fields).length > 0 ? null : error} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-zinc-700">For</legend>
        <div className="flex gap-6">
          {LISTING_PURPOSES.map((purpose) => (
            <label key={purpose} className="flex items-center gap-2 py-1 text-sm">
              <input
                type="radio"
                name="purpose"
                value={purpose}
                defaultChecked={(listing?.purpose ?? 'sale') === purpose}
              />
              {purpose === 'sale' ? 'Sale' : 'Rent'}
            </label>
          ))}
        </div>
      </fieldset>
      <Select
        label="Property type"
        name="propertyTypeId"
        required
        placeholder="Choose a type"
        value={typeId}
        onChange={(e) => {
          setTypeId(e.target.value);
        }}
        options={types.map((t) => ({ value: t.id, label: t.name }))}
        error={fields.propertyTypeId}
      />
      <TextField
        label="Title"
        name="title"
        required
        minLength={10}
        maxLength={120}
        defaultValue={listing?.title ?? ''}
        error={fields.title}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={descriptionId} className="text-sm font-medium text-zinc-700">
          Description
        </label>
        <textarea
          id={descriptionId}
          name="description"
          rows={5}
          required
          minLength={30}
          maxLength={5000}
          defaultValue={listing?.description ?? ''}
          aria-invalid={fields.description === undefined ? undefined : true}
          aria-describedby={`${descriptionId}-hint`}
          className={AREA}
        />
        <p
          id={`${descriptionId}-hint`}
          className={`text-xs ${fields.description === undefined ? 'text-zinc-500' : 'text-red-600'}`}
        >
          {fields.description ??
            'No phone numbers, emails or links: buyers reach you through enquiries.'}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label={`Price (${currency})`}
          name="price"
          inputMode="numeric"
          pattern="[1-9][0-9]{0,13}"
          required
          defaultValue={listing === undefined ? '' : toMajor(listing.price, currency)}
          error={fields.price}
        />
        <label className="flex items-center gap-2 self-end py-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            name="priceNegotiable"
            defaultChecked={listing?.priceNegotiable}
          />
          Negotiable
        </label>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Select
          label="City"
          name="cityId"
          required
          placeholder="Choose a city"
          value={cityId}
          onChange={(e) => {
            setCityId(e.target.value);
          }}
          options={places
            .filter((p) => p.type === 'city')
            .map((p) => ({ value: p.id, label: p.name }))}
          error={fields.cityId}
        />
        <Select
          key={cityId}
          label="Locality"
          name="localityId"
          placeholder="—"
          defaultValue={listing?.cityId === cityId ? (listing.localityId ?? '') : ''}
          options={places
            .filter((p) => p.type === 'locality' && p.parentId === cityId)
            .map((p) => ({ value: p.id, label: p.name }))}
          error={fields.localityId}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label="Project or society"
          name="projectName"
          maxLength={120}
          defaultValue={listing?.projectName ?? ''}
          error={fields.projectName}
        />
        <TextField
          label="Address"
          name="address"
          maxLength={300}
          defaultValue={listing?.address ?? ''}
          error={fields.address}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <TextField
          label="Bedrooms"
          name="bedrooms"
          type="number"
          inputMode="numeric"
          min={0}
          max={20}
          defaultValue={listing?.bedrooms?.toString() ?? ''}
          error={fields.bedrooms}
        />
        <TextField
          label="Size"
          name="areaValue"
          inputMode="decimal"
          pattern="[0-9]{1,8}(\.[0-9]{1,2})?"
          required
          defaultValue={listing?.areaValue ?? ''}
          error={fields.areaValue}
        />
        <Select
          label="Unit"
          name="areaUnit"
          required
          placeholder="—"
          defaultValue={listing?.areaUnit ?? ''}
          options={lookups('area_unit')}
          error={fields.areaUnit}
        />
      </div>
      {kind === '' ? null : (
        <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-medium text-zinc-700">Details</legend>
          {(ATTRIBUTES.get(kind) ?? []).map(([key, label, type]) => {
            const saved = attrs[key]; // eslint-disable-line security/detect-object-injection -- keys from ATTRIBUTES
            const name = `attr.${key}`;
            if (type === 'yes') {
              return (
                <label key={key} className="flex items-center gap-2 self-end py-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4"
                    name={name}
                    defaultChecked={saved === true}
                  />
                  {label}
                </label>
              );
            }
            if (type === 'facing' || type === 'furnishing') {
              return (
                <Select
                  key={key}
                  label={label}
                  name={name}
                  placeholder="—"
                  defaultValue={typeof saved === 'string' ? saved : ''}
                  options={lookups(type)}
                />
              );
            }
            return (
              <TextField
                key={key}
                label={label}
                name={name}
                type="number"
                inputMode="numeric"
                min={0}
                step={type === 'feet' ? 0.5 : 1}
                defaultValue={saved === undefined ? '' : String(saved)}
              />
            );
          })}
        </fieldset>
      )}
      {fields.attributes === undefined ? null : (
        <p className="text-xs text-red-600">{fields.attributes}</p>
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-zinc-700">Amenities</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {lookups('amenity').map((a) => (
            <label key={a.value} className="flex items-center gap-2 py-1 text-sm">
              <input
                type="checkbox"
                className="size-4"
                name="amenities"
                value={a.value}
                defaultChecked={listing?.amenities?.includes(a.value)}
              />
              {a.label}
            </label>
          ))}
        </div>
      </fieldset>
      <TextField
        label="Project RERA number"
        name="projectLicenseNumber"
        maxLength={60}
        defaultValue={listing?.projectLicenseNumber ?? ''}
        error={fields.projectLicenseNumber}
      />
      <div>
        <Button type="submit" loading={pending}>
          Save
        </Button>
      </div>
    </form>
  );
}
