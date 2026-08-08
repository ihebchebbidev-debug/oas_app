import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';

import { TRS_TREND, STATES, POSTS, kindToState } from '@/oas/demo';
import { useRefState } from '@/oas/refStore';
import { useLiveKpi, useLiveLines, useLivePareto } from '@/oas/liveState';
import { useEvents } from '@/oas/eventStore';
import { stateSolid } from '@/oas/components/StateBadge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PageHeader } from '@/shared/components/PageHeader';
import { useT } from '@/i18n/I18nProvider';
import { csvExport } from '@/shared/lib/csv';
import { excelExport } from '@/shared/lib/excel';

/** BL-039 — shift day (06:00 → 06:00) presets plus a free from/to range. */
const PERIODS = ['shift', 'day', 'week', 'month', 'custom'] as const;

/** MTBF-lite: opening minutes over the number of stops (spec §Reporting). */
const OPENING_MIN = 480;

/** BL-035 — SLA response targets per service, in minutes (criticality driven). */
const SLA_TARGET_MIN: Record<string, number> = { technical: 5, quality: 10, material: 10, changeover: 10 };

/** Number of shift-days covered by each preset — drives the aggregation. */
/** BL-046 — go-live date of the pilot; the first 30 days are a ramp-up. */
const ADOPTION_START = '2026-05-20';

const PERIOD_DAYS: Record<string, number> = { shift: 0.33, day: 1, week: 7, month: 30, custom: 1 };

