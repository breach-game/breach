import type { RumEvent } from '@openobserve/browser-rum-slim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type BrowserSignals,
  brainModeChanged,
  languageChanged,
  missionAbandoned,
  missionCompleted,
  missionContext,
  missionStarted,
  mustNotMeasure,
  type Play,
  type Progress,
  REDACTED,
  type RumApi,
  resetAnalytics,
  rumConfig,
  scrub,
  setAnalyticsOptOut,
  stackFrames,
  startAnalytics,
  stripUrl,
  track,
} from '../src/analytics.ts';
import { brainMode } from '../src/brain.ts';

const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
const human: BrowserSignals = { userAgent: FIREFOX, webdriver: false, doNotTrack: null };

function fakeRum() {
  const api = {
    init: vi.fn(),
    addAction: vi.fn(),
    setTrackingConsent: vi.fn(),
  } satisfies RumApi;
  return { api, load: vi.fn(async () => api) };
}

afterEach(() => resetAnalytics());

describe('starting the measure', () => {
  it('loads nothing without a token', async () => {
    const { api, load } = fakeRum();
    expect(await startAnalytics({ token: '', signals: human, optedOut: false, load })).toBe(false);
    expect(await startAnalytics({ token: undefined, signals: human, optedOut: false, load })).toBe(false);
    expect(load).not.toHaveBeenCalled();
    track('mission_start', { mission_id: 'm1' });
    expect(api.addAction).not.toHaveBeenCalled();
  });

  it('starts with a token, once, with the expected configuration', async () => {
    const { api, load } = fakeRum();
    expect(
      await startAnalytics({ token: 'pub', version: 'abc', signals: human, optedOut: false, load }),
    ).toBe(true);
    expect(api.init).toHaveBeenCalledTimes(1);
    const config = api.init.mock.calls[0]![0];
    expect(config).toMatchObject({
      clientToken: 'pub',
      applicationId: 'breach-game',
      site: 'rum.mornati.net',
      organizationIdentifier: 'default',
      service: 'breach-game',
      env: 'production',
      version: 'abc',
      sessionSampleRate: 100,
      sessionReplaySampleRate: 0,
      telemetrySampleRate: 0,
      sessionPersistence: 'local-storage',
      trackUserInteractions: false,
      trackResources: true,
      trackLongTasks: true,
      defaultPrivacyLevel: 'mask',
      compressIntakeRequests: false,
    });
  });

  it.each<[string, BrowserSignals]>([
    ['webdriver', { ...human, webdriver: true }],
    ['Do Not Track', { ...human, doNotTrack: '1' }],
    ['Global Privacy Control', { ...human, globalPrivacyControl: true }],
    ['Googlebot', { userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }],
    ['headless Chrome', { userAgent: 'Mozilla/5.0 HeadlessChrome/140.0.0.0 Safari/537.36' }],
    ['Lighthouse', { userAgent: 'Mozilla/5.0 Chrome/140.0 Safari/537.36 Chrome-Lighthouse' }],
    ['a link preview', { userAgent: 'facebookexternalhit/1.1' }],
    ['Meta crawler', { userAgent: 'meta-externalagent/1.1' }],
    ['Bytespider', { userAgent: 'Mozilla/5.0 (compatible; Bytespider)' }],
  ])('never starts for %s', async (_, signals) => {
    const { load } = fakeRum();
    expect(mustNotMeasure(signals)).toBe(true);
    expect(await startAnalytics({ token: 'pub', signals, optedOut: false, load })).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  it('lets an ordinary browser through', () => {
    expect(mustNotMeasure(human)).toBe(false);
    expect(mustNotMeasure({ ...human, doNotTrack: '0', globalPrivacyControl: false })).toBe(false);
  });

  it('waits for the player when they switched it off, and stops when they do', async () => {
    const { api, load } = fakeRum();
    expect(await startAnalytics({ token: 'pub', signals: human, optedOut: true, load })).toBe(false);
    expect(load).not.toHaveBeenCalled();
    track('language_change', { from: 'fr', to: 'en' });
    setAnalyticsOptOut(false);
    await vi.waitFor(() => expect(api.init).toHaveBeenCalledTimes(1));
    track('language_change', { from: 'en', to: 'fr' });
    expect(api.addAction).toHaveBeenCalledTimes(1);
    setAnalyticsOptOut(true);
    expect(api.setTrackingConsent).toHaveBeenCalledWith('not-granted');
    track('language_change', { from: 'fr', to: 'en' });
    expect(api.addAction).toHaveBeenCalledTimes(1);
    setAnalyticsOptOut(false);
    expect(api.setTrackingConsent).toHaveBeenLastCalledWith('granted');
    expect(api.init).toHaveBeenCalledTimes(1);
  });

  it('starts with consent refused when the player switched it off while the SDK loaded', async () => {
    let release: (api: RumApi) => void = () => {};
    const { api } = fakeRum();
    const load = () => new Promise<RumApi>((resolve) => (release = resolve));
    const running = startAnalytics({ token: 'pub', signals: human, optedOut: false, load });
    setAnalyticsOptOut(true);
    track('language_change', { from: 'fr', to: 'en' });
    release(api);
    await running;
    expect(api.init.mock.calls[0]![0]).toMatchObject({ trackingConsent: 'not-granted' });
    expect(api.addAction).not.toHaveBeenCalled();
  });

  it('cannot be switched on by the settings when the browser said no', async () => {
    const { load } = fakeRum();
    await startAnalytics({ token: 'pub', signals: { ...human, doNotTrack: '1' }, optedOut: true, load });
    setAnalyticsOptOut(false);
    expect(load).not.toHaveBeenCalled();
  });

  it('never breaks the game when the SDK fails to load', async () => {
    const load = vi.fn(async (): Promise<RumApi> => {
      throw new Error('offline');
    });
    expect(await startAnalytics({ token: 'pub', signals: human, optedOut: false, load })).toBe(false);
    expect(() => track('mission_start', {})).not.toThrow();
  });
});

describe('beforeSend', () => {
  const ev = (e: object) => e as unknown as RumEvent;

  it('strips query strings and fragments from addresses', () => {
    expect(stripUrl('https://breach-game.github.io/breach/?q=nmap#x')).toBe(
      'https://breach-game.github.io/breach/',
    );
    expect(stripUrl('https://a.example/p#frag')).toBe('https://a.example/p');
    expect(stripUrl('https://a.example/p')).toBe('https://a.example/p');
    const view = ev({
      type: 'view',
      view: { url: 'https://g.example/breach/?cmd=ls#t', referrer: 'https://s.example/?q=secret' },
    });
    expect(scrub(view)).toBe(true);
    expect(view).toMatchObject({
      view: { url: 'https://g.example/breach/', referrer: 'https://s.example/' },
    });
    const res = ev({ type: 'resource', resource: { url: 'https://g.example/packs/index.json?v=1' } });
    scrub(res);
    expect(res).toMatchObject({ resource: { url: 'https://g.example/packs/index.json' } });
  });

  it('replaces error messages and keeps only stack frames', () => {
    const error = ev({
      type: 'error',
      view: { url: 'https://g.example/' },
      error: {
        type: 'TypeError',
        source: 'source',
        message: 'cat /etc/shadow failed: hunter2',
        stack:
          'TypeError: cat /etc/shadow failed: hunter2\n    at run (https://g.example/assets/a.js:1:2)\n    at go (https://g.example/assets/a.js:3:4)',
      },
    });
    expect(scrub(error)).toBe(true);
    const e = (error as unknown as { error: Record<string, string> }).error;
    expect(e.message).toBe(REDACTED);
    expect(e.type).toBe('TypeError');
    expect(e.source).toBe('source');
    expect(e.stack).not.toContain('hunter2');
    expect(e.stack).toContain('at run (https://g.example/assets/a.js:1:2)');
    expect(stackFrames('Error: x\nrun@https://g.example/a.js:1:2')).toBe('run@https://g.example/a.js:1:2');
  });

  it('drops errors with chained causes and actions that are not the game’s own', () => {
    expect(scrub(ev({ type: 'error', error: { message: 'x', causes: [{ message: 'typed text' }] } }))).toBe(
      false,
    );
    expect(scrub(ev({ type: 'action', action: { type: 'click', target: { name: 'ls -la' } } }))).toBe(false);
    expect(scrub(ev({ type: 'action', action: { type: 'custom', target: { name: 'mission_start' } } }))).toBe(
      true,
    );
    expect(scrub(ev({ type: 'long_task', long_task: { duration: 1 } }))).toBe(true);
  });

  it('is the configured beforeSend', () => {
    const config = rumConfig('pub');
    const view = ev({ type: 'view', view: { url: 'https://g.example/?a=1' } });
    expect(config.beforeSend?.(view, {} as never)).toBe(true);
    expect(view).toMatchObject({ view: { url: 'https://g.example/' } });
  });
});

describe('progression actions', () => {
  const campaign: Play = { play: 'campaign', kind: 'mission', season: 'campaign', pack: 'campaign' };
  const progress: Progress = {
    mission: 'breach.m01',
    version: '1.2.0',
    guidance: 'guided',
    locale: 'fr',
    hintsUsed: 0,
  };

  async function started() {
    const { api, load } = fakeRum();
    await startAnalytics({ token: 'pub', signals: human, optedOut: false, load });
    return api;
  }

  it('sends ids and numbers only', async () => {
    const api = await started();
    missionStarted(campaign, progress, false, 1_000);
    missionCompleted(campaign, { ...progress, hintsUsed: 2 }, 340, 91_400);
    expect(api.addAction.mock.calls).toEqual([
      [
        'mission_start',
        {
          mission_id: 'breach.m01',
          mission_version: '1.2.0',
          pack_id: 'campaign',
          season: 'campaign',
          kind: 'mission',
          play: 'campaign',
          guidance: 'guided',
          locale: 'fr',
        },
      ],
      [
        'mission_complete',
        {
          mission_id: 'breach.m01',
          mission_version: '1.2.0',
          pack_id: 'campaign',
          season: 'campaign',
          kind: 'mission',
          play: 'campaign',
          guidance: 'guided',
          locale: 'fr',
          duration_s: 90,
          resumed: false,
          score: 340,
          hints_used: 2,
        },
      ],
    ]);
  });

  it('marks a resumed mission and an abandon', async () => {
    const api = await started();
    const training: Play = { play: 'replay', kind: 'training', pack: 'breach.t01' };
    missionStarted(training, { ...progress, mission: 'breach.t01' }, true, 0);
    missionAbandoned(training, { ...progress, mission: 'breach.t01', hintsUsed: 1 }, 30_000);
    expect(api.addAction.mock.calls.map((c) => c[0])).toEqual(['mission_resume', 'mission_abandon']);
    expect(api.addAction.mock.calls[1]![1]).toMatchObject({
      mission_id: 'breach.t01',
      kind: 'training',
      play: 'replay',
      duration_s: 30,
      resumed: true,
      hints_used: 1,
    });
    expect(api.addAction.mock.calls[1]![1]).not.toHaveProperty('season');
  });

  it('never sends the ids of a file the player imported', () => {
    const local: Play = { play: 'community', kind: 'local', pack: 'my-own-pack' };
    const context = missionContext(local, { ...progress, mission: 'my-secret-mission' });
    expect(JSON.stringify(context)).not.toContain('my-');
    expect(context.kind).toBe('local');
  });

  it('sends language and brain changes, never a key', async () => {
    const api = await started();
    languageChanged('fr', 'en');
    brainModeChanged({ brain: 'byok', hear: true, voice: false, hear_model: 'claude-haiku-5-5' });
    brainModeChanged({ brain: 'script' });
    expect(api.addAction.mock.calls).toEqual([
      ['language_change', { from: 'fr', to: 'en' }],
      ['brain_mode', { brain: 'byok', hear: true, voice: false, hear_model: 'claude-haiku-5-5' }],
      ['brain_mode', { brain: 'script' }],
    ]);
  });

  it('describes the brain without its key', () => {
    const on = { on: true, model: 'claude-haiku-5-5' as const };
    const off = { on: false, model: 'claude-opus-5-5' as const };
    expect(brainMode({ key: '', remember: false, hear: on, voice: on })).toEqual({ brain: 'script' });
    expect(brainMode({ key: 'sk-ant-secret', remember: true, hear: off, voice: off })).toEqual({
      brain: 'script',
    });
    const mode = brainMode({ key: 'sk-ant-secret', remember: true, hear: on, voice: off });
    expect(mode).toMatchObject({ brain: 'byok', hear: true, voice: false, hear_model: 'claude-haiku-5-5' });
    expect(JSON.stringify(mode)).not.toContain('sk-ant');
  });

  it('keeps actions sent while the SDK loads', async () => {
    let release: (api: RumApi) => void = () => {};
    const { api } = fakeRum();
    const load = () => new Promise<RumApi>((resolve) => (release = resolve));
    const running = startAnalytics({ token: 'pub', signals: human, optedOut: false, load });
    languageChanged('en', 'fr');
    release(api);
    expect(await running).toBe(true);
    expect(api.addAction).toHaveBeenCalledWith('language_change', { from: 'en', to: 'fr' });
  });
});
