import { readFileSync } from 'node:fs';
import {
  COMPANY_FORM_TOKENS,
  DATEV_MANDATE_FIELDS,
  GWG_MANDATE_FIELDS,
  MANDATE_FIELD_OWNER,
  DEFAULT_RISK_GROUPS,
  DISCREPANCY_RECHECK_DAYS,
  DUNNING_STEPS,
  LEGAL_FORMS,
  MAX_ACKNOWLEDGED,
  MAX_CLARIFICATION_KEY_LENGTH,
  MAX_CLARIFICATION_MANDATE_PARTIES,
  MAX_CLARIFICATION_DROPPED,
  MAX_CLARIFICATION_PARTIES,
  MAX_DROPPED_RELATIONS,
  MAX_CLARIFICATION_QUESTIONS,
  MAX_CLARIFICATION_RELATIONS,
  MAX_CLARIFICATION_UNSCREENED,
  CLARIFY_PAGE_SIZE,
  CLARIFY_ENTRY_KINDS,
  PART_NAMES,
  EDIT_REASON_MIN_ALNUM,
  MAX_AUDIT_AFFECTED_SAMPLE,
  MAX_RISK_GROUP_ID_LENGTH,
  MAX_RISK_GROUP_NAME_LENGTH,
  ID_STATUS_TRANSITIONS,
  ID_STATUS_REGRESSIONS,
  EDIT_NOTE_CODES,
  MAX_ISSUES,
  MAX_SCREENING_FILE_CHARS,
  SCREENING_ORIGIN_SAMPLE,
  FORM_ENTRY_KINDS,
  MAX_ISSUE_TEXT,
  MERGE_ISSUE_KINDS,
  MERGE_SCOPES,
  DEFAULT_MERGE_SCOPE,
  MAX_AUDIT_LOG,
  DUE_SOON_DAYS,
  MAX_AUDIT_REPORT_CHARS,
  AUDIT_LISTS,
  AUDIT_PERIOD,
  MAX_AUDIT_LOG_CHARS,
  MAX_AUDIT_LOG_DATA_KEYS,
  MAX_AUDIT_LOG_DATA_TEXT,
  MAX_AUDIT_LOG_JSON,
  MAX_AUDIT_LOG_TEXT,
  MAX_BACKUP_CHARS,
  MAX_BACKUP_BYTES,
  MAX_AUDIT_ARCHIVE_BYTES,
  BACKUP_WARN_DAYS,
  LOG_WARN_FRACTION,
  BACKUP_ENTRY_KINDS,
  MAX_RISK_GROUPS,
  MAX_STATE_MANDATES,
  MAX_STATE_PART_CHARS,
  MAX_STORE_KEY_LENGTH,
  MAX_ALIASES_PER_FORM,
  MAX_ALIAS_LENGTH,
  MAX_CUSTOM_FORMS,
  MAX_FORM_KEY_LENGTH,
  MAX_FORM_REASON_LENGTH,
  MAX_LEGAL_FORM_FILE_CHARS,
  MAX_ACKNOWLEDGE_LOGS,
  MAX_DECISION_FILE_CHARS,
  MAX_DECISIONS,
  MAX_CHAIN_DEPTH,
  MAX_DEPENDS_ON,
  MAX_FIELD_LENGTH,
  MAX_FINGERPRINT_LENGTH,
  MAX_IMPORT_CHARS,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_PERSON_ROWS,
  MAX_IMPORT_ROWS,
  MAX_KIND_LENGTH,
  MAX_LEGAL_FORM_QUESTION_EXAMPLES,
  MAX_KIND_RULES,
  MAX_NAME_LENGTH,
  MAX_NAME_TOKENS,
  MAX_PERSON_KEY_LENGTH,
  RETENTION_YEARS,
  REVIEW_INTERVAL_MONTHS,
  SANCTION_THRESHOLDS,
  type Reason,
} from '../src/logic/index.ts';

const html = readFileSync(new URL('../docs/data-model.html', import.meta.url), 'utf8');

