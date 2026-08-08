import { Check, X } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { reviewProposal, useRefState } from '@/oas/refStore';
import type { EventKind } from '@/oas/demo';
import { useT } from '@/i18n/I18nProvider';

const KINDS: EventKind[] = ['technical', 'quality', 'material', 'changeover'];

/**
 * BL-008 — operator "missing cause" proposals queued for engineering/quality.
 * Approving one creates a real cause, immediately usable by the operators.
 */
export function CauseReviewQueue() {
  const t = useT();
  const { proposals, customReasons } = useRefState();
  const pending = proposals.filter((r) => r.status === 'pending').length;

  return (
    <Card data-demo="cause-review">
      <CardHeader>
        <CardTitle>{t('web.ref.review.title')}</CardTitle>
        <CardDescription>{t('web.ref.review.desc', { n: pending })}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {proposals.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-md border border-border p-2.5">
            <span className="text-body font-medium">{r.label}</span>
            <Badge variant="ghost" className="font-mono">{r.post}</Badge>
            <span className="text-caption text-muted-foreground">{r.by} · {r.at}</span>
            <div className="ms-auto flex items-center gap-2">
              {r.status === 'pending' ? (
                <>
                  <select
                    defaultValue="technical"
                    id={`kind-${r.id}`}
                    className="h-8 rounded-md border border-input bg-background px-2 text-body-sm"
                    aria-label={t('web.ref.kind')}
                  >
                    {KINDS.map((k) => (
                      <option key={k} value={k}>{t(`state.${k}`)}</option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    onClick={() => {
                      const sel = document.getElementById(`kind-${r.id}`) as HTMLSelectElement | null;
                      reviewProposal(r.id, 'approved', (sel?.value ?? 'technical') as EventKind);
                    }}
                  >
                    <Check className="me-1.5 h-3.5 w-3.5" /> {t('web.ref.review.approve')}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => reviewProposal(r.id, 'rejected')}>
                    <X className="me-1.5 h-3.5 w-3.5" /> {t('web.ref.review.reject')}
                  </Button>
                </>
              ) : (
                <span className={r.status === 'approved' ? 'text-body-sm text-state-production' : 'text-body-sm text-muted-foreground'}>
                  {t(`web.ref.review.${r.status}`)}
                </span>
              )}
            </div>
          </div>
        ))}
        {!proposals.length && <p className="text-body-sm text-muted-foreground">{t('web.alerts.empty')}</p>}

        {customReasons.length > 0 && (
          <div className="rounded-md border border-border bg-muted/40 p-2.5">
            <p className="text-caption uppercase text-muted-foreground">{t('web.ref.review.added')}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {customReasons.map((c) => (
                <Badge key={c.code} variant="ghost" className="font-mono">{c.code} · {c.label}</Badge>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
