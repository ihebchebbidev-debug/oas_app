import { useCallback, useEffect, useRef, useState } from 'react';
import { ScanLine, ArrowRight, Camera, CameraOff } from 'lucide-react';
import { useT } from '@/i18n/I18nProvider';
import { defaultOperator } from '@/oas/authStore';
import { getRefState, type UserRow } from '@/oas/refStore';
import { isNativeApp, scanWithNativeCamera, startWebScan, type WebScanHandle } from '@/lib/scanner';

interface Props {
  onBadge: (user: UserRow) => void;
  onFallback: () => void;
}

/** Matches a scanned badge payload to a user (badge code, id or name). */
function matchUser(raw: string): UserRow | null {
  const needle = raw.trim().replace(/^badge:/i, '').toLowerCase();
  if (!needle) return null;
  return (
    getRefState().users.find(
      (u) =>
        u.active &&
        [u.id, u.code, u.name].some((v) => String(v).toLowerCase() === needle),
    ) ?? null
  );
}


export function ScanPanel({ onBadge, onFallback }: Props) {
  const t = useT();
  const badge = defaultOperator();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<'idle' | 'live' | 'unavailable' | 'native'>(
    isNativeApp ? 'native' : 'idle',
  );
  const [error, setError] = useState<string | null>(null);

  const handleRef = useRef<(value: string) => void>(() => {});
  handleRef.current = (value: string) => {
    const user = matchUser(value);
    if (!user) {
      setError(t('mobile.login.badgeUnknown'));
      return;
    }
    onBadge(user);
  };

  const openNativeScanner = useCallback(async () => {
    setError(null);
    try {
      const value = await scanWithNativeCamera();
      if (value) handleRef.current(value);
    } catch {
      setError(t('mobile.scan.denied'));
    }
  }, [t]);

  useEffect(() => {
    if (isNativeApp) return;
    let handle: WebScanHandle | null = null;
    let stopped = false;
    (async () => {
      const el = videoRef.current;
      if (!el) return;
      try {
        handle = await startWebScan(el, (value) => handleRef.current(value));
        if (stopped) handle.stop();
        else setCamera('live');
      } catch {
        setCamera('unavailable');
      }
    })();
    return () => {
      stopped = true;
      handle?.stop();
    };
  }, []);

  return (
    <div className="space-y-4">
      <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl border border-border bg-muted/60">
        <video
          ref={videoRef}
          muted
          playsInline
          className={`h-full w-full object-cover ${camera === 'live' ? '' : 'hidden'}`}
        />
        {camera !== 'live' && (
          <div className="flex flex-col items-center gap-2 text-muted-foreground">
            {camera === 'unavailable' ? <CameraOff className="h-16 w-16" /> : <ScanLine className="h-16 w-16" />}
            <p className="max-w-[70%] text-balance text-center text-xs">
              {camera === 'unavailable'
                ? t('mobile.scan.noCamera')
                : camera === 'native'
                  ? t('mobile.scan.nativeHint')
                  : t('mobile.scan.starting')}
            </p>
          </div>
        )}
        <div className="pointer-events-none absolute inset-8 rounded-xl border-2 border-dashed border-foreground/40" />
      </div>

      <p className="text-center text-sm text-muted-foreground">{t('mobile.login.scanHint')}</p>

      {error && <p className="text-center text-sm font-medium text-state-technical">{error}</p>}

      {camera === 'native' && (
        <button type="button" onClick={() => void openNativeScanner()}
          className="flex min-h-[72px] w-full items-center justify-center gap-2 rounded-xl bg-foreground text-base font-semibold text-background">
          <Camera className="h-5 w-5" /> {t('mobile.scan.openCamera')}
        </button>
      )}

      <button type="button" disabled={!badge} onClick={() => badge && onBadge(badge)}
        className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm font-medium disabled:text-muted-foreground">
        {badge ? `${t('mobile.login.simulate')} · ${badge.name}` : t('mobile.login.simulate')}
        <ArrowRight className="h-5 w-5 rtl:rotate-180" />
      </button>
      <button type="button" onClick={onFallback}
        className="w-full text-center text-sm font-medium text-muted-foreground underline-offset-2 hover:underline">
        {t('mobile.login.cantScan')}
      </button>
    </div>
  );
}
