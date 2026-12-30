'use server';

import { revalidatePath } from 'next/cache';
import { runDailyAlert } from '@/lib/alerts';
import { saveSettings, todayIso } from '@/lib/settings';
import { bool, FormError, int, optStr, runAction, type ActionResult } from '@/lib/form';

/**
 * A napi email ki-be kapcsolása, opcionális automatikus visszakapcsolással.
 *
 * A dátum azért fontos: egy nyaralásra kikapcsolt riasztást könnyű elfelejteni
 * visszakapcsolni, és addig némán fogyna el minden.
 */
export async function saveAlertToggleAction(
  _prev: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const alertsEnabled = bool(fd, 'alertsEnabled');
    const until = optStr(fd, 'alertsPausedUntil');

    if (alertsEnabled) {
      await saveSettings({ alertsEnabled: true, alertsPausedUntil: null });
      revalidatePath('/', 'layout');
      return 'A napi riasztás bekapcsolva. Holnap reggel újra megérkezik, ha van mit rendelni.';
    }

    if (until) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) {
        throw new FormError('A dátumot éééé-hh-nn alakban add meg.');
      }
      // Múltbeli dátummal a következő futás azonnal visszakapcsolná — ez
      // meglepetés lenne, ezért inkább szólunk.
      if (until < todayIso()) {
        throw new FormError(
          'A megadott nap már elmúlt. Adj meg jövőbeli dátumot, vagy hagyd üresen a határozatlan ideig tartó szünethez.',
        );
      }
    }

    await saveSettings({ alertsEnabled: false, alertsPausedUntil: until });
    revalidatePath('/', 'layout');

    return until
      ? `A napi riasztás szünetel. ${until} után magától újra bekapcsol.`
      : 'A napi riasztás kikapcsolva. Amíg vissza nem kapcsolod, nem megy email.';
  });
}

export async function saveSettingsAction(
  _prev: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const usageWindowDays = int(fd, 'usageWindowDays', 60, 'Fogyás-ablak');
    if (usageWindowDays < 7) {
      throw new FormError('A fogyás-ablak legalább 7 nap legyen, különben túl zajos az átlag.');
    }

    await saveSettings({
      reserveDays: int(fd, 'reserveDays', 14, 'Tartaléknapok'),
      usageWindowDays,
      alertCooldownDays: int(fd, 'alertCooldownDays', 4, 'Riasztás-szünet'),
    });

    revalidatePath('/', 'layout');
    return 'Beállítások mentve. A rendelési pontok a következő újraszámolásnál frissülnek.';
  });
}

/** Próbafutás: kiszámol mindent, de nem küld emailt és nem naplóz. */
export async function testAlertAction(): Promise<ActionResult> {
  return runAction(async () => {
    const result = await runDailyAlert({ dryRun: true });
    // Szünet alatt is kiszámoljuk a listát, de ezt oda kell írni, különben a
    // felhasználó azt hinné, élesben is kimenne a levél.
    const pausedNote = result.paused
      ? ' FIGYELEM: a napi riasztás jelenleg szünetel, tehát élesben nem menne ki email.'
      : '';

    if (result.candidates === 0) {
      return `Próbafutás kész: jelenleg egyetlen alapanyagból sem kell rendelni, így nem menne ki email.${pausedNote}`;
    }
    if (result.triggeredBy.length === 0) {
      return `Próbafutás kész: ${result.candidates} alapanyag van a rendelési pont alatt, de mindegyikről ment már riasztás — most nem menne ki email.${pausedNote}`;
    }
    return `Próbafutás kész: ${result.candidates} alapanyagról menne email. Kiváltotta: ${result.triggeredBy.join(', ')}.${pausedNote}`;
  });
}
