import { Fragment, useState } from 'react';
import { PencilLine, ShieldAlert } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useT } from '@/i18n/I18nProvider';
import { correctDeclaration, useSessionState, type DeclarationEntry } from '@/modules/auth/store/session';
import { useAuth } from '@/oas/authStore';

/**
 * BL-045 / BL-046 — corrections require a reason, are never deletions and stay
 * visible. The rows are the *live* operator declarations coming from the shared
 * session store (the same entries the mobile app wrote), and every correction is
 * pushed to the audit journal.
 */
export default function CorrectionsPanel() {
  const t = useT();
  const auth = useAuth();
  const { declarations } = useSessionState();
  const [editing, setEditing] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');

  const qtyOf = (d: DeclarationEntry) => (d.kind === 'scrap' ? d.quantityNok : d.quantityOk);

  const start = (d: DeclarationEntry) => {
    setEditing(d.clientEventId);
    setQty(String(qtyOf(d)));
    setReason('');
  };

  const apply = (d: DeclarationEntry) => {
    const n = Number(qty);
    if (!Number.isFinite(n) || n < 0 || !reason.trim()) return;
    correctDeclaration(
      d.clientEventId,
      d.kind === 'scrap' ? 0 : n,
      d.kind === 'scrap' ? n : 0,
      reason.trim(),
      auth?.name ?? 'Chef d’équipe',
    );
    setEditing(null);
  };

  return (
    <Card data-demo="corrections">
      <CardHeader>
        <CardTitle>{t('web.admin.corr.title')}</CardTitle>
        <CardDescription>{t('web.admin.corr.desc')}</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('web.shift.at')}</TableHead>
              <TableHead>{t('web.alerts.post')}</TableHead>
              <TableHead>{t('web.admin.audit.who')}</TableHead>
              <TableHead>{t('web.admin.corr.type')}</TableHead>
              <TableHead>{t('web.admin.corr.qty')}</TableHead>
              <TableHead className="text-end">{t('web.ref.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!declarations.length && (
              <TableRow>
                <TableCell colSpan={6} className="p-6 text-center text-body-sm text-muted-foreground">
                  {t('web.admin.corr.empty')}
                </TableCell>
              </TableRow>
            )}
            {declarations.map((d) => (
              <Fragment key={d.clientEventId}>
                <TableRow>
                  <TableCell dir="ltr" className="font-mono">
                    {new Date(d.occurredAt).toLocaleTimeString()}
                  </TableCell>
                  <TableCell className="font-mono">{d.postCode}</TableCell>
                  <TableCell>{d.correctedBy ?? t('web.admin.corr.operator')}</TableCell>
                  <TableCell>
                    {t(d.kind === 'scrap' ? 'web.admin.corr.kind.scrap' : 'web.admin.corr.kind.production')}
                  </TableCell>
                  <TableCell className="font-mono">
                    {d.correctedAt && d.originalQty !== undefined ? (
                      <span dir="ltr">
                        <s className="text-muted-foreground">{d.originalQty}</s> → {qtyOf(d)}
                      </span>
                    ) : (
                      qtyOf(d)
                    )}
                  </TableCell>
                  <TableCell className="text-end">
                    <Button size="sm" variant="outline" onClick={() => start(d)}>
                      <PencilLine className="me-1.5 h-3.5 w-3.5" /> {t('web.admin.corr.correct')}
                    </Button>
                  </TableCell>
                </TableRow>

                {editing === d.clientEventId && (
                  <TableRow className="bg-muted/40">
                    <TableCell colSpan={6}>
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="w-28">
                          <label className="text-caption text-muted-foreground">{t('web.admin.corr.newQty')}</label>
                          <Input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="numeric" className="font-mono" />
                        </div>
                        <div className="min-w-[16rem] flex-1">
                          <label className="text-caption text-muted-foreground">{t('web.admin.corr.reason')}</label>
                          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('web.admin.corr.reasonPlaceholder')} />
                        </div>
                        <Button size="sm" disabled={!reason.trim()} onClick={() => apply(d)}>
                          {t('common.validate')}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )}

                {d.correctedAt && (
                  <TableRow className="bg-muted/20">
                    <TableCell colSpan={6} className="text-caption text-muted-foreground">
                      <Badge variant="ghost" className="me-2">
                        <ShieldAlert className="me-1 h-3 w-3" /> {t('web.admin.corr.logged')}
                      </Badge>
                      {t('web.admin.corr.logLine', {
                        by: d.correctedBy ?? '—',
                        at: new Date(d.correctedAt).toLocaleTimeString(),
                        reason: d.correctionReason ?? '',
                      })}
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