// Every member of the union must be listed here, or this file does not compile.
const REASONS: Record<Reason, true> = {
  'bad-date': true,
  'bad-id': true,
  'unknown-legal-form': true,
  'unknown-risk-group': true,
  'bad-risk-reason': true,
  'bad-status': true,
  'bad-end': true,
  'bad-quote': true,
  'bad-row-width': true,
  'bad-separator': true,
  'bad-header': true,
  'too-large': true,
  'bad-role': true,
  'not-natural-person': true,
  'unknown-mandate': true,
  'duplicate-id': true,
  'fetch-failed': true,
  'bad-response': true,
  'ambiguous-relationship': true,
  'bad-decision': true,
  'core-role-rule': true,
  'needs-confirmation': true,
  'bad-form': true,
  'bad-form-reason': true,
  'duplicate-form': true,
  'alias-collision': true,
  'builtin-form': true,
  'form-in-use': true,
  'stale-state': true,
  'storage-failed': true,
  'storage-full': true,
  'bad-checksum': true,
  'field-not-editable': true,
  'bad-transition': true,
  'bad-edit-reason': true,
  'bad-risk-group': true,
  'group-in-use': true,
  'retention-not-reached': true,
  'bad-sanction-list': true,
  'bad-sanction-decision': true,
};

describe('docs/data-model.html against the code', () => {
  it('lists every error code', () => {
    for (const code of Object.keys(REASONS)) expect(html).toContain(`<td>${code}</td>`);
  });
  it('lists every configuration number with its value', () => {
    const rows: [string, number][] = [
      ...Object.entries(REVIEW_INTERVAL_MONTHS).map(([k, v]): [string, number] => [
        `REVIEW_INTERVAL_MONTHS.${k}`,
        v,
      ]),
      ...DUNNING_STEPS.map((s): [string, number] => [`DUNNING_STEPS.${s.stage}`, s.day]),
      ['RETENTION_YEARS', RETENTION_YEARS],
      ['DISCREPANCY_RECHECK_DAYS', DISCREPANCY_RECHECK_DAYS],
      ['SANCTION_THRESHOLDS.possible', SANCTION_THRESHOLDS.possible],
      ['SANCTION_THRESHOLDS.strong', SANCTION_THRESHOLDS.strong],
      ['MAX_NAME_LENGTH', MAX_NAME_LENGTH],
      ['MAX_NAME_TOKENS', MAX_NAME_TOKENS],
      ['MAX_IMPORT_CHARS', MAX_IMPORT_CHARS],
      ['MAX_IMPORT_ROWS', MAX_IMPORT_ROWS],
      ['MAX_IMPORT_PERSON_ROWS', MAX_IMPORT_PERSON_ROWS],
      ['MAX_LEGAL_FORM_QUESTION_EXAMPLES', MAX_LEGAL_FORM_QUESTION_EXAMPLES],
      ['MAX_CUSTOM_FORMS', MAX_CUSTOM_FORMS],
      ['MAX_ALIASES_PER_FORM', MAX_ALIASES_PER_FORM],
      ['MAX_ALIAS_LENGTH', MAX_ALIAS_LENGTH],
      ['MAX_FORM_KEY_LENGTH', MAX_FORM_KEY_LENGTH],
      ['MAX_FORM_REASON_LENGTH', MAX_FORM_REASON_LENGTH],
      ['MAX_LEGAL_FORM_FILE_CHARS', MAX_LEGAL_FORM_FILE_CHARS],
      ['MAX_IMPORT_COLUMNS', MAX_IMPORT_COLUMNS],
      ['MAX_FIELD_LENGTH', MAX_FIELD_LENGTH],
      ['MAX_DECISIONS', MAX_DECISIONS],
      ['MAX_DECISION_FILE_CHARS', MAX_DECISION_FILE_CHARS],
      ['MAX_ACKNOWLEDGED', MAX_ACKNOWLEDGED],
      ['MAX_ACKNOWLEDGE_LOGS', MAX_ACKNOWLEDGE_LOGS],
      ['MAX_KIND_RULES', MAX_KIND_RULES],
      ['MAX_KIND_LENGTH', MAX_KIND_LENGTH],
      ['MAX_DEPENDS_ON', MAX_DEPENDS_ON],
      ['MAX_PERSON_KEY_LENGTH', MAX_PERSON_KEY_LENGTH],
      ['MAX_FINGERPRINT_LENGTH', MAX_FINGERPRINT_LENGTH],
      ['MAX_CHAIN_DEPTH', MAX_CHAIN_DEPTH],
      ['COMPANY_FORM_TOKENS', COMPANY_FORM_TOKENS.length],
      ['MAX_STORE_KEY_LENGTH', MAX_STORE_KEY_LENGTH],
      ['MAX_STATE_MANDATES', MAX_STATE_MANDATES],
      ['MAX_RISK_GROUPS', MAX_RISK_GROUPS],
      ['EDIT_REASON_MIN_ALNUM', EDIT_REASON_MIN_ALNUM],
      ['MAX_RISK_GROUP_NAME_LENGTH', MAX_RISK_GROUP_NAME_LENGTH],
      ['MAX_RISK_GROUP_ID_LENGTH', MAX_RISK_GROUP_ID_LENGTH],
      ['MAX_AUDIT_AFFECTED_SAMPLE', MAX_AUDIT_AFFECTED_SAMPLE],
      ['MAX_AUDIT_LOG', MAX_AUDIT_LOG],
      ['DUE_SOON_DAYS', DUE_SOON_DAYS],
      ['MAX_AUDIT_REPORT_CHARS', MAX_AUDIT_REPORT_CHARS],
      ['MAX_AUDIT_LOG_TEXT', MAX_AUDIT_LOG_TEXT],
      ['MAX_AUDIT_LOG_DATA_KEYS', MAX_AUDIT_LOG_DATA_KEYS],
      ['MAX_AUDIT_LOG_DATA_TEXT', MAX_AUDIT_LOG_DATA_TEXT],
      ['MAX_AUDIT_LOG_JSON', MAX_AUDIT_LOG_JSON],
      ['MAX_AUDIT_LOG_CHARS', MAX_AUDIT_LOG_CHARS],
      ['MAX_STATE_PART_CHARS', MAX_STATE_PART_CHARS],
      ['MAX_BACKUP_CHARS', MAX_BACKUP_CHARS],
      ['MAX_BACKUP_BYTES', MAX_BACKUP_BYTES],
      ['MAX_AUDIT_ARCHIVE_BYTES', MAX_AUDIT_ARCHIVE_BYTES],
      ['BACKUP_WARN_DAYS', BACKUP_WARN_DAYS],
      ['LOG_WARN_FRACTION', LOG_WARN_FRACTION],
    ];
    for (const [name, value] of rows) {
      expect(html).toContain(`<td>${name}</td><td>${value}</td>`);
    }
  });
  it('documents the relation functions and the record id rule', () => {
    for (const f of [
      'withdrawDecision',
      'decide',
      'resolveRelations',
      'buildPersonKeys',
      'buildPartyKeys',
      'naturalPersonsBehind',
      'screeningTargets',
      'contextOf',
      'contextSignature',
      'acknowledge',
      'acknowledgeMany',
      'upsertAcknowledgement',
      'mergeAcknowledgements',
      'buildContextIndex',
      'companyNameSimilarity',
      'similarityFor',
      'appendAcknowledgeLog',
      'clarificationInput',
      'clarify',
      'mapPartyRow',
    ])
      expect(html).toContain(`<td>${f}</td>`);
    expect(html).toContain('recordId je Person (nicht je Rollenzeile)');
    for (const code of ['umfeld-geaendert', 'umfeld-unbekannt'])
      expect(html).toContain(`<code>${code}</code>`);
  });
  it('documents the wiring of the import to the clarification list', () => {
    for (const f of [
      'parties',
      'mandateParties',
      'relations',
      'ambiguous',
      'legalFormQuestions',
      'LegalFormQuestion',
    ])
      expect(html).toContain(f);
    expect(html).toContain('PERSON_LIKE_LEGAL_FORMS');
    expect(html).toContain('veraltend');
    // the two codes whose behaviour changed say so
    expect(html).toMatch(/not-natural-person<\/td><td>Seit Runde 16/);
    expect(html).toMatch(/ambiguous-relationship<\/td><td>Seit Runde 18/);
    expect(html).toMatch(/bad-role<\/td><td>Rollen- oder Beziehungstext leer/);
  });
  it('documents the audit round 18: unclear direction, unscreened parties, pending mandates, reserved spellings', () => {
    for (const f of [
      'directionUnclear',
      'richtung-unklar',
      'unclearLinks',
      'unclearChecked',
      'pendingMandateParties',
      'unscreened',
      'UnscreenedParty',
      'provisionalParties',
      'provisionalScreen',
      'zeile-abgelehnt',
      'reservedSpelling',
      'freedSpellings',
    ])
      expect(html).toContain(f);
    expect(html).toContain('fail closed');
  });
  it('documents the own legal forms', () => {
    for (const f of [
      'addCustomForm',
      'addAlias',
      'changeCustomForm',
      'removeCustomForm',
      'effectiveLegalForms',
      'resolveLegalFormQuestion',
      'legalFormTexts',
      'checkTypeOfWith, needsRegisterLookupWith',
      'legalFormSet, legalFormKeyOfWith',
      'serializeLegalFormBook, parseLegalFormBook',
    ])
      expect(html).toContain(`<td>${f}</td>`);
    for (const t of [
      'CustomLegalForm',
      'AliasAddition',
      'LegalFormBook',
      'FormChange',
      'LegalFormSet',
      'QuestionLog',
      'affectedMandates',
    ])
      expect(html).toContain(t);
  });
  it('documents the storage layer', () => {
    for (const f of [
      'DocumentStore',
      'MemoryStore',
      'emptyAppState',
      'appendAuditLog',
      'auditLogChars',
      'rotateAuditLog',
      'auditRecordOf',
      'createSerialLock',
      'saveState',
      'loadState',
      'backupFileName',
      'diffStates',
      'sha256Hex',
      'vaultDocumentStore',
      'startStore',
      'GWG_VAULT_CONFIG',
      'auditArchiveFileName',
      'MAX_AUDIT_ARCHIVE_CHARS',
    ])
      expect(html).toContain(`<td>${f}</td>`);
    for (const t of [
      'serializeParts, parseParts',
      'exportBackup, importBackup',
      'isStoreKey, isStorePrefix',
      'logFormChange, logQuestion, logWithdraw, logFormRemoval',
      'exportAuditArchive, importAuditArchive',
    ])
      expect(html).toContain(`<td>${t}</td>`);
    for (const t of [
      'AppState',
      'recoveredFrom',
      'expectedGeneration',
      'state/current',
      'gwg-backup',
      'NIE geändert',
      'withExclusive',
      'gwg-store',
      'STORE_LOCK_NAME',
      'Rückfall-Regel',
      'state/started',
      'gwg-audit-archive',
      'basedOnGeneration',
      'sehr großer Abgleich',
      'WEITERHIN ein Tab je App',
    ])
      expect(html).toContain(t);
  });
  it('documents the merge of an import with the stored stand', () => {
    for (const f of ['mergeImport', 'applyMerge', 'mandatesFingerprint'])
      expect(html).toContain(`<td>${f}</td>`);
    expect(html).toContain(
      '<td>MANDATE_FIELD_OWNER, DATEV_MANDATE_FIELDS, GWG_MANDATE_FIELDS</td>',
    );
    for (const t of [
      'MergeResult',
      'MergeChange',
      'MergeNote',
      'seenMandateIds',
      'unreadMandateRows',
      'vanishedUnknown',
      'notRead',
      'unconfirmed',
      'conflicts',
      'rechtsform-geaendert',
      'rechtsform-pflichten',
      'reaktiviert',
      'beendet',
      'import-merge-form',
      'endedOn-behalten',
      'ungueltig-nach-abgleich',
      'überschreibt NIE',
    ])
      expect(html).toContain(t);
    // the field table lists every Mandate field with its owner: the EXACT table (round 22)
    expect(MANDATE_FIELD_OWNER).toEqual({
      id: 'key',
      name: 'datev',
      legalForm: 'datev',
      active: 'datev',
      endedOn: 'datev',
      idStatus: 'gwg',
      lastCheckOn: 'gwg',
      riskGroupId: 'gwg',
      riskReason: 'gwg',
      isPep: 'gwg',
      firstRequestOn: 'gwg',
    });
    expect([...DATEV_MANDATE_FIELDS]).toEqual(['name', 'legalForm', 'active', 'endedOn']);
    expect([...GWG_MANDATE_FIELDS]).toEqual([
      'idStatus',
      'riskGroupId',
      'riskReason',
      'isPep',
      'firstRequestOn',
      'lastCheckOn',
    ]);
    expect(html).toMatch(/<td>id<\/td><td>Schlüssel<\/td>/);
    for (const [field, owner] of Object.entries(MANDATE_FIELD_OWNER)) {
      expect(html).toContain(field);
      if (owner === 'key') expect(html).toMatch(new RegExp(`<td>${field}</td><td>Schlüssel</td>`));
    }
    for (const f of DATEV_MANDATE_FIELDS)
      expect(html).toMatch(new RegExp(`<td>${f}</td><td>Quelle</td>`));
    for (const f of GWG_MANDATE_FIELDS)
      expect(html).toMatch(new RegExp(`<td>[^<]*\\b${f}\\b[^<]*</td><td>gwg</td>`));
  });
  it('documents round 22: change entries, scope, stored issues, similar numbers (exact codes)', () => {
    // the hint codes of the source and of the page are the same set
    const src = readFileSync(new URL('../src/logic/merge.ts', import.meta.url), 'utf8');
    const union = /export type MergeNoteCode =([^;]*);/.exec(src)![1]!;
    const codes = [...union.matchAll(/'([a-zA-Z-]+)'/g)].map((m) => m[1]!).sort();
    expect(codes).toEqual(
      [
        'rechtsform-pflichten',
        'endedOn-geaendert',
        'endedOn-entfernt',
        'endedOn-behalten',
        'gwg-feld-ignoriert',
        'ungueltig-nach-abgleich',
        'doppelt-gespeichert',
        'doppelt-importiert',
        'import-leer',
        'import-unvollstaendig',
        'zeilen-nicht-lesbar',
        'aehnliche-nummer',
        'endedOn-fehlt',
      ].sort(),
    );
    for (const c of codes) expect(html).toContain(c);
    expect([...MERGE_ISSUE_KINDS]).toEqual([
      'ungueltig',
      'verschwunden',
      'doppelt',
      'nicht-gelesen',
    ]);
    for (const k of MERGE_ISSUE_KINDS) expect(html).toContain(`<tr><td>${k}</td>`);
    expect([...MERGE_SCOPES]).toEqual(['vollstaendig', 'nur-aktive']);
    expect(DEFAULT_MERGE_SCOPE).toBe('nur-aktive');
    expect(MAX_ISSUES).toBe(100_000);
    expect(MAX_ISSUE_TEXT).toBe(300);
    for (const t of [
      '<td>appendAuditLogs</td>',
      '<td>recordMergeIssues</td>',
      'import-merge-change',
      'import-merge-issues',
      'notInScope',
      'seenValid',
      'MergeIssue',
      '<code>MAX_ISSUES</code> = 100 000',
      'sieben Teilen',
      '<code>issues</code> (JSON',
      'MERGE_SCOPES, DEFAULT_MERGE_SCOPE, MERGE_ISSUE_KINDS, MAX_ISSUES, MAX_ISSUE_TEXT',
      "scope: 'vollstaendig'",
    ])
      expect(html).toContain(t);
  });
  it('documents round 27: editing functions, transition table, notes, codes', () => {
    for (const f of [
      'editMandate',
      'previewEdit',
      'markIdentified',
      'recordFirstRequest',
      'markReviewed',
      'editRiskGroups',
      'previewRiskGroups',
      'riskGroupUsage',
      'mandateDunningStage',
    ])
      expect(html).toContain(f);
    for (const [from, to] of Object.entries(ID_STATUS_TRANSITIONS)) {
      const back = ID_STATUS_REGRESSIONS.filter(([a]) => a === from)
        .map(([, b]) => b)
        .join(', ');
      expect(html).toContain(
        `<tr><td>${from}</td><td>${to.join(', ')}</td><td>${back || '–'}</td></tr>`,
      );
    }
    for (const n of EDIT_NOTE_CODES) expect(html).toContain(`<tr><td>${n}</td>`);
    for (const t of [
      'mandate-edit',
      'risk-groups-edit',
      'GroupsEditResult',
      'affectedMandates',
      'inUse',
      'RISK_GROUP_ID_PATTERN',
    ])
      expect(html).toContain(t);
  });
  it('states the factory defaults with their counts', () => {
    expect(html).toContain(`(${LEGAL_FORMS.length} Rechtsformen)`);
    expect(html).toContain(`(${DEFAULT_RISK_GROUPS.length} Startgruppen`);
  });
  it('documents the task list and the yearly audit (round 28)', () => {
    for (const f of [
      'taskList',
      'queryTasks, quickKindsFor',
      'closeAudit',
      'auditsOf',
      'auditReport, auditReportFileName',
      'auditCounts, auditTotal, auditKey, missingReasons, inAuditPeriod',
      'markRetentionHandled, retentionHandledKeys, retentionKey',
    ])
      expect(html).toContain(`<td>${f}</td>`);
    for (const k of [
      'audit-closed',
      'audit-exceptions',
      'retention-handled',
      'pastStichtag',
      'incomplete',
      'escalate',
      'warn',
      'remind',
      'retention',
      'id-missing',
    ])
      expect(html).toContain(k);
    for (const l of AUDIT_LISTS) expect(html).toContain(`<code>${l}</code>`);
    expect(AUDIT_PERIOD).toEqual({ fromMonth: 11, fromDay: 1, toMonth: 11, toDay: 30 });
    expect(html).toContain('gwg versendet nichts');
    expect(html).toContain('nie selbst');
  });
  it('documents round 30: the stored relations, the actions and the entry kinds', () => {
    const num = (n: number) => n.toLocaleString('de-DE').replace(/\u202f|\u00a0/g, ' ');
    for (const [name, value] of Object.entries({
      MAX_CLARIFICATION_PARTIES,
      MAX_CLARIFICATION_RELATIONS,
      MAX_CLARIFICATION_MANDATE_PARTIES,
      MAX_CLARIFICATION_UNSCREENED,
      MAX_CLARIFICATION_QUESTIONS,
      MAX_CLARIFICATION_KEY_LENGTH,
      CLARIFY_PAGE_SIZE,
    }))
      expect(html).toMatch(
        new RegExp(`<td>${name}</td><td>${num(value).replace(' ', '[ \\u202f\\u00a0]?')}</td>`),
      );
    expect(PART_NAMES).toHaveLength(8);
    for (const n of PART_NAMES) expect(html).toContain(`<code>${n}</code>`);
    for (const k of [...CLARIFY_ENTRY_KINDS, 'relations-replaced'])
      expect(html).toContain(`<tr><td>${k}</td>`);
    for (const f of [
      'snapshotOf',
      'serializeClarification, parseClarification',
      'clarifyState',
      'applyClarifyAction',
      'previewClarifyAction, clarifyEffect',
      'previewSnapshotReplace, applyClarificationSnapshot',
      'ClarificationSnapshot',
      'notScreenedAnymore',
    ])
      expect(html).toContain(f);
  });

  it('documents round 31: forms, open issues, targets file, removing a rule', () => {
    const num = (n: number) => n.toLocaleString('de-DE').replace(/\u202f|\u00a0/g, ' ');
    for (const [name, value] of Object.entries({
      MAX_SCREENING_FILE_CHARS,
      SCREENING_ORIGIN_SAMPLE,
    }))
      expect(html).toMatch(
        new RegExp(`<td>${name}</td><td>${num(value).replace(/ /g, '[ \\u202f\\u00a0]?')}</td>`),
      );
    for (const f of [
      'applyFormAction, previewFormAction',
      'usedFormKeys',
      'removeRule',
      'dismissIssue',
      'screeningTargetsReport, screeningFileName',
      'originLookup, identityName',
    ])
      expect(html).toContain(`<td>${f}</td>`);
    for (const k of [...FORM_ENTRY_KINDS, 'issue-dismissed'])
      expect(html).toContain(`<tr><td>${k}</td>`);
    for (const t of [
      'gwg-screening-targets',
      'gwg-pruefziele-',
      'UNVERSCHLÜSSELT',
      'notScreened',
      'onlyIgnored',
      'Vorschlag, Bestätigung durch die Kanzlei offen',
    ])
      expect(html).toContain(t);
  });

  it('documents round 32: dropped parties, targets from the mandates, questions without a persons file', () => {
    const num = (n: number) => n.toLocaleString('de-DE').replace(/\u202f|\u00a0/g, ' ');
    for (const [name, value] of Object.entries({
      MAX_CLARIFICATION_DROPPED,
      MAX_DROPPED_RELATIONS,
    }))
      expect(html).toMatch(
        new RegExp(`<td>${name}</td><td>${num(value).replace(/ /g, '[ \\u202f\\u00a0]?')}</td>`),
      );
    for (const f of [
      'planReplace, planMandatesUpdate',
      'dismissDropped',
      'effectiveSnapshot',
      'originLookup, identityName',
    ])
      expect(html).toContain(`<td>${f}</td>`);
    for (const k of ['party-dropped-dismissed', 'relations-updated'])
      expect(html).toContain(`<tr><td>${k}</td>`);
    for (const t of [
      'DroppedParty',
      'nicht-mehr-im-import',
      'noRelationData',
      'endedMandates',
      'onlyEndedMandates',
      'notInImportSince',
      'mandateWithoutRelationData',
      'rejectedNew',
      'affectedParties',
      'affectedPending',
      'newlyStale',
    ])
      expect(html).toContain(t);
  });
});

