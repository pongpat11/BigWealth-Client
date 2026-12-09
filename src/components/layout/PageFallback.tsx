import { Skeleton } from '@/components/ui/Skeleton'
import { t } from '@/lib/i18n'

/** Shown for the moment a screen's code is loading. */
export function PageFallback() {
  return (
    <div role="status" aria-label={t('Loading…')} className="space-y-4 pt-2">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  )
}
