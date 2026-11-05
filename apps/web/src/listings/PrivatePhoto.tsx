import { apiBlob } from '@hanu/web-kit';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

export interface PrivatePhotoProps {
  /** API path of the private file; an `<img>` cannot send the token itself. */
  path: string;
  alt: string;
}

export function PrivatePhoto({ path, alt }: PrivatePhotoProps) {
  const file = useQuery({
    queryKey: ['blob', path],
    queryFn: () => apiBlob(path),
    staleTime: Infinity,
  });
  const src = useMemo(
    () => (file.data === undefined ? undefined : URL.createObjectURL(file.data)),
    [file.data],
  );
  useEffect(
    () => () => {
      if (src !== undefined) URL.revokeObjectURL(src);
    },
    [src],
  );
  if (src === undefined) return <div className="aspect-[4/3] w-full rounded-lg bg-zinc-100" />;
  return <img src={src} alt={alt} className="aspect-[4/3] w-full rounded-lg object-cover" />;
}