describe('docs/data-model.html: backup, restore and log archive (round 33)', () => {
  it('documents the functions, the entry kinds and replaceDamaged', () => {
    for (const f of [
      'readPointerGeneration',
      'stateCounts',
      'isRestorableLoadError',
      'archivePlan',
    ])
      expect(html).toContain(`<td>${f}</td>`);
    for (const t of [
      'makeBackup, withBackupEntry',
      'lastBackup, backupWarning',
      'readBackupFile, readArchiveFile',
      'planRestore, restoredState',
      'makeArchive, applyArchive',
    ])
      expect(html).toContain(`<td>${t}</td>`);
    for (const k of BACKUP_ENTRY_KINDS) expect(html).toContain(`<td>${k}</td>`);
    for (const t of [
      'replaceDamaged',
      'ERSETZT den gesamten Stand',
      'UNVERSCHLÜSSELT',
      'audit-exceptions',
    ])
      expect(html).toContain(t);
    expect(html).toContain('replaceBroken?, replaceDamaged?}');
  });
});

describe('docs/data-model.html, round 34 (sanctions comparison)', () => {
  it('lists every new constant with its value and every function, entry kind, format and reason', async () => {
    const L = await import('../src/logic/index.ts');
    const consts: Record<string, number> = {
      SANCTION_LIST_MAX_AGE_DAYS: L.SANCTION_LIST_MAX_AGE_DAYS,
      CIRCA_TOLERANCE_YEARS: L.CIRCA_TOLERANCE_YEARS,
      INITIALS_SURNAME_RATIO: L.INITIALS_SURNAME_RATIO,
      CONTAINMENT_FUZZY_RATIO: L.CONTAINMENT_FUZZY_RATIO,
      WEAK_SINGLE_WORD_MAX_LENGTH: L.WEAK_SINGLE_WORD_MAX_LENGTH,
      MAX_SANCTION_FILE_BYTES: L.MAX_SANCTION_FILE_BYTES,
      MAX_SANCTION_FILE_CHARS: L.MAX_SANCTION_FILE_CHARS,
      MAX_SANCTION_ENTRIES: L.MAX_SANCTION_ENTRIES,
      MAX_SANCTION_ALIASES: L.MAX_SANCTION_ALIASES,
      MAX_SANCTION_BIRTHS: L.MAX_SANCTION_BIRTHS,
      MAX_XML_DEPTH: L.MAX_XML_DEPTH,
      MAX_XML_ELEMENTS: L.MAX_XML_ELEMENTS,
      MAX_XML_ATTRIBUTES: L.MAX_XML_ATTRIBUTES,
      MAX_XML_ATTRIBUTE_CHARS: L.MAX_XML_ATTRIBUTE_CHARS,
      MAX_XML_TEXT_CHARS: L.MAX_XML_TEXT_CHARS,
      MAX_XML_TOKEN_CHARS: L.MAX_XML_TOKEN_CHARS,
      SANCTION_CHUNK_CHARS: L.SANCTION_CHUNK_CHARS,
      MAX_SANCTION_CHUNKS: L.MAX_SANCTION_CHUNKS,
      MAX_SANCTION_DECISIONS: L.MAX_SANCTION_DECISIONS,
      MAX_SANCTION_STORED_HITS: L.MAX_SANCTION_STORED_HITS,
      MAX_SANCTION_SCREENED: L.MAX_SANCTION_SCREENED,
      MAX_SANCTION_RUN_HITS: L.MAX_SANCTION_RUN_HITS,
      SANCTION_SLICE_MS: L.SANCTION_SLICE_MS,
      MAX_SANCTION_REJECTED_SAMPLE: L.MAX_SANCTION_REJECTED_SAMPLE,
    };
    for (const [name, value] of Object.entries(consts))
      expect(html, name).toContain(`<td>${name}</td><td>${value}</td>`);
    for (const f of [
      'decideHit',
      'withdrawSanctionDecision',
      'hitStatus, decisionFor',
      'recordListSaved, recordListRemoved, recordRun, runResultHash',
      'sanctionStatus',
      'sanctionDue',
      'openSanctionCounts, sanctionBlocking',
      'sanctionTargetsOf, targetFingerprint',
    ])
      expect(html, f).toContain(`<tr><td>${f}</td>`);
    for (const k of [
      'sanction-decision',
      'sanction-decision-withdrawn',
      'sanction-list',
      'sanction-list-removed',
      'sanction-run',
    ])
      expect(html, k).toContain(`<tr><td>${k}</td>`);
    for (const f of L.LIST_FORMATS) expect(html, f).toContain(`<tr><td>${f}</td>`);
    for (const r of [
      'no-name',
      'no-id',
      'duplicate-id',
      'bad-line',
      'bad-field',
      'too-many-entries',
      'bad-kind',
    ])
      expect(html, r).toContain(`<code>${r}</code>`);
    for (const x of L.SANCTION_EXCLUSIONS) expect(html, x).toContain(`<code>${x}</code>`);
    for (const x of L.SANCTION_DECISIONS) expect(html, x).toContain(`<code>${x}</code>`);
    expect(html).toContain(L.SANCTION_FORMAT_WARNING);
    expect(html).not.toContain('Format nach Schema-Wissen');
    expect(html).toContain(
      '2026-11-30 gegen die echte EU-Liste (Stand 2026-11-27: 6303 Einträge, 31 260 Aliase)',
    );
    expect(html).toContain('<code>claimOutcome</code>');
    expect(html).toContain('<code>initialsMatch</code>');
    expect(html).toContain('<code>cleanListBirth</code>');
    expect(html).toContain('⟦U+202E⟧');
    expect(html).toContain('Listeneintrag &lt;ID&gt;');
    expect(html).toContain('WORST CASE');
    expect(html).toContain('3 015 Beteiligte');
    expect(html).toContain('gwg meldet nichts');
    expect(html).toContain('<code>sanctions/current</code>');
    expect(html).toContain('<code>sanctions</code>');
    expect(html).toContain('Index und seine Garantie');
    expect(L.SANCTION_CONFIRMED_NOTICE).toContain('gwg meldet nichts');
  });
});

