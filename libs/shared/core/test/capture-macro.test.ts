import { describe, expect, it } from 'vitest';
import golden from '../src/capture/__fixtures__/golden.mdr?raw';
import { parseCaptureLineBody } from '../src/capture/lineBody';
import {
  ANDROID_CAPTURE_APPS,
  CAPTURE_MACRO_NOTIFICATION_BODY,
  buildCaptureMdr,
  type AndroidCaptureApp,
} from '../src/capture/macro';

const ENDPOINT = 'https://example.invalid/api/capture/items';
const SECRET = 'cck_PLACEHOLDER_SECRET';
const APPS: AndroidCaptureApp[] = [
  { pkg: 'com.VCB', name: 'VCB Digibank', kind: 'bank' },
  { pkg: 'com.mservice.momotransfer', name: 'MoMo', kind: 'wallet' },
];

function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Obj = Record<string, any>;

function build(): string {
  return buildCaptureMdr({ endpoint: ENDPOINT, secret: SECRET, apps: APPS }, seededRng(121));
}

function collectSiguids(node: unknown, out: number[]): void {
  if (Array.isArray(node)) {
    for (const child of node) collectSiguids(child, out);
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'm_SIGUID') out.push(value as number);
      else collectSiguids(value, out);
    }
  }
}

describe('buildCaptureMdr', () => {
  it('matches the golden .mdr for a seeded rng and 2 apps', () => {
    expect(JSON.parse(build())).toEqual(JSON.parse(golden));
  });

  it('holds exactly one macro with the given packages and names in order', () => {
    const mdr = JSON.parse(build()) as Obj;
    expect(mdr.exportFormat).toBe(2);
    expect(mdr.exportAppVersion).toBe(602000009);
    expect(mdr.macroList).toHaveLength(1);
    const macro = mdr.macroList[0] as Obj;
    expect(macro.m_name).toBe('CoinCrew');
    expect(macro.m_enabled).toBe(true);
    const trigger = (macro.m_triggerList as Obj[]).find(
      (t) => t.m_classType === 'NotificationTrigger',
    )!;
    expect(trigger.m_packageNameList).toEqual(['com.VCB', 'com.mservice.momotransfer']);
    expect(trigger.m_applicationNameList).toEqual(['VCB Digibank', 'MoMo']);
    expect(trigger.m_ignoreOngoing).toBe(true);
    expect(trigger.m_supressMultiples).toBe(true);
    expect((macro.m_triggerList as Obj[]).some((t) => t.m_classType === 'EmptyTrigger')).toBe(
      true,
    );
  });

  it('uses the given name when set', () => {
    const mdr = JSON.parse(
      buildCaptureMdr({ endpoint: ENDPOINT, secret: SECRET, apps: APPS, name: 'Mine' }),
    ) as Obj;
    expect(mdr.macroList[0].m_name).toBe('Mine');
  });

  it('contains the secret exactly once, as the Bearer header', () => {
    const text = build();
    expect(text.split(SECRET).length - 1).toBe(1);
    const http = (JSON.parse(text).macroList[0].m_actionList as Obj[]).find(
      (a) => a.m_classType === 'HttpRequestAction',
    )!;
    expect(http.requestConfig.headerParams).toEqual([
      { paramName: 'Authorization', paramValue: `Bearer ${SECRET}` },
    ]);
    expect(http.requestConfig.urlToOpen).toBe(ENDPOINT);
    expect(http.requestConfig.contentBodyText).toBe('{lv=cc_body}');
    expect(http.requestConfig.contentType).toBe('text/plain');
  });

  it('inverts the If: notification trigger → real body, Else → cc.test body', () => {
    const macro = JSON.parse(build()).macroList[0] as Obj;
    const actions = macro.m_actionList as Obj[];
    const trigger = (macro.m_triggerList as Obj[]).find(
      (t) => t.m_classType === 'NotificationTrigger',
    )!;
    expect(actions[0]!.m_classType).toBe('IfConditionAction');
    const cond = actions[0]!.m_constraintList[0] as Obj;
    expect(cond.m_classType).toBe('TriggerThatInvokedConstraint');
    expect(cond.m_siGuidThatInvoked).toBe(trigger.m_SIGUID);
    expect(actions[1]!.m_newStringValue).toBe(CAPTURE_MACRO_NOTIFICATION_BODY);
    expect(actions[2]!.m_classType).toBe('ElseAction');
    expect(actions[3]!.m_classType).toBe('SetVariableAction');
    expect((actions[3]!.m_newStringValue as string).split('\n')[1]).toBe('cc.test');
  });

  it('gives every m_SIGUID a unique safe integer', () => {
    const ids: number[] = [];
    collectSiguids(JSON.parse(build()), ids);
    expect(ids.length).toBeGreaterThan(10);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(Number.isSafeInteger(id)).toBe(true);
  });

  it('works with the default crypto rng', () => {
    const ids: number[] = [];
    collectSiguids(JSON.parse(buildCaptureMdr({ endpoint: ENDPOINT, secret: SECRET, apps: APPS })), ids);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(Number.isSafeInteger(id)).toBe(true);
  });

  it('round-trips the notification body template through parseCaptureLineBody', async () => {
    const epochMs = 1796783743329;
    const text = 'TK 0011****1234 -85,000VND\nND: "Cafe" và bánh, 100%';
    const body = CAPTURE_MACRO_NOTIFICATION_BODY.replace('{not_app_package}', 'com.VCB')
      .replace('{not_timestamp}', String(epochMs))
      .replace('{not_title}', 'VCB Digibank')
      .replace('{notification}', text);
    const parsed = await parseCaptureLineBody(body);
    expect(parsed).not.toBeNull();
    expect(parsed!.source).toBe('com.VCB');
    expect(parsed!.occurredAt).toBe(new Date(epochMs).toISOString());
    expect(parsed!.rawText).toBe(`VCB Digibank\n${text}`);
  });
});

describe('ANDROID_CAPTURE_APPS', () => {
  it('has unique, well-formed package names', () => {
    const pkgs = ANDROID_CAPTURE_APPS.map((app) => app.pkg);
    expect(new Set(pkgs).size).toBe(pkgs.length);
    for (const pkg of pkgs) expect(pkg).toMatch(/^[a-zA-Z][a-zA-Z0-9_.]+$/);
  });
});
