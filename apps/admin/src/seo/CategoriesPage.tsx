import { useState } from 'react';
import { Button, DataList, EmptyState, PageHeader } from '@hanu/web-kit';
import { ActiveBadge } from '../catalog/ActiveBadge';
import { useCatalogList } from '../catalog/catalog-api';
import { CategoryForm } from './CategoryForm';
import { targetOf, type Category } from './types';

/** Location page categories. Seeded; staff rename, reorder and switch them off. */
export function CategoriesPage() {
  const [editing, setEditing] = useState<Category | null>(null);
  const list = useCatalogList<Category>('categories');

  const edit = (c: Category) => (
    <Button
      variant="secondary"
      aria-label={`Edit ${c.name}`}
      onClick={() => {
        setEditing(c);
      }}
    >
      Edit
    </Button>
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Categories"
        {...(list.data === undefined ? {} : { count: list.data.length })}
      />
      <DataList
        caption="Categories"
        rows={list.data}
        rowKey={(c) => c.id}
        loading={list.isPending}
        error={list.error}
        onRetry={() => void list.refetch()}
        empty={<EmptyState title="No categories" description="Run the seed to add them." />}
        columns={[
          { header: 'Name', cell: (c) => <span className="font-medium">{c.name}</span> },
          {
            header: 'Address',
            cell: (c) => <span className="text-zinc-500">/{c.urlPrefix}-&lt;city&gt;</span>,
          },
          { header: 'Lists', cell: (c) => <span className="capitalize">{targetOf(c)}</span> },
          { header: 'Order', cell: (c) => c.sort },
          { header: 'Status', cell: (c) => <ActiveBadge active={c.isActive} /> },
          { header: 'Actions', className: 'w-12 text-right', cell: edit },
        ]}
        card={(c) => (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">{c.name}</p>
              <p className="truncate text-xs text-zinc-500">/{c.urlPrefix}-&lt;city&gt;</p>
            </div>
            <div className="flex items-center gap-2">
              <ActiveBadge active={c.isActive} />
              {edit(c)}
            </div>
          </div>
        )}
      />
      {editing !== null && (
        <CategoryForm
          initial={editing}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
