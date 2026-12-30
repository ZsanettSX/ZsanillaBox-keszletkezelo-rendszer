'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import { Feedback } from '@/components/feedback';
import { SubmitButton } from '@/components/submit-button';
import type { ActionResult } from '@/lib/form';
import type { AppSettings } from '@/lib/settings';

export function SettingsForm({
  action,
  settings,
}: {
  action: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;
  settings: AppSettings;
}) {
  const [state, formAction] = useActionState(action, null);

  return (
    <form action={formAction} className="space-y-4">
      <Feedback state={state} />

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="reserveDays">
            Tartaléknapok
          </label>
          <input
            id="reserveDays"
            name="reserveDays"
            inputMode="numeric"
            defaultValue={settings.reserveDays}
            className="field"
          />
          <p className="mt-1 text-xs text-slate-500">
            Az átfutási időn felüli puffer. A javaslat ennyivel több napra rendel. Ajánlott: 14.
          </p>
        </div>

        <div>
          <label className="label" htmlFor="usageWindowDays">
            Fogyás-ablak (nap)
          </label>
          <input
            id="usageWindowDays"
            name="usageWindowDays"
            inputMode="numeric"
            defaultValue={settings.usageWindowDays}
            className="field"
          />
          <p className="mt-1 text-xs text-slate-500">
            Ennyi nap fogyásából számoljuk a napi átlagot. Rövidebb ablak gyorsabban reagál, de
            zajosabb. Ajánlott: 60.
          </p>
        </div>

        <div>
          <label className="label" htmlFor="alertCooldownDays">
            Riasztás-szünet (nap)
          </label>
          <input
            id="alertCooldownDays"
            name="alertCooldownDays"
            inputMode="numeric"
            defaultValue={settings.alertCooldownDays}
            className="field"
          />
          <p className="mt-1 text-xs text-slate-500">
            Ennyi napig nem szól újra ugyanarról az alapanyagról — kivéve, ha közben tovább
            csökkent. Ajánlott: 4.
          </p>
        </div>
      </div>

      <SubmitButton>Beállítások mentése</SubmitButton>
    </form>
  );
}

/** A napi email ki-be kapcsolása, nyaralás vagy ünnepek idejére. */
export function AlertToggleForm({
  action,
  settings,
  today,
}: {
  action: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;
  settings: AppSettings;
  today: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const [enabled, setEnabled] = useState(settings.alertsEnabled);
  const router = useRouter();

  // Mentés után friss szerver-állapotot kérünk. Enélkül a kapcsoló a mentés
  // előtti álláson maradhat, és azt mutatná, hogy megy az email, holott
  // szünetel — épp a legfontosabb információban tévesztene meg.
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  // A szerver értéke az igazság: amint megérkezik, a kapcsoló átveszi.
  useEffect(() => {
    setEnabled(settings.alertsEnabled);
  }, [settings.alertsEnabled]);

  return (
    <form action={formAction} className="space-y-4">
      <Feedback state={state} />

      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          name="alertsEnabled"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          className="mt-0.5 h-5 w-5 rounded border-slate-300 text-rose-600 focus:ring-rose-400"
        />
        <span>
          <span className="block text-sm font-medium text-slate-900">
            Napi riasztó email bekapcsolva
          </span>
          <span className="block text-xs text-slate-500">
            {enabled
              ? 'Minden reggel megérkezik, ha van alapanyag a rendelési pont alatt.'
              : 'Nem megy email. A készlet és a rendelési pontok a felületen továbbra is frissülnek.'}
          </span>
        </span>
      </label>

      {!enabled && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <label className="label" htmlFor="alertsPausedUntil">
            Kapcsold vissza magától ezen a napon
          </label>
          <input
            id="alertsPausedUntil"
            name="alertsPausedUntil"
            type="date"
            min={today}
            defaultValue={settings.alertsPausedUntil ?? ''}
            className="field w-56"
          />
          <p className="mt-2 text-xs text-amber-900">
            Ha megadod a nyaralásod utolsó napját, a riasztás másnap reggel magától újraindul. Üresen
            hagyva addig marad kikapcsolva, amíg kézzel vissza nem kapcsolod — ilyenkor könnyű
            elfelejteni, ezért az Áttekintés oldal is figyelmeztet majd rá.
          </p>
        </div>
      )}

      <SubmitButton>{enabled ? 'Bekapcsolás mentése' : 'Szüneteltetés mentése'}</SubmitButton>
    </form>
  );
}

export function TestAlertButton({ action }: { action: () => Promise<ActionResult> }) {
  const [state, formAction] = useActionState(async () => action(), null);

  return (
    <form action={formAction} className="space-y-3">
      <Feedback state={state} />
      <SubmitButton className="btn-secondary" pendingLabel="Számolás…">
        Riasztás próbafutása (email nem megy ki)
      </SubmitButton>
    </form>
  );
}
