/**
 * Measure of visits and progression, with OpenObserve RUM (self-hosted at rum.mornati.net).
 *
 * The SDK is bundled with the game and loaded from the site's own origin, only once the measure
 * starts. It never starts without a token (local development, forks), for robots and headless
 * browsers, when the browser asks not to be tracked (Do Not Track, Global Privacy Control), or when
 * the player switched it off in the settings. No cookie: the session id lives in local storage.
 * No session replay, no click capture: what the player types in the terminal or the chat is never
 * sent. Progression is a few named actions whose attributes are ids and numbers chosen here, never
 * free text. This module touches neither the DOM nor the engine, so it can be tested on its own.
 */
import type { RumEvent, RumInitConfiguration } from '@openobserve/browser-rum-slim';

/** The part of the SDK the game uses. */
export interface RumApi {
  init(config: RumInitConfiguration): void;
  addAction(name: string, context?: object): void;
  setTrackingConsent(consent: 'granted' | 'not-granted'): void;
}

/** What the browser says about itself, read once at startup. */
export interface BrowserSignals {
  userAgent: string;
  webdriver?: boolean | undefined;
  doNotTrack?: string | null | undefined;
  globalPrivacyControl?: boolean | undefined;
}

export interface StartOptions {
  /** Public, write-only RUM token, given at build time. Empty: nothing is measured. */
  token: string | undefined;
  version?: string | undefined;
  signals: BrowserSignals;
  /** The player switched the measure off in the settings. */
  optedOut: boolean;
  /** Loads the SDK. Tests pass a fake one. */
  load?: () => Promise<RumApi>;
}

export const RUM_SITE = 'rum.mornati.net';

const BOT =
  /bot|crawl|spider|slurp|meta-(webindexer|externalagent)|facebookexternalhit|bytespider|headlesschrome|lighthouse|pagespeed|preview/i;

/** A robot, an automated browser, or a browser that asks not to be tracked. */
export function mustNotMeasure(s: BrowserSignals): boolean {
  return (
    s.webdriver === true || BOT.test(s.userAgent) || s.doNotTrack === '1' || s.globalPrivacyControl === true
  );
}