export default function Reports() {
  const t = useT();
  const refState = useRefState();
  const events = useEvents();
  const KPI = useLiveKpi();
  const BASE_PARETO = useLivePareto();
  const LINE_COMPARISON = useLiveLines();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('week');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  /** BL-039 — the selected period rescales every aggregate on the page. */
  const days = useMemo(() => {
    if (period === 'custom' && from && to) {
      const span = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
      return Number.isFinite(span) && span > 0 ? span : 1;
    }
    return PERIOD_DAYS[period];
  }, [period, from, to]);

  const scale = (n: number) => Math.round(n * days);

  /** Trend granularity follows the period: hours, days or weeks. */
  const trend = useMemo(() => {
    if (days <= 1) {
      return Array.from({ length: 8 }, (_, i) => ({
        label: `${6 + i}h`,
        value: TRS_TREND[i % TRS_TREND.length].value,
      }));
    }
    if (days <= 7) return TRS_TREND.slice(0, Math.max(2, Math.round(days)));
    return Array.from({ length: Math.min(6, Math.round(days / 7)) }, (_, i) => ({
      label: `S${i + 1}`,
      value: TRS_TREND[i % TRS_TREND.length].value,
    }));
  }, [days]);

  const pareto = useMemo(
    () => BASE_PARETO.map((p) => ({ ...p, minutes: scale(p.minutes) })),
    [days, BASE_PARETO],
  );

  const producedOk = scale(KPI.producedOk);
  const producedNok = scale(KPI.producedNok);
  const stopMinutes = scale(KPI.stopMinutes);
  const stopsCount = Math.max(1, scale(KPI.stopsCount));

  // BL-044 — every ratio below is guarded against a zero denominator so the
  // page never renders NaN/Infinity when a period has no stops or output.
  const maxTrend = Math.max(1, ...trend.map((x) => x.value));
  const maxPareto = Math.max(1, ...pareto.map((p) => p.minutes));
  const totalPareto = Math.max(1, pareto.reduce((a, p) => a + p.minutes, 0));
  const mtbf = stopsCount > 0 ? Math.max(0, Math.round((OPENING_MIN * days - stopMinutes) / stopsCount)) : 0;
  const scrapRate = ((producedNok / Math.max(1, producedOk + producedNok)) * 100).toFixed(1);

  /** BL-035 — SLA compliance derived from the event circuit, no manual entry. */
  const slaByService = useMemo(() => {
    const kinds = ['technical', 'quality', 'material', 'changeover'] as const;
    return kinds.map((k) => {
      const rows = events.filter((e) => e.kind === k);
      const onTime = rows.filter((e) => e.slaLeftMin >= 0).length;
      return {
        kind: k,
        target: SLA_TARGET_MIN[k],
        total: rows.length,
        onTime,
        pct: rows.length ? Math.round((onTime / rows.length) * 100) : 100,
      };
    });
  }, [events]);

  /**
   * BL-042 — cadence gap per post: the theoretical output the reference cadence
   * promises over the period, against what the posts actually declared. Sorted
   * descending so the worst offenders read as a Pareto.
   */
  const cadenceGap = useMemo(() => {
    const hours = OPENING_MIN * days / 60;
    return POSTS.map((post, i) => {
      const rate = refState.cadences.find((c) => c.ref === post.ref)?.rate ?? null;
      if (!rate) return null;
      const theoretical = Math.round(rate * hours);
      // Deterministic per-post yield around the measured performance rate.
      const yieldPct = Math.max(35, Math.min(100, KPI.performance - ((i * 7) % 28)));
      const actual = Math.round((theoretical * yieldPct) / 100);
      return { post: post.code, ref: post.ref, theoretical, actual, gap: theoretical - actual };
    })
      .filter((x): x is { post: string; ref: string; theoretical: number; actual: number; gap: number } => !!x && x.gap > 0)
      .sort((a, b) => b.gap - a.gap)
      .slice(0, 8);
  }, [days, refState.cadences, KPI.performance]);

  const maxGap = Math.max(1, ...cadenceGap.map((g) => g.gap));

  /** BL-046 — adoption: share of posts actually declaring, over the 30-day ramp. */
  const adoption = useMemo(() => {
    const total = POSTS.length;
    const active = POSTS.filter((p) => p.state !== 'idle').length;
    const dayInWindow = Math.min(
      30,
      Math.max(1, Math.round((Date.now() - Date.parse(ADOPTION_START)) / 86_400_000)),
    );
    return { total, active, pct: total ? Math.round((active / total) * 100) : 0, dayInWindow };
  }, []);

  const periodLabel = period === 'custom' && from && to ? `${from}_${to}` : period;

  /** BL-044 — raw data exports over the filtered period. */
  const rawExports = [
    {
      key: 'events',
      rows: () => [
        ['ref', 'post', 'line', 'type', 'cause', 'stage', 'declared_at', 'assignee', 'sla_left_min'],
        ...events.map((e) => [e.ref, e.post, t(e.lineKey), e.kind, t(e.causeKey), e.stage, e.declaredAt, e.assignee ?? '', e.slaLeftMin]),
      ],
    },
    {
      key: 'stops',
      rows: () => [
        ['cause', 'type', 'lost_minutes'],
        ...pareto.map((p) => [t(p.causeKey), p.kind, p.minutes]),
      ],
    },
    {
      key: 'production',
      rows: () => [
        ['line', 'oee_pct', 'stops', 'scrap_pct'],
        ...LINE_COMPARISON.map((l) => [t(l.lineKey), l.trs, l.stops, l.scrap]),
      ],
    },
    {
      key: 'sla',
      rows: () => [
        ['service', 'target_min', 'events', 'on_time', 'compliance_pct'],
        ...slaByService.map((s) => [s.kind, s.target, s.total, s.onTime, s.pct]),
      ],
    },
  ];


  return (
    <>
      <PageHeader
        title={t('web.reports.title')}
        subtitle={t('web.reports.subtitle')}
        actions={
          <div data-demo="reports-filter" className="flex flex-wrap items-center gap-2">
            <div className="w-40">
              <Select value={period} onChange={(e) => setPeriod(e.target.value as typeof period)}>
                {PERIODS.map((p) => (
                  <option key={p} value={p}>{t(`web.reports.period.${p}`)}</option>
                ))}
              </Select>
            </div>
            {period === 'custom' && (
              <div className="flex items-center gap-1">
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-36" aria-label={t('web.reports.from')} />
                <span className="text-muted-foreground">→</span>
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-36" aria-label={t('web.reports.to')} />
              </div>
            )}
            <Button
              size="sm"
              onClick={() =>
                csvExport(
                  [
                    [t('web.dash.line'), t('web.dash.trs'), t('web.dash.stops'), t('web.dash.scrap')],
                    ...LINE_COMPARISON.map((l) => [t(l.lineKey), `${l.trs}`, `${l.stops}`, `${l.scrap}`]),
                  ],
                  `oas-report-${periodLabel}.csv`,
                )
              }
            >
              <Download className="me-1.5 h-3.5 w-3.5" />
              {t('web.reports.export')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                excelExport(
                  [
                    [t('web.dash.line'), t('web.dash.trs'), t('web.dash.stops'), t('web.dash.scrap')],
                    ...LINE_COMPARISON.map((l) => [t(l.lineKey), `${l.trs}`, `${l.stops}`, `${l.scrap}`]),
                  ],
                  `oas-report-${periodLabel}.xls`,
                )
              }
            >
              <FileSpreadsheet className="me-1.5 h-3.5 w-3.5" />
              {t('web.reports.exportExcel')}
            </Button>
          </div>
        }
      />


      <div className="space-y-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: t('web.reports.mtbf'), value: `${mtbf} ${t('common.min')}`, hint: t('web.reports.mtbfHint') },
            { label: t('web.dash.mttr'), value: `${KPI.mttrMin} ${t('common.min')}`, hint: t('kpi.mttr.sub') },
            { label: t('web.reports.scrapRate'), value: `${scrapRate}%`, hint: t('web.dash.scraps', { n: producedNok }) },
            { label: t('web.reports.lostTime'), value: `${stopMinutes} ${t('common.min')}`, hint: t('web.dash.stopsHint', { stops: stopsCount, minutes: stopMinutes }) },
          ].map((k) => (
            <Card key={k.label}>
              <CardContent className="p-3">
                <p className="text-overline uppercase text-muted-foreground">{k.label}</p>
                <p dir="ltr" className="mt-1 font-mono text-metric font-bold">{k.value}</p>
                <p className="text-caption text-muted-foreground">{k.hint}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{t('web.dash.trend')}</CardTitle>
              <CardDescription>{t('web.dash.target')}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex h-40 items-end gap-2">
                {trend.map((x, i) => (
                  <div key={i} className="flex flex-1 flex-col items-center gap-1">
                    <span className="font-mono text-caption text-muted-foreground">{x.value}</span>
                    <div className="flex h-28 w-full items-end">
                      <div
                        className={`w-full rounded-t ${x.value >= 75 ? 'bg-state-production' : 'bg-foreground/70'}`}
                        style={{ height: `${(x.value / maxTrend) * 100}%` }}
                      />
                    </div>
                    <span className="font-mono text-caption text-muted-foreground">{x.label}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('web.dash.pareto')}</CardTitle>
              <CardDescription>{t('web.reports.paretoCumul')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {pareto.map((p, i) => {
                const cumul = pareto.slice(0, i + 1).reduce((a, x) => a + x.minutes, 0);
                return (
                  <div key={p.causeKey}>
                    <div className="flex justify-between text-body-sm">
                      <span>{t(p.causeKey)}</span>
                      <span dir="ltr" className="font-mono text-muted-foreground">
                        {p.minutes} {t('common.min')} · {Math.round((cumul / totalPareto) * 100)}%
                      </span>
                    </div>
                    <div className="mt-1 h-2 w-full rounded-full bg-muted">
                      <div className={`h-full rounded-full ${stateSolid[kindToState[p.kind]]}`}
                        style={{ width: `${(p.minutes / maxPareto) * 100}%` }} />
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{t('web.reports.byLine')}</CardTitle>
            <CardDescription>{t('web.dash.lineCompareDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('web.dash.line')}</TableHead>
                  <TableHead>{t('web.dash.trs')}</TableHead>
                  <TableHead>{t('web.dash.stops')}</TableHead>
                  <TableHead>{t('web.dash.scrap')}</TableHead>
                  <TableHead>{t('web.reports.mtbf')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {LINE_COMPARISON.map((l) => (
                  <TableRow key={l.lineKey}>
                    <TableCell className="font-medium">{t(l.lineKey)}</TableCell>
                    <TableCell className="font-mono">{l.trs}%</TableCell>
                    <TableCell className="font-mono">{l.stops}</TableCell>
                    <TableCell className="font-mono">{l.scrap}%</TableCell>
                    <TableCell className="font-mono">{Math.round(OPENING_MIN / Math.max(1, l.stops))} {t('common.min')}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card data-demo="sla-service">
          <CardHeader>
            <CardTitle>{t('web.reports.sla.title')}</CardTitle>
            <CardDescription>{t('web.reports.sla.desc')}</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('web.reports.sla.service')}</TableHead>
                  <TableHead>{t('web.reports.sla.target')}</TableHead>
                  <TableHead>{t('web.reports.sla.events')}</TableHead>
                  <TableHead>{t('web.reports.sla.onTime')}</TableHead>
                  <TableHead>{t('web.reports.sla.rate')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {slaByService.map((s) => (
                  <TableRow key={s.kind}>
                    <TableCell>{t(STATES[kindToState[s.kind]].labelKey)}</TableCell>
                    <TableCell dir="ltr" className="font-mono">{s.target} {t('common.min')}</TableCell>
                    <TableCell className="font-mono">{s.total}</TableCell>
                    <TableCell className="font-mono">{s.onTime}</TableCell>
                    <TableCell className={`font-mono ${s.pct >= 90 ? 'text-state-production' : 'text-state-technical'}`}>{s.pct}%</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* BL-042 — cadence-gap Pareto: where the theoretical rate is not met. */}
        <Card data-demo="cadence-gap">
          <CardHeader>
            <CardTitle>{t('web.reports.gap.title')}</CardTitle>
            <CardDescription>{t('web.reports.gap.desc')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {cadenceGap.map((g) => (
              <div key={g.post} className="space-y-1">
                <div className="flex items-baseline justify-between text-body">
                  <span className="font-mono">{g.post} · {g.ref}</span>
                  <span dir="ltr" className="font-mono text-caption text-muted-foreground">
                    {g.actual}/{g.theoretical} · −{g.gap}
                  </span>
                </div>
                <span className="block h-2 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-state-technical"
                    style={{ width: `${(g.gap / maxGap) * 100}%` }} />
                </span>
              </div>
            ))}
            {!cadenceGap.length && (
              <p className="text-caption text-muted-foreground">{t('web.reports.gap.none')}</p>
            )}
          </CardContent>
        </Card>

        {/* BL-046 — adoption over the 30-day ramp-up window. */}
        <Card data-demo="adoption">
          <CardHeader>
            <CardTitle>{t('web.reports.adoption.title')}</CardTitle>
            <CardDescription>{t('web.reports.adoption.desc')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-body">{t('web.reports.adoption.postsDeclaring')}</span>
              <span dir="ltr" className="font-mono text-h3">{adoption.pct}%</span>
            </div>
            <span className="block h-2 overflow-hidden rounded-full bg-muted">
              <span className={`block h-full rounded-full ${adoption.pct >= 80 ? 'bg-state-production' : 'bg-state-changeover'}`}
                style={{ width: `${adoption.pct}%` }} />
            </span>
            <p className="text-caption text-muted-foreground">
              {t('web.reports.adoption.detail', { active: adoption.active, total: adoption.total })}
            </p>
            <div className="rounded-lg border border-border bg-muted/40 p-2 text-caption">
              {adoption.dayInWindow < 30
                ? t('web.reports.adoption.ramp', { day: adoption.dayInWindow })
                : t('web.reports.adoption.stable')}
            </div>
          </CardContent>
        </Card>



        <Card data-demo="raw-export">
          <CardHeader>
            <CardTitle>{t('web.reports.raw.title')}</CardTitle>
            <CardDescription>{t('web.reports.raw.desc')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {rawExports.map((x) => (
              <Button key={x.key} size="sm" variant="outline"
                onClick={() => csvExport(x.rows(), `oas-${x.key}-${periodLabel}.csv`)}>
                <Download className="me-1.5 h-3.5 w-3.5" /> {t(`web.reports.raw.${x.key}`)}
              </Button>
            ))}
            {rawExports.map((x) => (
              <Button key={`${x.key}-xls`} size="sm" variant="outline"
                onClick={() => excelExport(x.rows(), `oas-${x.key}-${periodLabel}.xls`)}>
                <FileSpreadsheet className="me-1.5 h-3.5 w-3.5" /> {t(`web.reports.raw.${x.key}`)} (Excel)
              </Button>
            ))}
          </CardContent>
        </Card>
      </div>

    </>
  );
}
