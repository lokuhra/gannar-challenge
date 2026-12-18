'use client';

import { useEffect, type ReactElement } from 'react';

/** Marks the document once React has hydrated, so end-to-end tests never click a dead button. */
export function HydrationFlag(): ReactElement | null {
  useEffect(() => {
    document.documentElement.dataset['hydrated'] = 'true';
  }, []);
  return null;
}
