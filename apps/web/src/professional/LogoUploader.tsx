import { api, Button, FormError } from '@hanu/web-kit';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { ACCOUNT_KEY, type MyAccount } from './account-api';

export interface LogoUploaderProps {
  account: MyAccount;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => w !== '')
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
}

/** The account logo. It shows publicly only while the account is approved; initials until then. */
export function LogoUploader({ account }: LogoUploaderProps) {
  const inputId = useId();
  const queryClient = useQueryClient();
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: ACCOUNT_KEY });
  };
  const upload = useMutation({
    mutationFn: (file: File) => api('/accounts/me/logo', { method: 'PUT', file }),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: () => api('/accounts/me/logo', { method: 'DELETE' }),
    onSuccess: done,
  });

  return (
    <section aria-label="Logo" className="flex max-w-2xl flex-col gap-3">
      <div className="flex items-center gap-4">
        {account.logoUrl === null ? (
          <span className="flex size-16 items-center justify-center rounded-full bg-zinc-100 text-lg font-semibold text-zinc-600">
            {initials(account.displayName)}
          </span>
        ) : (
          <img
            src={account.logoUrl}
            alt={`${account.displayName} logo`}
            className="size-16 rounded-full object-cover"
          />
        )}
        <div className="flex flex-col gap-1.5 text-sm">
          <label htmlFor={inputId} className="font-medium text-zinc-700">
            Logo (JPEG, PNG or WebP, up to 2 MB)
          </label>
          <input
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={upload.isPending}
            className="text-sm"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file !== undefined) upload.mutate(file);
            }}
          />
          {account.status === 'approved' ? null : (
            <p className="text-xs text-zinc-500">
              Your logo shows publicly once your profile is approved.
            </p>
          )}
        </div>
      </div>
      {account.logoUrl === null ? null : (
        <div>
          <Button
            variant="secondary"
            loading={remove.isPending}
            onClick={() => {
              remove.mutate();
            }}
          >
            Remove logo
          </Button>
        </div>
      )}
      <FormError error={upload.error ?? remove.error} />
    </section>
  );
}
