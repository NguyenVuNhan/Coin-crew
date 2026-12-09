import { CAPTURE_LINE_MAGIC, CAPTURE_TEST_SOURCE } from './lineBody';

/**
 * MacroDroid `.mdr` builder for Android notification capture (#121).
 * Shape reproduced from the owner's MacroDroid 6.2.9 export
 * (`__fixtures__/owner-export.macro`), with the If inverted per spec §3
 * "Phone findings": notification → real body, Else (Test actions / Test trigger) → test body.
 * Pure: no DOM, no Node APIs.
 */

export interface AndroidCaptureApp {
  pkg: string;
  name: string;
  kind: 'bank' | 'wallet' | 'shop';
}

export const ANDROID_CAPTURE_APPS: readonly AndroidCaptureApp[] = [
  // Verified on the owner's phone (2026-12-09).
  { pkg: 'com.VCB', name: 'VCB Digibank', kind: 'bank' },
  { pkg: 'mobile.acb.com.vn', name: 'ACB ONE', kind: 'bank' },
  { pkg: 'com.mservice.momotransfer', name: 'MoMo', kind: 'wallet' },
  { pkg: 'vn.com.vng.zalopay', name: 'ZaloPay', kind: 'wallet' },
  { pkg: 'com.grabtaxi.passenger', name: 'Grab', kind: 'shop' },
  { pkg: 'com.gsm.customer', name: 'Xanh SM', kind: 'shop' },
  // From docs/superpowers/research/2026-11-29-vn-bank-notification-formats.md.
  { pkg: 'vn.com.techcombank.bb.app', name: 'Techcombank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.techcombank.mobile', name: 'Techcombank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.mbmobile', name: 'MB Bank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.mbbank', name: 'MB Bank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vpbank.neo', name: 'VPBank NEO', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vnpay.vpbankonline', name: 'VPBank NEO', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vpb.mbanking', name: 'VPBank NEO', kind: 'bank' }, // unverified on phone
  { pkg: 'com.tpb.mb.gprsandroid', name: 'TPBank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vnpay.bidv', name: 'BIDV', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vietinbank.ipay', name: 'VietinBank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vnpay.Agribank3g', name: 'Agribank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.sacombank.ewallet', name: 'Sacombank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vib.myvib2', name: 'VIB', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vnpay.hdbank', name: 'HDBank', kind: 'bank' }, // unverified on phone
  { pkg: 'vn.com.seabank.mb1', name: 'SeABank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.beeasy.toppay', name: 'ShopeePay', kind: 'wallet' }, // unverified on phone
  { pkg: 'com.shopee.vn', name: 'Shopee', kind: 'shop' }, // unverified on phone
  { pkg: 'com.samsung.android.spay', name: 'Samsung Wallet', kind: 'wallet' }, // unverified on phone
  { pkg: 'com.google.android.apps.walletnfcrel', name: 'Google Wallet', kind: 'wallet' }, // unverified on phone
];

/** Line body sent for a real notification (MacroDroid magic text). */
export const CAPTURE_MACRO_NOTIFICATION_BODY = [
  CAPTURE_LINE_MAGIC,
  '{not_app_package}',
  '{not_timestamp}',
  '{not_title}',
  '{notification}',
].join('\n');

/** Line body sent by "Test actions" / "Test trigger" (no notification). */
export const CAPTURE_MACRO_TEST_BODY = [
  CAPTURE_LINE_MAGIC,
  CAPTURE_TEST_SOURCE,
  '{system_time_ms}',
  'Thử CoinCrew',
  'Gửi thử từ MacroDroid',
].join('\n');

const NOTIFICATION_TRIGGER_NAME = 'Notification Received';
const EXPORT_APP_VERSION = 602000009;
const EXPORT_FORMAT = 2;
/** Kept from the owner's export so the output is deterministic. */
const LAST_EDITED_TIMESTAMP = 1796783177885;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

function defaultRng(): number {
  const words = new Uint32Array(2);
  crypto.getRandomValues(words);
  // 53 random bits → [0, 1)
  return (words[0]! * 2 ** 21 + (words[1]! >>> 11)) / 2 ** 53;
}

function makeIdSource(rng: () => number): () => number {
  const used = new Set<number>();
  return () => {
    for (;;) {
      // Signed integer in [-2^52, 2^52): exact as a JS number and a Java long.
      const id = Math.floor(rng() * 2 ** 53) - 2 ** 52;
      if (id !== 0 && !used.has(id)) {
        used.add(id);
        return id;
      }
    }
  };
}

function dictionary(): JsonObject {
  return { entries: [], isArray: false, variableType: 4, type: 'Dictionary' };
}