/** An address without its query string and fragment, where a typed value could hide. */
export function stripUrl(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

/** Only the `at …` lines of a stack: its first lines repeat the error's message. */
export function stackFrames(stack: string): string {
  return stack
    .split('\n')
    .filter((line) => /^\s*at\s/.test(line) || /@.*:\d+:\d+$/.test(line))
    .join('\n');
}

export const REDACTED = '[redacted]';

type Mutable = Record<string, unknown>;
const obj = (v: unknown): Mutable | undefined => (v && typeof v === 'object' ? (v as Mutable) : undefined);

/**
 * Last look at every event before it leaves. Returns false to drop it.
 * - view, referrer, resource and error addresses lose their query string and fragment;
 * - an error keeps its type, source and stack frames, but its message is replaced, since it may
 *   quote a command or a reply; an error with chained causes (whose messages cannot be replaced)
 *   is dropped;
 * - only the game's own named actions go out: any other action (a click) is dropped.
 */
export function scrub(event: RumEvent): boolean {
  const e = event as unknown as Mutable;
  const view = obj(e.view);
  if (view) {
    if (typeof view.url === 'string') view.url = stripUrl(view.url);
    if (typeof view.referrer === 'string') view.referrer = stripUrl(view.referrer);
    const lcp = obj(obj(view.performance)?.lcp);
    if (lcp && typeof lcp.resource_url === 'string') lcp.resource_url = stripUrl(lcp.resource_url);
  }
  const resource = obj(e.resource);
  if (e.type === 'resource' && resource && typeof resource.url === 'string')
    resource.url = stripUrl(resource.url);
  const error = obj(e.error);
  if (e.type === 'error' && error) {
    if (Array.isArray(error.causes) && error.causes.length) return false;
    error.message = REDACTED;
    if (typeof error.stack === 'string') error.stack = stackFrames(error.stack);
    if (typeof error.handling_stack === 'string') error.handling_stack = stackFrames(error.handling_stack);
    const res = obj(error.resource);
    if (res && typeof res.url === 'string') res.url = stripUrl(res.url);
  }
  if (e.type === 'action' && obj(e.action)?.type !== 'custom') return false;
  return true;
}

export function rumConfig(token: string, version?: string): RumInitConfiguration {
  return {
    clientToken: token,
    applicationId: 'breach-game',
    site: RUM_SITE,
    organizationIdentifier: 'default',
    service: 'breach-game',
    env: 'production',
    ...(version ? { version } : {}),
    sessionSampleRate: 100,
    sessionReplaySampleRate: 0,
    telemetrySampleRate: 0,
    // No cookie: the session id is kept in local storage. No lasting visitor id beside it.
    sessionPersistence: 'local-storage',
    trackAnonymousUser: false,
    // No click capture: an action name would be read from what the player clicked or typed.
    trackUserInteractions: false,
    trackResources: true,
    trackLongTasks: true,
    defaultPrivacyLevel: 'mask',
    // Plain requests: compression would need a worker built from a blob, which the CSP forbids.
    compressIntakeRequests: false,
    trackingConsent: 'granted',
    beforeSend: (event) => scrub(event),
  };
}

const loadSdk = async (): Promise<RumApi> =>
  (await import('@openobserve/browser-rum-slim')).openobserveRum as unknown as RumApi;

let options: StartOptions | null = null;
let rum: RumApi | null = null;
let loading: Promise<RumApi | null> | null = null;
let queue: [string, object][] = [];

async function boot(o: StartOptions): Promise<RumApi | null> {
  loading ??= (async () => {
    try {
      const api = await (o.load ?? loadSdk)();
      // The player may have turned the measure off while the SDK was loading.
      api.init({
        ...rumConfig(o.token!, o.version),
        trackingConsent: options?.optedOut ? 'not-granted' : 'granted',
      });
      rum = api;
      for (const [name, context] of queue) if (!options?.optedOut) api.addAction(name, context);
      queue = [];
      return api;
    } catch {
      return null; // The measure is never worth breaking the game for.
    }
  })();
  return loading;
}

/**
 * Start the measure if it may start. Returns whether it is running. Called once, at startup.
 */
export async function startAnalytics(o: StartOptions): Promise<boolean> {
  if (!o.token || mustNotMeasure(o.signals)) return false;
  options = { ...o };
  if (o.optedOut) return false;
  return (await boot(options)) !== null;
}

/** The player switched the measure off or back on in the settings. */
export function setAnalyticsOptOut(optedOut: boolean) {
  if (!options || options.optedOut === optedOut) return;
  options.optedOut = optedOut;
  if (optedOut) {
    queue = [];
    rum?.setTrackingConsent('not-granted');
  } else if (rum) rum.setTrackingConsent('granted');
  else void boot(options);
}

/** Whether the measure may send anything right now. */
export const measuring = () => !!options && !options.optedOut;

export type Attr = string | number | boolean;

/** Send a named action. Does nothing when the measure is not running. */
export function track(name: ActionName, context: Record<string, Attr | undefined>) {
  if (!measuring()) return;
  const clean = Object.fromEntries(Object.entries(context).filter(([, v]) => v !== undefined));
  if (rum) rum.addAction(name, clean);
  else if (queue.length < 20) queue.push([name, clean]);
}

/** Forget everything, for tests. */
export function resetAnalytics() {
  options = null;
  rum = null;
  loading = null;
  queue = [];
}

/* ---------- progression ---------- */

export type ActionName =
  | 'mission_start'
  | 'mission_resume'
  | 'mission_complete'
  | 'mission_fail'
  | 'mission_abandon'
  | 'defense_complete'
  | 'language_change'
  | 'brain_mode';

/** How the running game was started, as the session knows it. */
export interface Play {
  /** campaign, season, replay (a mission played alone) or community (a community or imported pack). */
  play: 'campaign' | 'season' | 'replay' | 'community';
  /** What kind of content the mission is. */
  kind: 'mission' | 'training' | 'community' | 'local';
  /** `campaign` for season 1, a season's id, or undefined. */
  season?: string | undefined;
  /** The pack the save belongs to: the season or series, or the mission itself. */
  pack?: string | undefined;
}

/** What the progression actions read from the running game. */
export interface Progress {
  mission: string;
  version?: string | undefined;
  guidance: string;
  locale: string;
  hintsUsed: number;
}

/**
 * The attributes shared by every progression action. An imported file is the player's own: its ids
 * are not sent, only that it was one.
 */
export function missionContext(play: Play, p: Progress): Record<string, Attr | undefined> {
  const own = play.kind === 'local';
  return {
    mission_id: own ? undefined : p.mission,
    mission_version: own ? undefined : p.version,
    pack_id: own ? undefined : play.pack,
    season: play.season,
    kind: play.kind,
    play: play.play,
    guidance: p.guidance,
    locale: p.locale,
  };
}

let clock: { mission: string; since: number; resumed: boolean } | null = null;

const seconds = (since: number, now: number) => Math.max(0, Math.round((now - since) / 1000));

/** A mission started live (`resumed` false), or a save resumed in the middle of one. */
export function missionStarted(play: Play, p: Progress, resumed = false, now = Date.now()) {
  clock = { mission: p.mission, since: now, resumed };
  track(resumed ? 'mission_resume' : 'mission_start', missionContext(play, p));
}

/** Time spent on the mission in this page, and whether it began before it (a resumed save). */
function timing(p: Progress, now: number) {
  const mine = clock?.mission === p.mission ? clock : null;
  return { duration_s: mine ? seconds(mine.since, now) : undefined, resumed: mine?.resumed };
}

export function missionCompleted(play: Play, p: Progress, score: number, now = Date.now()) {
  track('mission_complete', {
    ...missionContext(play, p),
    ...timing(p, now),
    score,
    hints_used: p.hintsUsed,
  });
}

export function missionFailed(play: Play, p: Progress, now = Date.now()) {
  track('mission_fail', { ...missionContext(play, p), ...timing(p, now), hints_used: p.hintsUsed });
}

/** The player left the desktop before the mission was finished. */
export function missionAbandoned(play: Play, p: Progress, now = Date.now()) {
  track('mission_abandon', { ...missionContext(play, p), ...timing(p, now), hints_used: p.hintsUsed });
  clock = null;
}

export function defenseCompleted(play: Play, p: Progress, points: number) {
  track('defense_complete', { ...missionContext(play, p), points });
}

export function languageChanged(from: string, to: string) {
  track('language_change', { from, to });
}

/** Which brain gives the characters their words. Never the key: only what it is used for. */
export interface BrainMode {
  brain: 'script' | 'webllm' | 'gateway' | 'byok';
  hear?: boolean;
  voice?: boolean;
  hear_model?: string | undefined;
  voice_model?: string | undefined;
}

export function brainModeChanged(mode: BrainMode) {
  track('brain_mode', { ...mode });
}
