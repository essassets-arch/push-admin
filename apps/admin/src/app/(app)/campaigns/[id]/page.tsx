'use client';

import React, { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { TableSkeleton } from '@/components/ui/Primitives';

export default function CampaignDetailRedirectPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();

  useEffect(() => {
    if (params?.id) {
      router.replace(`/history/${params.id}`);
    } else {
      router.replace('/history');
    }
  }, [params?.id, router]);

  return <TableSkeleton rows={6} cols={5} />;
}