function variable(
  name: string,
  type: 1 | 2,
  opts: { workingVar: boolean; supportsInput: boolean },
): JsonObject {
  return {
    dictionary: dictionary(),
    isActionBlockWorkingVar: opts.workingVar,
    isLocalVar: true,
    isSecure: false,
    m_booleanValue: false,
    m_decimalValue: 0,
    m_intValue: 0,
    m_name: name,
    m_stringValue: '',
    m_type: type,
    supportsInput: opts.supportsInput,
    supportsOutput: true,
  };
}

const localVar = (name: string, type: 1 | 2) =>
  variable(name, type, { workingVar: true, supportsInput: false });

function item(classType: string, id: number, fields: JsonObject = {}): JsonObject {
  const { m_constraintList = [], ...rest } = fields;
  return {
    ...rest,
    disableLogging: false,
    m_SIGUID: id,
    m_classType: classType,
    m_constraintList,
    m_isDisabled: false,
    m_isOrCondition: false,
  };
}

function ifAction(id: number, constraints: JsonObject[]): JsonObject {
  return item('IfConditionAction', id, {
    childrenCollapsed: false,
    dontLogIfConditionIsFalse: false,
    m_constraintList: constraints,
  });
}

function setStringAction(id: number, varName: string, value: string): JsonObject {
  return item('SetVariableAction', id, {
    booleanDictionaryKeys: { keys: [] },
    dictionaryKeys: [],
    dictionaryOrArrayType: -1,
    existingManualKeyType: 0,
    m_booleanInvert: false,
    m_darkMode: -1,
    m_doubleRandomMax: 0,
    m_doubleRandomMin: 0,
    m_falseLabel: 'False',
    m_intExpression: false,
    m_intRandom: false,
    m_intRandomMax: 0,
    m_intRandomMin: 0,
    m_intValueDecrement: false,
    m_intValueIncrement: false,
    m_newBooleanValue: false,
    m_newDoubleValue: 0,
    m_newIntValue: 0,
    m_newStringValue: value,
    m_trueLabel: 'True',
    m_userPrompt: false,
    m_userPromptEmptyAtStart: false,
    m_userPromptPassword: false,
    m_userPromptPasswordToggle: false,
    m_userPromptShowCancel: true,
    m_userPromptStopAfterCancel: true,
    m_variable: localVar(varName, 2),
    userPromptBgColor: 2147483647,
    userPromptDialogWidthPercent: 95,
    userPromptHtmlFormat: false,
    userPromptTextColor: 2147483647,
    userPromptUseCustomColors: false,
  });
}

function intCompare(id: number, varName: string, op: 'gt' | 'lt', value: number): JsonObject {
  return item('MacroDroidVariableConstraint', id, {
    checkCase: false,
    dictionaryKeys: { keys: [] },
    dictionaryType: 1,
    enableRegex: false,
    m_booleanValue: false,
    m_doubleValue: 0,
    m_intCompareVariable: false,
    m_intGreaterThan: op === 'gt',
    m_intLessThan: op === 'lt',
    m_intNotEqual: false,
    m_intValue: value,
    m_stringComparisonType: 0,
    m_stringEqual: true,
    m_variable: variable(varName, 1, { workingVar: false, supportsInput: true }),
  });
}

function httpRequest(id: number, endpoint: string, secret: string): JsonObject {
  return item('HttpRequestAction', id, {
    requestConfig: {
      allFilesAccessPath: '',
      allowAnyCertificate: false,
      basicAuthEnabled: false,
      basicAuthPassword: '',
      basicAuthUsername: '',
      blockNextAction: true,
      clientCertEnabled: false,
      clientCertKeyStoreDisplayName: '',
      clientCertKeyStoreUri: '',
      clientCertPassword: '',
      contentBodyDynamicFileName: '',
      contentBodyFileDisplayName: '',
      contentBodyFileUri: '',
      contentBodyFolderDisplayName: '',
      contentBodyFolderUri: '',
      contentBodySource: 0,
      contentBodyText: '{lv=cc_body}',
      contentType: 'text/plain',
      followRedirects: true,
      headerParams: [{ paramName: 'Authorization', paramValue: `Bearer ${secret}` }],
      localFileUri: '',
      maxTotalDurationSeconds: 3600,
      prettifyJson: false,
      proxyEnabled: false,
      proxyHost: '',
      proxyPort: 8080,
      proxyType: 0,
      queryParams: [],
      requestTimeOutSeconds: 30,
      requestType: 1,
      returnCodeVariableName: 'cc_code',
      saveResponseAllFilesAccessPath: '',
      saveResponseFileName: '',
      saveResponseFolderPathDisplayName: '',
      saveResponseFolderPathUri: '',
      saveResponseType: 0,
      saveResponseUseAllFilesAccess: false,
      saveReturnCodeToVariable: true,
      saveReturnHeadersToVariable: false,
      urlToOpen: endpoint,
      useAllFilesAccess: false,
      useLocalFileUri: false,
      useStaticContentBodyFile: true,
    },
  });
}

