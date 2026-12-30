import { prisma } from './db';
import {
  DEFAULT_ALERT_COOLDOWN_DAYS,
  DEFAULT_RESERVE_DAYS,
  DEFAULT_USAGE_WINDOW_DAYS,
} from './reorder';

export type AppSettings = {
  /** Extra tartaléknapok az átfutási időn felül (globális alapérték) */
  reserveDays: number;
  /** Hány nap fogyásából számoljuk a napi átlagot */
  usageWindowDays: number;
  /** Ennyi napig nem küldünk újra riasztást ugyanarra az alapanyagra */
  alertCooldownDays: number;
  /** Megy-e egyáltalán a napi riasztó email */
  alertsEnabled: boolean;
  /**
   * Ha a riasztás szünetel, eddig a napig (YYYY-MM-DD, bezárólag).
   * Ezen a napon már újra megy, és a rendszer magától visszakapcsolja.
   * null = határozatlan ideig szünetel.
   */
  alertsPausedUntil: string | null;
};

export const DEFAULT_SETTINGS: AppSettings = {
  reserveDays: DEFAULT_RESERVE_DAYS,
  usageWindowDays: DEFAULT_USAGE_WINDOW_DAYS,
  alertCooldownDays: DEFAULT_ALERT_COOLDOWN_DAYS,
  alertsEnabled: true,
  alertsPausedUntil: null,
};

const KEYS: Record<keyof AppSettings, string> = {
  reserveDays: 'reserve_days',
  usageWindowDays: 'usage_window_days',
  alertCooldownDays: 'alert_cooldown_days',
  alertsEnabled: 'alerts_enabled',
  alertsPausedUntil: 'alerts_paused_until',
};

/** A beállítások szöveges kulcs-érték párként élnek, ezért minden típust itt alakítunk. */
function serialize(key: keyof AppSettings, value: AppSettings[keyof AppSettings]): string {
  if (key === 'alertsPausedUntil') return value === null ? '' : String(value);
  return String(value);
}

export async function getSettings(): Promise<AppSettings> {
  const rows = await prisma.setting.findMany({ where: { key: { in: Object.values(KEYS) } } });
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const readNumber = (key: string, fallback: number): number => {
    const raw = map.get(key);
    if (raw === undefined) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  };

  // Hiányzó érték esetén az alapértelmezés érvényes: egy üres adatbázisban
  // a riasztás legyen bekapcsolva, ne némán kikapcsolva.
  const readBoolean = (key: string, fallback: boolean): boolean => {
    const raw = map.get(key);
    if (raw === undefined || raw === '') return fallback;
    return raw === 'true';
  };

  const readDate = (key: string): string | null => {
    const raw = map.get(key)?.trim();
    if (!raw) return null;
    return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
  };

  return {
    reserveDays: readNumber(KEYS.reserveDays, DEFAULT_SETTINGS.reserveDays),
    usageWindowDays: readNumber(KEYS.usageWindowDays, DEFAULT_SETTINGS.usageWindowDays) || 60,
    alertCooldownDays: readNumber(KEYS.alertCooldownDays, DEFAULT_SETTINGS.alertCooldownDays),
    alertsEnabled: readBoolean(KEYS.alertsEnabled, DEFAULT_SETTINGS.alertsEnabled),
    alertsPausedUntil: readDate(KEYS.alertsPausedUntil),
  };
}

export async function saveSettings(next: Partial<AppSettings>): Promise<void> {
  const entries = (Object.keys(KEYS) as Array<keyof AppSettings>)
    .filter((k) => next[k] !== undefined)
    .map((k) => ({ key: KEYS[k], value: serialize(k, next[k]!) }));

  if (entries.length === 0) return;

  await prisma.$transaction(
    entries.map((e) =>
      prisma.setting.upsert({
        where: { key: e.key },
        create: e,
        update: { value: e.value },
      }),
    ),
  );
}

/** Mai nap YYYY-MM-DD alakban, UTC szerint — ugyanúgy, ahogy a szünet dátumát tároljuk. */
export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Lejárt-e a riasztás szünete. A megadott nap még szünet, utána már megy.
 */
export function pauseHasExpired(settings: AppSettings, now: Date = new Date()): boolean {
  if (settings.alertsEnabled) return false;
  if (!settings.alertsPausedUntil) return false;
  return todayIso(now) > settings.alertsPausedUntil;
}
