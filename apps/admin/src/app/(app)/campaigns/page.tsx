'use client';

import React, { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { TableSkeleton } from '@/components/ui/Primitives';

function CampaignsRedirectInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const qs = searchParams.toString();
    router.replace(qs ? `/history?${qs}` : '/history');
  }, [router, searchParams]);

  return <TableSkeleton rows={6} cols={6} />;
}

export default function CampaignsPage() {
  return (
    <Suspense fallback={<TableSkeleton rows={6} cols={6} />}>
      <CampaignsRedirectInner />
    </Suspense>
  );
}