/**
 * Build the JSON text of a minimal MacroDroid `.mdr` holding one CoinCrew macro.
 * `rng` returns numbers in [0, 1); it defaults to `crypto.getRandomValues`.
 */
export function buildCaptureMdr(
  args: {
    endpoint: string;
    secret: string;
    apps: readonly AndroidCaptureApp[];
    name?: string;
  },
  rng: () => number = defaultRng,
): string {
  const nextId = makeIdSource(rng);
  const macroGuid = nextId();
  const notificationTriggerId = nextId();
  const emptyTriggerId = nextId();

  const triggers: JsonObject[] = [
    item('NotificationTrigger', notificationTriggerId, {
      enableRegex: false,
      ignoreCase: true,
      m_applicationNameList: args.apps.map((app) => app.name),
      m_exactMatch: false,
      m_excludeApps: false,
      m_excludes: false,
      m_ignoreOngoing: true,
      m_option: 0,
      m_packageNameList: args.apps.map((app) => app.pkg),
      m_soundOption: 0,
      m_supressMultiples: true,
      m_textContent: '',
      matchOptionMessage: 0,
      matchOptionTitle: 0,
      separateTitleAndMessage: false,
    }),
    item('EmptyTrigger', emptyTriggerId),
  ];

  const actions: JsonObject[] = [
    // If "Trigger Fired: Notification Received": the export references the
    // selected trigger by its m_SIGUID in m_siGuidThatInvoked.
    ifAction(nextId(), [
      item('TriggerThatInvokedConstraint', nextId(), {
        m_not: false,
        m_siGuidThatInvoked: notificationTriggerId,
        m_triggerName: NOTIFICATION_TRIGGER_NAME,
      }),
    ]),
    setStringAction(nextId(), 'cc_body', CAPTURE_MACRO_NOTIFICATION_BODY),
    item('ElseAction', nextId(), { dontLogIfConditionIsFalse: false }),
    setStringAction(nextId(), 'cc_body', CAPTURE_MACRO_TEST_BODY),
    item('EndIfAction', nextId()),
    item('LoopAction', nextId(), {
      m_fixedOptionCount: 3,
      m_option: 0,
      timedDurationValue: 1,
      timedTimeUnit: 0,
      childrenCollapsed: false,
      dontLogIfConditionIsFalse: false,
    }),
    httpRequest(nextId(), args.endpoint, args.secret),
    ifAction(nextId(), [
      intCompare(nextId(), 'cc_code', 'gt', 199),
      intCompare(nextId(), 'cc_code', 'lt', 429),
    ]),
    item('BreakFromLoopAction', nextId()),
    item('EndIfAction', nextId()),
    item('PauseAction', nextId(), {
      m_delayInMilliSeconds: 0,
      m_delayInSeconds: 600,
      m_useAlarm: true,
      unitForVariables: 0,
    }),
    item('EndLoopAction', nextId()),
  ];

  const macro: JsonObject = {
    aiGenerated: 0,
    breakpoints: [],
    disabledTimestamp: 0,
    exportedActionBlocks: [],
    exportedSharedScenes: [],
    forceEvenIfNotEnabledTimestamp: 0,
    isActionBlock: false,
    isExtra: false,
    isFavourite: false,
    lastEditedTimestamp: LAST_EDITED_TIMESTAMP,
    localVariableSeparators: [],
    localVariables: [localVar('cc_body', 2), localVar('cc_code', 1)],
    localVarsAlphabetical: true,
    loggingLevel: 0,
    m_GUID: macroGuid,
    m_actionList: actions,
    m_category: 'Uncategorized',
    m_completed: true,
    m_constraintList: [],
    m_description: '',
    m_descriptionOpen: false,
    m_enabled: true,
    m_excludeLog: false,
    m_headingColor: 0,
    m_isOrCondition: false,
    m_name: args.name ?? 'CoinCrew',
    m_triggerList: triggers,
  };

  return JSON.stringify(
    { macroList: [macro], exportFormat: EXPORT_FORMAT, exportAppVersion: EXPORT_APP_VERSION },
    null,
    2,
  );
}