describe('docs/data-model.html, round 35 (alarm flood, weak hits)', () => {
  it('names the rules, the numbers and the known limits', async () => {
    const L = await import('../src/logic/index.ts');
    expect(html).toContain('Alarmflut eindämmen und schwache Treffer (Runde 35');
    for (const x of [
      'CONTAINMENT_FUZZY_RATIO',
      'WEAK_SINGLE_WORD_MAX_LENGTH',
      'WEAK_COMPANY_WORDS',
      'isWeakMatch',
      'companySimilarity',
      'SanctionHit.weak',
      'npm run measure-alarm',
      'tests/sanctionAlarm.test.ts',
    ])
      expect(html, x).toContain(x);
    for (const t of [
      '30,8 %',
      '51,2 %',
      '7,7 %',
      '4,3 %',
      '96,1 %',
      'SCHWACHER TREFFER',
      'Sammelaktion',
    ])
      expect(html, t).toContain(t);
    expect(html).toContain('verschwinden nie');
    // every weak company word is lower case and normalized (they are compared as whole normalized words)
    for (const w of L.WEAK_COMPANY_WORDS) expect(w).toBe(L.normalizeName(w));
    expect(L.CONTAINMENT_FUZZY_RATIO).toBeGreaterThanOrEqual(0.66);
  });
});
