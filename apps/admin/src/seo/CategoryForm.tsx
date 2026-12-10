import { FormDialog, TextField, textOf } from '@hanu/web-kit';
import { fieldErrors, formLevelError, useCatalogWrite } from '../catalog/catalog-api';
import type { Category } from './types';

export interface CategoryFormProps {
  initial: Category;
  onClose: () => void;
}

/** Edit a category's name, address prefix, order and status. What it lists never changes. */
export function CategoryForm({ initial, onClose }: CategoryFormProps) {
  const write = useCatalogWrite('categories', 'Category saved');
  const errors = fieldErrors(write.error, 'urlPrefix');

  function submit(form: FormData) {
    const name = textOf(form, 'name').trim();
    const urlPrefix = textOf(form, 'urlPrefix').trim();
    const sort = Number(textOf(form, 'sort'));
    const isActive = form.get('isActive') === 'on';
    // Only what changed, so an unchanged prefix records no redirect.
    const body = {
      ...(name === initial.name ? {} : { name }),
      ...(urlPrefix === initial.urlPrefix ? {} : { urlPrefix }),
      ...(sort === initial.sort ? {} : { sort }),
      ...(isActive === initial.isActive ? {} : { isActive }),
    };
    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }
    write.mutate({ path: `/${initial.id}`, method: 'PATCH', body }, { onSuccess: onClose });
  }

  return (
    <FormDialog
      open
      title={`Edit ${initial.name}`}
      onClose={onClose}
      onSubmit={submit}
      pending={write.isPending}
      error={formLevelError(write.error)}
    >
      <TextField
        label="Name"
        name="name"
        defaultValue={initial.name}
        required
        maxLength={100}
        {...(errors.name === undefined ? {} : { error: errors.name })}
      />
      <TextField
        label="Address prefix"
        name="urlPrefix"
        defaultValue={initial.urlPrefix}
        required
        maxLength={60}
        hint="Pages are at /<prefix>-<city>. Changing it moves every page of this category; old addresses redirect (301) to the new ones."
        {...(errors.urlPrefix === undefined ? {} : { error: errors.urlPrefix })}
      />
      <TextField
        label="Order"
        name="sort"
        type="number"
        min={0}
        max={10000}
        defaultValue={initial.sort}
        required
        {...(errors.sort === undefined ? {} : { error: errors.sort })}
      />
      <label className="flex items-center gap-2 text-sm text-zinc-700">
        <input type="checkbox" name="isActive" defaultChecked={initial.isActive} />
        Active (inactive pages answer 404)
      </label>
    </FormDialog>
  );
}
