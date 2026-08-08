import { Fragment, useState } from 'react';
import { History, Plus, Save, Trash2 } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { POSTS } from '@/oas/demo';
import {
  addCadence, removeEquipment, saveCadence, upsertEquipment, useRefState,
  type CadenceRow, type EquipmentRow,
} from '@/oas/refStore';
import { useT } from '@/i18n/I18nProvider';


/** BL-004 — a cadence is stored in parts/hour; the cycle time is derived. */
const cycleSec = (rate: number) => Math.round((3600 / rate) * 10) / 10;

export function EquipmentCadences() {
  const t = useT();
  const { cadences, products, equipment } = useRefState();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [newRef, setNewRef] = useState('');
  const [newEquipment, setNewEquipment] = useState<string>('');
  const [newRate, setNewRate] = useState('');
  // BL-002 — equipment rows are editable and live in the referential store.
  const [eqDraft, setEqDraft] = useState<EquipmentRow>({ code: '', kind: 'machine', post: '', model: '', partsPerCycle: 1 });
  const [eqEditing, setEqEditing] = useState<string | null>(null);

  const startEqEdit = (row: EquipmentRow) => {
    setEqEditing(row.code);
    setEqDraft(row);
  };
  const submitEq = () => {
    upsertEquipment(eqDraft);
    setEqDraft({ code: '', kind: 'machine', post: '', model: '', partsPerCycle: 1 });
    setEqEditing(null);
  };

  const startEdit = (r: CadenceRow) => {
    setEditing(r.ref);
    setDraft(String(r.rate));
  };

  const uncovered = products.filter((p) => !cadences.some((c) => c.ref === p.ref));

  return (
    <>
      <Card data-demo="cadences">
        <CardHeader>
          <CardTitle>{t('web.ref.equipment')}</CardTitle>
          <CardDescription>{t('web.ref.equipmentDesc')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-0 p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('web.ref.code')}</TableHead>
                <TableHead>{t('web.ref.equipmentKind')}</TableHead>
                <TableHead>{t('web.ref.model')}</TableHead>
                <TableHead>{t('web.ref.post')}</TableHead>
                <TableHead>{t('web.ref.partsPerCycle')}</TableHead>
                <TableHead className="text-end">{t('web.ref.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {equipment.map((e) => (
                <TableRow key={e.code} className="transition-colors hover:bg-accent/50">
                  <TableCell className="font-mono">{e.code}</TableCell>
                  <TableCell>
                    <Badge variant="ghost">{t(`web.ref.kind.${e.kind}`)}</Badge>
                  </TableCell>
                  <TableCell>{e.model}</TableCell>
                  <TableCell className="font-mono">{e.post}</TableCell>
                  <TableCell dir="ltr" className="font-mono">{e.partsPerCycle}</TableCell>
                  <TableCell className="text-end">
                    <div className="inline-flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => startEqEdit(e)}>
                        {t('web.ref.edit')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => removeEquipment(e.code)}
                        aria-label={t('web.ref.delete')}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {!equipment.length && (
                <TableRow>
                  <TableCell colSpan={6} className="p-6 text-center text-body-sm text-muted-foreground">
                    {t('web.ref.equipmentEmpty')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>

          <div className="flex flex-wrap items-end gap-2 border-t border-border p-3">
            <div className="w-28">
              <label className="text-caption text-muted-foreground">{t('web.ref.code')}</label>
              <Input value={eqDraft.code} onChange={(e) => setEqDraft({ ...eqDraft, code: e.target.value })}
                placeholder="MC-04" className="h-8 font-mono" disabled={Boolean(eqEditing)} />
            </div>
            <div className="w-32">
              <label className="text-caption text-muted-foreground">{t('web.ref.equipmentKind')}</label>
              <select value={eqDraft.kind}
                onChange={(e) => setEqDraft({ ...eqDraft, kind: e.target.value as EquipmentRow['kind'] })}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-body-sm">
                <option value="machine">{t('web.ref.kind.machine')}</option>
                <option value="mould">{t('web.ref.kind.mould')}</option>
              </select>
            </div>
            <div className="w-44">
              <label className="text-caption text-muted-foreground">{t('web.ref.model')}</label>
              <Input value={eqDraft.model} onChange={(e) => setEqDraft({ ...eqDraft, model: e.target.value })} className="h-8" />
            </div>
            <div className="w-28">
              <label className="text-caption text-muted-foreground">{t('web.ref.post')}</label>
              <select value={eqDraft.post}
                onChange={(e) => setEqDraft({ ...eqDraft, post: e.target.value })}
                className="h-8 w-full rounded-md border border-input bg-background px-2 font-mono text-body-sm">
                <option value="">—</option>
                {POSTS.map((p) => <option key={p.code} value={p.code}>{p.code}</option>)}
              </select>
            </div>
            <div className="w-24">
              <label className="text-caption text-muted-foreground">{t('web.ref.partsPerCycle')}</label>
              <Input value={String(eqDraft.partsPerCycle)} inputMode="numeric" className="h-8 font-mono"
                onChange={(e) => setEqDraft({ ...eqDraft, partsPerCycle: Number(e.target.value) || 1 })} />
            </div>
            <Button size="sm" disabled={!eqDraft.code.trim() || !eqDraft.post} onClick={submitEq}>
              {eqEditing
                ? <><Save className="me-1.5 h-3.5 w-3.5" /> {t('web.ref.save')}</>
                : <><Plus className="me-1.5 h-3.5 w-3.5" /> {t('web.ref.addEquipment')}</>}
            </Button>
            {eqEditing && (
              <Button size="sm" variant="ghost" onClick={() => {
                setEqEditing(null);
                setEqDraft({ code: '', kind: 'machine', post: '', model: '', partsPerCycle: 1 });
              }}>
                {t('common.cancel')}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('web.ref.cadences')}</CardTitle>
          <CardDescription>{t('web.ref.cadencesDesc')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('web.ref.reference')}</TableHead>
                <TableHead>{t('web.ref.equipmentCol')}</TableHead>
                <TableHead>{t('web.ref.rate')}</TableHead>
                <TableHead>{t('web.ref.version')}</TableHead>
                <TableHead className="text-end">{t('web.ref.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cadences.map((r) => (
                <Fragment key={r.ref}>
                  <TableRow className="transition-colors hover:bg-accent/50">
                    <TableCell className="font-mono">{r.ref}</TableCell>
                    <TableCell className="font-mono">{r.equipment}</TableCell>
                    <TableCell>
                      {editing === r.ref ? (
                        <Input
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          inputMode="numeric"
                          className="h-8 w-24 font-mono"
                          autoFocus
                        />
                      ) : (
                        <span dir="ltr" className="font-mono">
                          {r.rate} {t('web.ref.perHour')}
                          <span className="ms-2 text-caption text-muted-foreground">
                            {t('web.ref.cycleSec', { sec: cycleSec(r.rate) })}
                          </span>
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="ghost" dir="ltr">v{r.version} · {r.since}</Badge>
                    </TableCell>
                    <TableCell className="text-end">
                      <div className="inline-flex gap-1">
                        {editing === r.ref ? (
                          <Button
                            size="sm"
                            onClick={() => { saveCadence(r.ref, Number(draft)); setEditing(null); }}
                          >
                            <Save className="me-1.5 h-3.5 w-3.5" /> {t('web.ref.saveVersion')}
                          </Button>
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => startEdit(r)}>
                            {t('web.ref.edit')}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!r.history.length}
                          onClick={() => setOpenHistory(openHistory === r.ref ? null : r.ref)}
                        >
                          <History className="me-1.5 h-3.5 w-3.5" /> {r.history.length}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                  {openHistory === r.ref &&
                    r.history.map((h) => (
                      <TableRow key={`${r.ref}-${h.version}`} className="bg-muted/40">
                        <TableCell />
                        <TableCell className="text-caption text-muted-foreground">
                          {t('web.ref.previousVersion')}
                        </TableCell>
                        <TableCell dir="ltr" className="font-mono text-muted-foreground">
                          {h.rate} {t('web.ref.perHour')}
                        </TableCell>
                        <TableCell dir="ltr" className="font-mono text-muted-foreground">
                          v{h.version} · {h.since}
                        </TableCell>
                        <TableCell />
                      </TableRow>
                    ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>

          {/* BL-006 — references without a cadence run in TRS-lite mode. */}
          {uncovered.length > 0 && (
            <p className="px-4 text-caption text-state-changeover">
              {t('web.ref.noCadenceList', { list: uncovered.map((p) => p.ref).join(', ') })}
            </p>
          )}

          <div className="flex flex-wrap items-end gap-2 border-t border-border p-3">
            <div className="w-40">
              <label className="text-caption text-muted-foreground">{t('web.ref.reference')}</label>
              <Input value={newRef} onChange={(e) => setNewRef(e.target.value)} placeholder="REF-4024" className="h-8 font-mono" />
            </div>
            <div className="w-36">
              <label className="text-caption text-muted-foreground">{t('web.ref.equipmentCol')}</label>
              <select
                value={newEquipment}
                onChange={(e) => setNewEquipment(e.target.value)}
                className="h-8 w-full rounded-md border border-input bg-background px-2 font-mono text-body-sm"
              >
                <option value="">—</option>
                {equipment.map((e) => <option key={e.code} value={e.code}>{e.code}</option>)}
              </select>
            </div>
            <div className="w-28">
              <label className="text-caption text-muted-foreground">{t('web.ref.rate')}</label>
              <Input value={newRate} onChange={(e) => setNewRate(e.target.value)} inputMode="numeric" className="h-8 font-mono" />
            </div>
            <Button
              size="sm"
              disabled={!newRef.trim() || !Number(newRate)}
              onClick={() => { addCadence(newRef, newEquipment, Number(newRate)); setNewRef(''); setNewRate(''); }}
            >
              <Plus className="me-1.5 h-3.5 w-3.5" /> {t('web.ref.addCadence')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
