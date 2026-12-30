import { prisma } from './db';
import { buildAlertEmail, sendAlertEmail } from './email';
import { getMaterialsToReorder, recalculate } from './inventory';
import { getSettings, pauseHasExpired, saveSettings } from './settings';
import { selectAlerts, type LastAlert } from './reorder';

export type DailyAlertResult = {
  /** Hány alapanyag van a rendelési pont alatt */
  candidates: number;
  /** Kiment-e az email */
  sent: boolean;
  /** Ha nem ment ki, miért */
  reason?: string;
  /** Mely alapanyagok váltották ki a küldést */
  triggeredBy: string[];
  /** Ki van-e kapcsolva a riasztás (szünet miatt sem ment email) */
  paused?: boolean;
};

/**
 * A napi riasztás teljes folyamata: újraszámolás → jelöltek → duplikáció-szűrés
 * → email → naplózás.
 *
 * A `dryRun` mindent kiszámol, de nem küld és nem naplóz — ezzel lehet
 * biztonságosan kipróbálni, mi menne ki.
 */
export async function runDailyAlert(options: { dryRun?: boolean } = {}): Promise<DailyAlertResult> {
  const { dryRun = false } = options;

  // Az újraszámolás akkor is lefut, ha a riasztás szünetel: a felületen így
  // mindig friss számokat lát, csak levelet nem kap.
  await recalculate();

  let settings = await getSettings();

  // A szünet lejárta magától visszakapcsolja a riasztást, hogy ne a felhasználón
  // múljon az emlékezés — egy elfelejtett kapcsoló néma kifogyást jelentene.
  if (pauseHasExpired(settings)) {
    await saveSettings({ alertsEnabled: true, alertsPausedUntil: null });
    settings = { ...settings, alertsEnabled: true, alertsPausedUntil: null };
  }

  // Próbafutásnál a szünet ellenére is kiszámoljuk, mi menne ki — így a
  // Beállítások oldalon szünet alatt is meg lehet nézni az aktuális listát.
  if (!settings.alertsEnabled && !dryRun) {
    const until = settings.alertsPausedUntil;
    return {
      candidates: (await getMaterialsToReorder()).length,
      sent: false,
      paused: true,
      reason: until
        ? `A napi riasztás szünetel ${until}-ig, ezért nem ment email.`
        : 'A napi riasztás ki van kapcsolva, ezért nem ment email.',
      triggeredBy: [],
    };
  }

  const candidates = await getMaterialsToReorder();
  if (candidates.length === 0) {
    return { candidates: 0, sent: false, reason: 'Nincs rendelési pont alatti alapanyag.', triggeredBy: [] };
  }

  // Alapanyagonként a legutóbbi riasztás — ehhez képest nézzük, csökkent-e a készlet.
  const recentLogs = await prisma.reorderLog.findMany({
    where: { rawMaterialId: { in: candidates.map((c) => c.id) } },
    orderBy: { sentAt: 'desc' },
  });
  const lastAlerts = new Map<string, LastAlert>();
  for (const log of recentLogs) {
    if (!lastAlerts.has(log.rawMaterialId)) {
      lastAlerts.set(log.rawMaterialId, { sentAt: log.sentAt, stockAtSend: log.stockAtSend });
    }
  }

  const decision = selectAlerts(
    candidates.map((c) => ({ ...c, rawMaterialId: c.id })),
    lastAlerts,
    settings.alertCooldownDays,
    new Date(),
  );

  if (!decision.shouldSend) {
    return {
      candidates: candidates.length,
      sent: false,
      reason: `Minden érintett alapanyagról ment már riasztás ${settings.alertCooldownDays} napon belül, és azóta nem csökkent tovább a készlet.`,
      triggeredBy: [],
    };
  }

  const triggeredBy = decision.triggers.map((t) => t.name);
  const email = buildAlertEmail(decision.items, process.env.APP_URL ?? 'http://localhost:3000');

  if (dryRun) {
    return {
      candidates: candidates.length,
      sent: false,
      paused: !settings.alertsEnabled,
      reason: settings.alertsEnabled
        ? 'Próbafutás (dry run) — email nem ment ki.'
        : 'Próbafutás (dry run). Figyelem: a napi riasztás jelenleg szünetel, tehát élesben sem menne ki email.',
      triggeredBy,
    };
  }

  const result = await sendAlertEmail(email);
  if (!result.sent) {
    return { candidates: candidates.length, sent: false, reason: result.reason, triggeredBy };
  }

  // Csak sikeres küldés után naplózunk, különben egy Resend-hiba után a cooldown
  // elnyomná a következő próbálkozást is.
  await prisma.reorderLog.createMany({
    data: decision.items.map((item) => ({
      rawMaterialId: item.id,
      suggestedQuantity: item.suggestedOrder,
      stockAtSend: item.currentStock,
    })),
  });

  return { candidates: candidates.length, sent: true, triggeredBy };
}
