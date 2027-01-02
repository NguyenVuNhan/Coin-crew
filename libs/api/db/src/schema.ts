import { sql } from 'drizzle-orm';
import { foreignKey, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { check } from 'drizzle-orm/sqlite-core/checks';

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    googleSub: text('google_sub'),
    zaloSub: text('zalo_sub'),
    zaloName: text('zalo_name'),
    email: text('email'),
    name: text('name').notNull(),
    gender: text('gender'),
    avatarUrl: text('avatar_url'),
    theme: text('theme'),
    customProfile: integer('custom_profile').notNull().default(0),
    consentAt: text('consent_at'),
    deleteAfter: text('delete_after'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('users_google_sub_unique').on(t.googleSub).where(sql`${t.googleSub} IS NOT NULL`),
    uniqueIndex('users_zalo_sub_unique').on(t.zaloSub).where(sql`${t.zaloSub} IS NOT NULL`),
    index('users_delete_after_idx')
      .on(t.deleteAfter)
      .where(sql`${t.deleteAfter} IS NOT NULL`),
    check('users_identity_check', sql`${t.googleSub} IS NOT NULL OR ${t.zaloSub} IS NOT NULL`),
  ],
);

export const accountMergeRequests = sqliteTable(
  'account_merge_requests',
  {
    id: text('id').primaryKey(),
    survivorUserId: text('survivor_user_id').notNull(),
    mergedUserId: text('merged_user_id').notNull(),
    provider: text('provider', { enum: ['google', 'zalo'] }).notNull(),
    providerSub: text('provider_sub').notNull(),
    status: text('status', { enum: ['pending', 'accepted', 'declined', 'cancelled'] }).notNull(),
    createdAt: text('created_at').notNull(),
    expiresAt: text('expires_at').notNull(),
    decidedAt: text('decided_at'),
    otherName: text('other_name'),
    identityLabel: text('identity_label'),
    dismissedAt: text('dismissed_at'),
    initiatedBy: text('initiated_by', { enum: ['survivor', 'merged'] }).notNull().default('survivor'),
    claimTripId: text('claim_trip_id'),
    claimParticipantId: text('claim_participant_id'),
  },
  (t) => [
    index('account_merge_requests_merged_idx').on(t.mergedUserId, t.status),
    index('account_merge_requests_survivor_idx').on(t.survivorUserId, t.status),
    index('account_merge_requests_claim_idx').on(t.claimTripId, t.claimParticipantId, t.status),
  ],
);

export const sessions = sqliteTable('sessions', {
  idHash: text('id_hash').primaryKey(),
  userId: text('user_id').notNull(),
  expiresAt: text('expires_at').notNull(),
});

export const trips = sqliteTable(
  'trips',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    preset: text('preset', { enum: ['trip', 'sport', 'direct'] }).notNull().default('trip'),
    currency: text('currency').notNull().default('VND'),
    multiCurrency: integer('multi_currency').notNull().default(0),
    fewestTransfers: integer('fewest_transfers').notNull().default(0),
    roundTransfers: integer('round_transfers').notNull().default(0),
    ratingsEnabled: integer('ratings_enabled').notNull().default(0),
    theme: text('theme'),
    defaultLang: text('default_lang').notNull().default('vi'),
    organiserUserId: text('organiser_user_id').notNull(),
    groupToken: text('group_token').notNull().unique(),
    viewToken: text('view_token').notNull().unique(),
    version: integer('version').notNull().default(0),
    createdAt: text('created_at').notNull(),
    archivedAt: text('archived_at'),
    deleteAfter: text('delete_after'),
  },
  (t) => [
    uniqueIndex('trips_organiser_direct_idx')
      .on(t.organiserUserId)
      .where(sql`${t.preset} = 'direct'`),
    index('trips_delete_after_idx')
      .on(t.deleteAfter)
      .where(sql`${t.deleteAfter} IS NOT NULL`),
  ],
);

export const participants = sqliteTable(
  'participants',
  {
    id: text('id').primaryKey(),
    tripId: text('trip_id').notNull(),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    gender: text('gender', { enum: ['M', 'F'] }),
    userId: text('user_id'),
    zaloSub: text('zalo_sub'),
    isAdmin: integer('is_admin').notNull().default(0),
    status: text('status', { enum: ['active', 'pending', 'merged', 'left'] }).notNull(),
    mergedInto: text('merged_into'),
    sortOrder: integer('sort_order').notNull(),
    createdByDevice: text('created_by_device'),
    createdAt: text('created_at').notNull(),
    requestToken: text('request_token'),
  },
  (t) => [
    uniqueIndex('participants_request_token_unique').on(t.requestToken),
    uniqueIndex('participants_trip_zalo_sub_unique')
      .on(t.tripId, t.zaloSub)
      .where(sql`${t.zaloSub} IS NOT NULL`),
    index('participants_trip_id_idx').on(t.tripId),
    index('participants_trip_id_normalized_name_idx').on(t.tripId, t.normalizedName),
  ],
);

export const membershipRequests = sqliteTable(
  'membership_requests',
  {
    id: text('id').primaryKey(),
    tripId: text('trip_id').notNull(),
    participantId: text('participant_id').notNull(),
    userId: text('user_id').notNull(),
    status: text('status', { enum: ['pending', 'approved', 'rejected'] }).notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('membership_requests_trip_id_idx').on(t.tripId),
    uniqueIndex('membership_requests_one_pending')
      .on(t.participantId)
      .where(sql`${t.status} = 'pending'`),
    uniqueIndex('membership_requests_one_pending_user')
      .on(t.tripId, t.userId)
      .where(sql`${t.status} = 'pending'`),
  ],
);

/**
 * "This guest is that person": a merge someone asked for on behalf of others. It waits for the
 * target user (needs_user) and/or a group admin (needs_admin). Shares the one-pending-per-guest
 * rule with membership_requests.
 */
export const mergeProposals = sqliteTable(
  'merge_proposals',
  {
    id: text('id').primaryKey(),
    tripId: text('trip_id').notNull(),
    guestPid: text('guest_pid').notNull(),
    intoPid: text('into_pid'),
    targetUserId: text('target_user_id'),
    requestedByUserId: text('requested_by_user_id').notNull(),
    needsUser: integer('needs_user').notNull().default(0),
    needsAdmin: integer('needs_admin').notNull().default(0),
    userAcceptedAt: text('user_accepted_at'),
    adminAcceptedAt: text('admin_accepted_at'),
    status: text('status', { enum: ['pending', 'approved', 'declined', 'cancelled'] }).notNull(),
    createdAt: text('created_at').notNull(),
    decidedAt: text('decided_at'),
  },
  (t) => [
    index('merge_proposals_trip_id_idx').on(t.tripId),
    uniqueIndex('merge_proposals_one_pending')
      .on(t.guestPid)
      .where(sql`${t.status} = 'pending'`),
  ],
);

export const devices = sqliteTable('devices', {
  idHash: text('id_hash').primaryKey(),
  zaloSub: text('zalo_sub'),
  createdAt: text('created_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
});

export const zaloChatLinks = sqliteTable(
  'zalo_chat_links',
  {
    chatId: text('chat_id').primaryKey(),
    tripId: text('trip_id').notNull(),
    linkedByUserId: text('linked_by_user_id'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('zalo_chat_links_trip_id_idx').on(t.tripId)],
);

export const deviceParticipants = sqliteTable(
  'device_participants',
  {
    deviceHash: text('device_hash').notNull(),
    tripId: text('trip_id').notNull(),
    participantId: text('participant_id').notNull(),
    lastUsedAt: text('last_used_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.deviceHash, t.tripId] }),
    index('device_participants_trip_id_idx').on(t.tripId),
  ],
);

export const deviceExpenseGrants = sqliteTable(
  'device_expense_grants',
  {
    deviceHash: text('device_hash').notNull(),
    tripId: text('trip_id').notNull(),
    expenseRootId: text('expense_root_id').notNull(),
    participantId: text('participant_id').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.deviceHash, t.expenseRootId] }),
    index('device_expense_grants_trip_idx').on(t.tripId),
  ],
);

export const bankDetails = sqliteTable(
  'bank_details',
  {
    id: text('id').primaryKey(),
    userId: text('user_id'),
    participantId: text('participant_id'),
    bin: text('bin').notNull(),
    accountNumber: text('account_number').notNull(),
    holderName: text('holder_name').notNull(),
    status: text('status', { enum: ['pending', 'approved', 'replaced', 'rejected', 'removed'] }).notNull(),
    approvedByUserId: text('approved_by_user_id'),
    consentAt: text('consent_at').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('bank_details_participant_id_idx').on(t.participantId),
    index('bank_details_user_id_idx').on(t.userId),
  ],
);

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    rootId: text('root_id').notNull(),
    parentId: text('parent_id'),
    isLatest: integer('is_latest').notNull().default(1),
    tripId: text('trip_id').notNull(),
    type: text('type', { enum: ['expense', 'payment', 'income'] }).notNull(),
    description: text('description').notNull().default(''),
    categoryKey: text('category_key'),
    note: text('note'),
    amount: integer('amount').notNull(),
    amountConfirmed: integer('amount_confirmed'),
    currency: text('currency').notNull().default('VND'),
    spentOn: text('spent_on').notNull(),
    payerId: text('payer_id').notNull(),
    toId: text('to_id'),
    splitMode: text('split_mode').notNull().default('equal'),
    status: text('status', {
      enum: ['approved', 'pending', 'rejected', 'disabled', 'superseded', 'says_paid', 'confirmed'],
    }).notNull(),
    rejectReason: text('reject_reason'),
    notArrivedAt: text('not_arrived_at'),
    disabledByUserId: text('disabled_by_user_id'),
    createdByParticipantId: text('created_by_participant_id').notNull(),
    createdByDevice: text('created_by_device'),
    confirmedByParticipantId: text('confirmed_by_participant_id'),
    metaJson: text('meta_json'),
    claimRequestId: text('claim_request_id'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('transactions_trip_type_latest_idx').on(t.tripId, t.type, t.isLatest),
    index('transactions_root_idx').on(t.rootId),
  ],
);

export const transactionShares = sqliteTable(
  'transaction_shares',
  {
    transactionId: text('transaction_id').notNull(),
    participantId: text('participant_id').notNull(),
    inputValue: integer('input_value').notNull(),
    /** 1 when the box was left blank and the share is what the typed boxes left (exact amounts and percent). */
    inputAuto: integer('input_auto').notNull().default(0),
    amount: integer('amount').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.transactionId, t.participantId] }),
    index('transaction_shares_participant_idx').on(t.participantId),
  ],
);

export const paymentRefs = sqliteTable(
  'payment_refs',
  {
    code: text('code').notNull(),
    tripId: text('trip_id').notNull(),
    fromId: text('from_id').notNull(),
    toId: text('to_id').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('payment_refs_trip_id_idx').on(t.tripId),
    uniqueIndex('payment_refs_trip_id_code_uidx').on(t.tripId, t.code),
    uniqueIndex('payment_refs_trip_pair_uidx').on(t.tripId, t.fromId, t.toId),
  ],
);

export const activity = sqliteTable(
  'activity',
  {
    id: text('id').primaryKey(),
    tripId: text('trip_id').notNull(),
    actorParticipantId: text('actor_participant_id'),
    actorUserId: text('actor_user_id'),
    actorDevice: text('actor_device'),
    action: text('action').notNull(),
    detailsJson: text('details_json').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('activity_trip_id_idx').on(t.tripId)],
);

export const personalActivity = sqliteTable(
  'personal_activity',
  {
    id: text('id').primaryKey().notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    origin: text('origin').notNull(),
    transactionId: text('transaction_id'),
    batchRef: text('batch_ref'),
    detailsJson: text('details_json').notNull(),
    actorDevice: text('actor_device'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('personal_activity_user_created_idx').on(t.userId, t.createdAt, t.id),
    uniqueIndex('personal_activity_batch_uq')
      .on(t.userId, t.batchRef)
      .where(sql`${t.batchRef} IS NOT NULL AND ${t.action} = 'batch_added'`),
  ],
);

export const tripViews = sqliteTable('trip_views', {
  tripId: text('trip_id').primaryKey(),
  version: integer('version').notNull(),
  json: text('json').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const opsAlerts = sqliteTable(
  'ops_alerts',
  {
    day: text('day').notNull(),
    metric: text('metric').notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.metric] })],
);

export const playerRatings = sqliteTable(
  'player_ratings',
  {
    tripId: text('trip_id').notNull(),
    raterParticipantId: text('rater_participant_id').notNull(),
    targetParticipantId: text('target_participant_id').notNull(),
    stars: integer('stars').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tripId, t.raterParticipantId, t.targetParticipantId] }),
    index('player_ratings_trip_id_idx').on(t.tripId),
  ],
);

export const personLinks = sqliteTable(
  'person_links',
  {
    ownerUserId: text('owner_user_id').notNull(),
    participantId: text('participant_id').notNull(),
    // A personal-ledger participant id.
    personPid: text('person_pid').notNull(),
    // 'import': the person's own source, written when their ledger row was made from them.
    // 'merge': made by the owner ("Gộp với…"); only these can be undone.
    kind: text('kind', { enum: ['import', 'merge'] }).notNull().default('merge'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerUserId, t.participantId] })],
);

export const nicknames = sqliteTable(
  'nicknames',
  {
    ownerUserId: text('owner_user_id').notNull(),
    personKey: text('person_key').notNull(),
    nickname: text('nickname').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerUserId, t.personKey] })],
);

export const participantMerges = sqliteTable('participant_merges', {
  id: text('id').primaryKey(),
  tripId: text('trip_id').notNull(),
  fromId: text('from_id').notNull(),
  intoId: text('into_id').notNull(),
  actorUserId: text('actor_user_id').notNull(),
  createdAt: text('created_at').notNull(),
});

export const participantMergeRows = sqliteTable(
  'participant_merge_rows',
  {
    mergeId: text('merge_id').notNull(),
    tableName: text('table_name').notNull(),
    rowKey: text('row_key').notNull(),
    beforeJson: text('before_json').notNull(),
  },
  (t) => [index('participant_merge_rows_merge_id_idx').on(t.mergeId)],
);

/**
 * One row per settlement created with a client idempotency key (one per "Paid in cash" sheet or
 * request page load). Written first in the settlement's batch, so a retry of the same submit hits
 * the primary key and gets the settlement that already exists instead of a second one.
 */
export const settlementKeys = sqliteTable('settlement_keys', {
  key: text('key').primaryKey(),
  settlementId: text('settlement_id').notNull(),
  createdAt: text('created_at').notNull(),
});

/**
 * Idempotency keys for recorded payments, modelled on `settlement_keys`. A retried request with the
 * same key hits the primary key and gets the payment that already exists. `paymentId` is the
 * payment's first row; kept forever. See migration 0022.
 */
export const paymentKeys = sqliteTable('payment_keys', {
  key: text('key').primaryKey(),
  tripId: text('trip_id').notNull(),
  paymentId: text('payment_id').notNull(),
  createdAt: text('created_at').notNull(),
});

/** Anonymous in-app feedback (no user/device/trip column on purpose). See migration 0013. */
export const feedback = sqliteTable(
  'feedback',
  {
    id: text('id').primaryKey(),
    type: text('type'),
    message: text('message').notNull(),
    screen: text('screen').notNull(),
    device: text('device').notNull(),
    lang: text('lang').notNull(),
    appVersion: text('app_version').notNull(),
    contact: text('contact'),
    /** Rounded down to the hour. */
    createdAt: text('created_at').notNull(),
    deliveredAt: text('delivered_at'),
  },
  (t) => [
    index('feedback_delivered_at_idx').on(t.deliveredAt),
    index('feedback_created_at_idx').on(t.createdAt),
  ],
);

/** Feedback sent per device per hour; key = sha256(deviceHash + bucket), unlinked from `feedback`. */
export const feedbackRate = sqliteTable(
  'feedback_rate',
  {
    key: text('key').primaryKey(),
    bucket: text('bucket').notNull(),
    count: integer('count').notNull(),
  },
  (t) => [index('feedback_rate_bucket_idx').on(t.bucket)],
);

export const userNotificationSettings = sqliteTable('user_notification_settings', {
  userId: text('user_id').primaryKey().references(() => users.id),
  transactionCrud: integer('transaction_crud').notNull().default(1),
  loanReminders: integer('loan_reminders').notNull().default(1),
  monthlyNotice: integer('monthly_notice').notNull().default(1),
  updatedAt: text('updated_at').notNull(),
  depositReminders: integer('deposit_reminders').notNull().default(1),
  depositReminderDays: integer('deposit_reminder_days').notNull().default(5),
});

export const userPersonalSettings = sqliteTable('user_personal_settings', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  enabled: integer('enabled').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
});

export const personalWallets = sqliteTable(
  'personal_wallets',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    currency: text('currency').notNull().default('VND'),
    startAmount: integer('start_amount').notNull(),
    startDate: text('start_date').notNull(),
    isDefault: integer('is_default').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('personal_wallets_user_idx').on(t.userId),
    uniqueIndex('personal_wallets_owner_id_uq').on(t.userId, t.id),
    uniqueIndex('personal_wallets_default_uq')
      .on(t.userId)
      .where(sql`${t.isDefault} = 1`),
  ],
);

export const personalWalletSettings = sqliteTable('personal_wallet_settings', {
  walletId: text('wallet_id')
    .primaryKey()
    .references(() => personalWallets.id, { onDelete: 'cascade' }),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull().default('everyday'),
  startCostVnd: integer('start_cost_vnd'),
  icon: text('icon'),
  sortOrder: integer('sort_order').notNull().default(0),
  archivedAt: text('archived_at'),
  updatedAt: text('updated_at').notNull(),
});

export const personalWalletOptions = sqliteTable(
  'personal_wallet_options',
  {
    walletId: text('wallet_id')
      .primaryKey()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    excludeFromReports: integer('exclude_from_reports').notNull().default(0),
    enableNotification: integer('enable_notification').notNull().default(0),
    linkedBankCode: text('linked_bank_code'),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('personal_wallet_options_user_id_idx').on(t.userId)],
);

export const personalCategories = sqliteTable(
  'personal_categories',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references(
      (): import('drizzle-orm/sqlite-core').AnySQLiteColumn => personalCategories.id,
    ),
    type: text('type').notNull(),
    name: text('name').notNull(),
    icon: text('icon').notNull(),
    hidden: integer('hidden').notNull().default(0),
    sortOrder: integer('sort_order').notNull().default(0),
    systemKey: text('system_key'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('personal_categories_user_idx').on(t.userId),
    uniqueIndex('personal_categories_user_system_key_idx').on(t.userId, t.systemKey),
  ],
);

export const personalTags = sqliteTable(
  'personal_tags',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [uniqueIndex('personal_tags_user_name_uq').on(t.userId, sql`lower(${t.name})`)],
);

export const personalTransactions = sqliteTable(
  'personal_transactions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    walletId: text('wallet_id')
      .notNull()
      .references(() => personalWallets.id),
    type: text('type').notNull(),
    amount: integer('amount').notNull(),
    categoryId: text('category_id').references(() => personalCategories.id),
    transferId: text('transfer_id'),
    assetId: text('asset_id'),
    quantity: integer('quantity'),
    date: text('date').notNull(),
    time: text('time'),
    note: text('note'),
    excludeFromReports: integer('exclude_from_reports').notNull().default(0),
    source: text('source').notNull().default('manual'),
    externalRef: text('external_ref'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    /** `personal_sync_state.version` of the write that last changed this row (0029). */
    syncVersion: integer('sync_version').notNull().default(0),
    parentTxId: text('parent_tx_id'),
  },
  (t) => [
    index('personal_tx_user_date_idx').on(t.userId, t.date),
    uniqueIndex('personal_tx_owner_id_uq').on(t.userId, t.id),
    index('personal_tx_wallet_cat_amount_idx').on(t.walletId, t.categoryId, t.amount, t.date),
    index('personal_tx_user_sync_idx').on(t.userId, t.syncVersion, t.id),
    index('personal_tx_wallet_date_idx').on(t.walletId, t.date),
    index('personal_tx_transfer_idx').on(t.transferId),
    index('personal_tx_asset_idx').on(t.assetId),
    index('personal_tx_parent_idx')
      .on(t.parentTxId)
      .where(sql`${t.parentTxId} IS NOT NULL`),
    uniqueIndex('personal_tx_external_uq')
      .on(t.userId, t.source, t.externalRef)
      .where(sql`${t.externalRef} IS NOT NULL`),
    check(
      'personal_transactions_type_check',
      sql`${t.type} IN ('expense', 'income', 'transfer_out', 'transfer_in', 'buy', 'sell')`,
    ),
  ],
);

export const personalTransactionTags = sqliteTable(
  'personal_transaction_tags',
  {
    transactionId: text('transaction_id')
      .notNull()
      .references(() => personalTransactions.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => personalTags.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.transactionId, t.tagId] }),
    index('personal_tx_tags_tag_idx').on(t.tagId),
  ],
);

export const personalTransactionFx = sqliteTable(
  'personal_transaction_fx',
  {
    transactionId: text('transaction_id')
      .primaryKey()
      .references(() => personalTransactions.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    currency: text('currency').notNull(),
    amount: integer('amount').notNull(),
    rate: real('rate').notNull(),
    rateMode: text('rate_mode').notNull(),
    rateSource: text('rate_source').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('personal_tx_fx_user_cur_idx').on(t.userId, t.currency, t.createdAt),
    check('personal_tx_fx_rate_mode_check', sql`${t.rateMode} IN ('rate', 'total')`),
    check('personal_tx_fx_rate_source_check', sql`${t.rateSource} IN ('online', 'last', 'manual')`),
  ],
);

export const personalGroupLinks = sqliteTable(
  'personal_group_links',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rootId: text('root_id').notNull(),
    tripId: text('trip_id').notNull(),
    walletId: text('wallet_id').references(() => personalWallets.id),
    categoryId: text('category_id').references(() => personalCategories.id),
    intent: text('intent'),
    excludeFromReports: integer('exclude_from_reports').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    syncVersion: integer('sync_version').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.rootId] }),
    index('personal_group_links_user_trip_idx').on(t.userId, t.tripId),
    check('personal_group_links_intent_check', sql`${t.intent} IS NULL OR ${t.intent} IN ('shared', 'loan')`),
  ],
);

export const personalGroupLinkTags = sqliteTable(
  'personal_group_link_tags',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rootId: text('root_id').notNull(),
    tagId: text('tag_id')
      .notNull()
      .references(() => personalTags.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.rootId, t.tagId] }),
    index('personal_group_link_tags_tag_idx').on(t.tagId),
  ],
);

export const personalGroupSettings = sqliteTable('personal_group_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  defaultGroupCategoryId: text('default_group_category_id'),
  countLoans: integer('count_loans').notNull().default(0),
  disabledAt: text('disabled_at'),
  reenabledAt: text('reenabled_at'),
  updatedAt: text('updated_at').notNull(),
});

export const personalBalanceChecks = sqliteTable(
  'personal_balance_checks',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    walletId: text('wallet_id')
      .notNull()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    answeredAt: text('answered_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.walletId] })],
);

export const personalAssets = sqliteTable(
  'personal_assets',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    unit: text('unit').notNull(),
    groupName: text('group_name').notNull(),
    decimals: integer('decimals').notNull(),
    icon: text('icon'),
    hidden: integer('hidden').notNull().default(0),
    sortOrder: integer('sort_order').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('personal_assets_user_sort_idx').on(t.userId, t.sortOrder),
    uniqueIndex('personal_assets_user_name_uq').on(t.userId, sql`lower(${t.name})`),
    check('personal_assets_decimals_check', sql`${t.decimals} BETWEEN 0 AND 8`),
  ],
);

export const personalCategoryVisibility = sqliteTable(
  'personal_category_visibility',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    walletId: text('wallet_id')
      .notNull()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    categoryId: text('category_id')
      .notNull()
      .references(() => personalCategories.id, { onDelete: 'cascade' }),
    visible: integer('visible').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.walletId, t.categoryId] }),
    index('personal_cat_vis_user_idx').on(t.userId),
    check('personal_cat_vis_visible_check', sql`${t.visible} IN (0, 1)`),
  ],
);

export const personalAssetVisibility = sqliteTable(
  'personal_asset_visibility',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    walletId: text('wallet_id')
      .notNull()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    assetId: text('asset_id')
      .notNull()
      .references(() => personalAssets.id, { onDelete: 'cascade' }),
    visible: integer('visible').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.walletId, t.assetId] }),
    index('personal_asset_vis_user_idx').on(t.userId),
    check('personal_asset_vis_visible_check', sql`${t.visible} IN (0, 1)`),
  ],
);

export const notificationLogs = sqliteTable(
  'notification_logs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id),
    tripId: text('trip_id').references(() => trips.id),
    type: text('type', { enum: ['transaction_crud', 'loan_reminder', 'monthly_notice'] }).notNull(),
    referenceId: text('reference_id').notNull(),
    sentAt: text('sent_at').notNull(),
  },
  (t) => [
    index('notification_logs_user_trip_type_sent_idx').on(t.userId, t.tripId, t.type, t.sentAt),
  ],
);

/** One installed-app device subscribed to Web Push, with its own per-event switches. */
export const pushSubscriptions = sqliteTable(
  'push_subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    newSession: integer('new_session').notNull().default(1),
    sessionReminder: integer('session_reminder').notNull().default(1),
    reminderLeadMinutes: integer('reminder_lead_minutes').notNull().default(30),
    expenseNew: integer('expense_new').notNull().default(1),
    userAgent: text('user_agent'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    lastSuccessAt: text('last_success_at'),
  },
  (t) => [index('push_subscriptions_user_idx').on(t.userId)],
);

/** Precomputed session reminders per device, so the cron reads only what is due. */
export const pushReminders = sqliteTable(
  'push_reminders',
  {
    id: text('id').primaryKey(),
    subscriptionId: text('subscription_id')
      .notNull()
      .references(() => pushSubscriptions.id, { onDelete: 'cascade' }),
    transactionRootId: text('transaction_root_id').notNull(),
    tripId: text('trip_id').notNull(),
    dueAt: text('due_at').notNull(),
    sentAt: text('sent_at'),
  },
  (t) => [
    uniqueIndex('push_reminders_sub_root_uq').on(t.subscriptionId, t.transactionRootId),
    index('push_reminders_due_idx').on(t.sentAt, t.dueAt),
  ],
);

export const tripLocations = sqliteTable(
  'trip_locations',
  {
    id: text('id').primaryKey(),
    tripId: text('trip_id').notNull(),
    name: text('name').notNull(),
    address: text('address').notNull(),
    phone: text('phone'),
    mapUrl: text('map_url'),
    notes: text('notes'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('trip_locations_trip_id_idx').on(t.tripId)],
);


/** Attendance reliability scores per group member (#87). Columns mirror `AttendanceScore` from `@cc/core`. */
export const attendanceScores = sqliteTable(
  'attendance_scores',
  {
    tripId: text('trip_id').notNull(),
    participantId: text('participant_id').notNull(),
    presence: real('presence').notNull(),
    reliability: real('reliability').notNull(),
    guest: real('guest').notNull(),
    presenceJoinStreak: integer('presence_join_streak').notNull().default(0),
    presenceSkipStreak: integer('presence_skip_streak').notNull().default(0),
    reliabilityJoinStreak: integer('reliability_join_streak').notNull().default(0),
    reliabilitySkipStreak: integer('reliability_skip_streak').notNull().default(0),
    sessionsSeen: integer('sessions_seen').notNull().default(0),
    sessionsPlanned: integer('sessions_planned').notNull().default(0),
    timesPlayed: integer('times_played').notNull().default(0),
    guestsTotal: integer('guests_total').notNull().default(0),
    lastPlayedOn: text('last_played_on'),
    lastSessionRoot: text('last_session_root'),
    lastBack: integer('last_back').notNull().default(0),
    lastReturnGap: integer('last_return_gap').notNull().default(0),
    lastEndedNoShowStreak: integer('last_ended_no_show_streak').notNull().default(0),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tripId, t.participantId] })],
);

/** Session roots already folded into `attendance_scores`; a root is counted once. */
export const attendanceCounted = sqliteTable(
  'attendance_counted',
  {
    rootId: text('root_id').primaryKey(),
    tripId: text('trip_id').notNull(),
    countedAt: text('counted_at').notNull(),
  },
  (t) => [index('attendance_counted_trip_idx').on(t.tripId)],
);

/** Optimistic-lock version for a group's attendance bookkeeping (separate from `trips.version`). */
export const attendanceState = sqliteTable('attendance_state', {
  tripId: text('trip_id').primaryKey(),
  version: integer('version').notNull().default(0),
});

/** Per-user change counter for the browser's saved copy of /transactions (0029, #133). */
export const personalSyncState = sqliteTable('personal_sync_state', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  version: integer('version').notNull().default(0),
  epoch: integer('epoch').notNull().default(0),
  purgedVersion: integer('purged_version').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
});

/** Deleted personal transactions, kept 90 days so a sync can tell other browsers (0029, #133). */
export const personalSyncDeletions = sqliteTable(
  'personal_sync_deletions',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    transactionId: text('transaction_id').notNull(),
    version: integer('version').notNull(),
    deletedAt: text('deleted_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.transactionId] }),
    index('personal_sync_del_user_version_idx').on(t.userId, t.version),
    index('personal_sync_del_deleted_at_idx').on(t.deletedAt),
  ],
);

/** Cached count of personal_transactions referencing each asset (0033, #109). */
export const personalAssetCounts = sqliteTable(
  'personal_asset_counts',
  {
    assetId: text('asset_id')
      .primaryKey()
      .references(() => personalAssets.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    entryCount: integer('entry_count').notNull().default(0),
  },
  (t) => [index('personal_asset_counts_user_idx').on(t.userId)],
);

/** Cached per-wallet personal balance & replay state for O(1) wallet/summary reads (0033, #109). */
export const personalWalletBalances = sqliteTable(
  'personal_wallet_balances',
  {
    walletId: text('wallet_id')
      .primaryKey()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    personalNet: integer('personal_net').notNull().default(0),
    entryCount: integer('entry_count').notNull().default(0),
    vndValue: integer('vnd_value'),
    cashVnd: integer('cash_vnd'),
    holdingsJson: text('holdings_json'),
    needsReplay: integer('needs_replay').notNull().default(0),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('personal_wallet_balances_user_idx').on(t.userId)],
);

/** Cached per-(user, trip) group-share projection & wallet deltas (0033, #109). */
export const personalTripCache = sqliteTable(
  'personal_trip_cache',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tripId: text('trip_id').notNull(),
    tripVersion: integer('trip_version').notNull(),
    linksVersion: integer('links_version').notNull(),
    walletDeltasJson: text('wallet_deltas_json').notNull(),
    rowsJson: text('rows_json').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.tripId] }),
    index('personal_trip_cache_trip_idx').on(t.tripId),
  ],
);

/** Consolidated per-trip balance cache for GET /trips and GET /me/people/summary (0033, #109). */
export const tripBalanceCache = sqliteTable('trip_balance_cache', {
  tripId: text('trip_id').primaryKey(),
  tripVersion: integer('trip_version').notNull(),
  balancesJson: text('balances_json').notNull(),
  roundedBalancesJson: text('rounded_balances_json').notNull(),
  suggestionsJson: text('suggestions_json').notNull(),
  waitingJson: text('waiting_json').notNull(),
  oldestSharedJson: text('oldest_shared_json').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** Personal spending budgets (0037, #116). */
export const personalBudgets = sqliteTable(
  'personal_budgets',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    targetKind: text('target_kind', { enum: ['category', 'tag'] }).notNull(),
    targetId: text('target_id').notNull(),
    currency: text('currency').notNull(),
    periodKind: text('period_kind', { enum: ['week', 'month', 'year', 'once'] }).notNull(),
    monthStartDay: integer('month_start_day'),
    fromDate: text('from_date'),
    toDate: text('to_date'),
    suggestionDismissedUntil: text('suggestion_dismissed_until'),
    createdOn: text('created_on').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('personal_budgets_user_idx').on(t.userId),
    uniqueIndex('personal_budgets_target_period_uq')
      .on(t.userId, t.targetKind, t.targetId, t.periodKind, t.currency)
      .where(sql`${t.periodKind} <> 'once'`),
    check('personal_budgets_target_kind_check', sql`${t.targetKind} IN ('category', 'tag')`),
    check(
      'personal_budgets_period_kind_check',
      sql`${t.periodKind} IN ('week', 'month', 'year', 'once')`,
    ),
  ],
);

/** Per-period limit history for personal budgets (0037, #116). */
export const personalBudgetLimits = sqliteTable(
  'personal_budget_limits',
  {
    budgetId: text('budget_id')
      .notNull()
      .references(() => personalBudgets.id, { onDelete: 'cascade' }),
    effectiveFrom: text('effective_from').notNull(),
    amount: integer('amount').notNull(),
  },
  (t) => [primaryKey({ columns: [t.budgetId, t.effectiveFrom] })],
);

/** Wallets unticked from a personal budget (0037, #116). */
export const personalBudgetExcludedWallets = sqliteTable(
  'personal_budget_excluded_wallets',
  {
    budgetId: text('budget_id')
      .notNull()
      .references(() => personalBudgets.id, { onDelete: 'cascade' }),
    walletId: text('wallet_id')
      .notNull()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.budgetId, t.walletId] })],
);

/** Personal recurring transaction rules (0038, #117). */
export const personalRecurringRules = sqliteTable(
  'personal_recurring_rules',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['expense', 'income', 'transfer', 'buy'] }).notNull(),
    draft: text('draft').notNull(),
    schedule: text('schedule').notNull(),
    askMe: integer('ask_me').notNull().default(0),
    status: text('status', { enum: ['active', 'paused', 'ended'] }).notNull().default('active'),
    pausedReason: text('paused_reason'),
    nextDueOn: text('next_due_on'),
    lastConfirmedOn: text('last_confirmed_on').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('personal_recurring_rules_due_idx').on(t.status, t.nextDueOn),
    index('personal_recurring_rules_user_idx').on(t.userId),
    check(
      'personal_recurring_rules_type_check',
      sql`${t.type} IN ('expense', 'income', 'transfer', 'buy')`,
    ),
    check(
      'personal_recurring_rules_status_check',
      sql`${t.status} IN ('active', 'paused', 'ended')`,
    ),
  ],
);

/** Tags attached to a personal recurring rule (0038, #117). */
export const personalRecurringRuleTags = sqliteTable(
  'personal_recurring_rule_tags',
  {
    ruleId: text('rule_id')
      .notNull()
      .references(() => personalRecurringRules.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => personalTags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.ruleId, t.tagId] })],
);

/** Shared "to confirm" planned items (0038, #117). */
export const personalPlannedItems = sqliteTable(
  'personal_planned_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    refKey: text('ref_key').notNull(),
    ruleId: text('rule_id'),
    dueOn: text('due_on').notNull(),
    draft: text('draft'),
    meta: text('meta'),
    status: text('status', { enum: ['waiting', 'confirmed', 'skipped', 'dismissed'] })
      .notNull()
      .default('waiting'),
    transactionId: text('transaction_id'),
    createdOn: text('created_on').notNull(),
    resolvedAt: text('resolved_at'),
  },
  (t) => [
    uniqueIndex('personal_planned_items_ref_uq').on(t.userId, t.kind, t.refKey),
    index('personal_planned_items_user_status_idx').on(t.userId, t.status),
    index('personal_planned_items_rule_status_idx').on(t.ruleId, t.status),
    check(
      'personal_planned_items_status_check',
      sql`${t.status} IN ('waiting', 'confirmed', 'skipped', 'dismissed')`,
    ),
  ],
);

/** Personal events declarations (0040, #158). */
export const personalEvents = sqliteTable(
  'personal_events',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tagId: text('tag_id').references(() => personalTags.id, { onDelete: 'set null' }),
    startDate: text('start_date').notNull(),
    endDate: text('end_date'),
    plannedEnd: text('planned_end'),
    stoppedAt: text('stopped_at'),
    countsFrom: text('counts_from').notNull(),
    budgetId: text('budget_id').references(() => personalBudgets.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('personal_events_user_idx').on(t.userId)],
);

/** Group trips linked to a personal event (0040, #158). */
export const personalEventGroups = sqliteTable(
  'personal_event_groups',
  {
    eventId: text('event_id')
      .notNull()
      .references(() => personalEvents.id, { onDelete: 'cascade' }),
    tripId: text('trip_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.tripId] })],
);

/** Per-user share-level tag/skip marks for event group expenses (0040, #158). */
export const personalEventShareMarks = sqliteTable(
  'personal_event_share_marks',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rootId: text('root_id').notNull(),
    eventId: text('event_id')
      .notNull()
      .references(() => personalEvents.id, { onDelete: 'cascade' }),
    state: text('state', { enum: ['tagged', 'skipped'] }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.rootId, t.eventId] }),
    check('personal_event_share_marks_state_check', sql`${t.state} IN ('tagged', 'skipped')`),
  ],
);

/** Personal capture API keys (0041, #118). */
export const personalCaptureKeys = sqliteTable(
  'personal_capture_keys',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    last4: text('last4').notNull(),
    createdAt: text('created_at').notNull(),
    lastUsedAt: text('last_used_at'),
    revokedAt: text('revoked_at'),
  },
  (t) => [index('personal_capture_keys_user_idx').on(t.userId)],
);

/** Raw notification text kept temporarily until a captured item is resolved (0041, #118). */
export const personalCaptureRaw = sqliteTable(
  'personal_capture_raw',
  {
    itemId: text('item_id')
      .primaryKey()
      .references(() => personalPlannedItems.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rawText: text('raw_text').notNull(),
    expiresAt: text('expires_at').notNull(),
  },
  (t) => [index('personal_capture_raw_expires_idx').on(t.expiresAt)],
);

/** Learned message-shape templates per sender (0041, #118). */
export const personalCaptureTemplates = sqliteTable(
  'personal_capture_templates',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    fingerprint: text('fingerprint').notNull(),
    slots: text('slots').notNull(),
    kind: text('kind', { enum: ['payment', 'incoming', 'not_payment'] }).notNull(),
    uses: integer('uses').notNull().default(0),
    corrections: integer('corrections').notNull().default(0),
    streak: integer('streak').notNull().default(0),
    lastUsedAt: text('last_used_at').notNull(),
  },
  (t) => [
    uniqueIndex('personal_capture_templates_uq').on(t.userId, t.source, t.fingerprint),
    index('personal_capture_templates_user_source_idx').on(t.userId, t.source),
    check(
      'personal_capture_templates_kind_check',
      sql`${t.kind} IN ('payment', 'incoming', 'not_payment')`,
    ),
  ],
);

/** Learned card/account last-4 hints mapping (user, source, last4) to a wallet (0041, #118). */
export const personalCaptureAccounts = sqliteTable(
  'personal_capture_accounts',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    last4: text('last4').notNull(),
    walletId: text('wallet_id')
      .notNull()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.source, t.last4] })],
);

/** Learned merchant-to-category/wallet counts split by time-of-day bucket (0041, #118). */
export const personalMerchantMemory = sqliteTable(
  'personal_merchant_memory',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    merchantKey: text('merchant_key').notNull(),
    bucket: text('bucket', { enum: ['morning', 'midday', 'evening', 'night'] }).notNull(),
    categoryId: text('category_id').notNull().default(''),
    walletId: text('wallet_id').notNull().default(''),
    count: integer('count').notNull().default(0),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.merchantKey, t.bucket, t.categoryId, t.walletId] }),
    check(
      'personal_merchant_memory_bucket_check',
      sql`${t.bucket} IN ('morning', 'midday', 'evening', 'night')`,
    ),
  ],
);

/** Duplicate-candidate flags on waiting capture items (0041, #118). */
export const personalCaptureFlags = sqliteTable(
  'personal_capture_flags',
  {
    itemId: text('item_id')
      .notNull()
      .references(() => personalPlannedItems.id, { onDelete: 'cascade' }),
    matchKind: text('match_kind', {
      enum: ['transaction', 'item', 'group_expense', 'group_payment'],
    }).notNull(),
    matchId: text('match_id').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.itemId, t.matchKind, t.matchId] }),
    check(
      'personal_capture_flags_match_kind_check',
      sql`${t.matchKind} IN ('transaction', 'item', 'group_expense', 'group_payment')`,
    ),
  ],
);

/** Tombstones for purged dismissed capture items so retries remain idempotent (0041, #118). */
export const personalCaptureSeen = sqliteTable(
  'personal_capture_seen',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    refKey: text('ref_key').notNull(),
    seenAt: text('seen_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.refKey] })],
);

/** Per-key and per-user rate-limit counters for capture requests (0041, #118). */
export const personalCaptureCounters = sqliteTable(
  'personal_capture_counters',
  {
    scope: text('scope').notNull(),
    window: text('window').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.scope, t.window] })],
);

/** Optional credit limit and latest bank-reported balance/available credit per wallet (0041, #118). */
export const personalWalletCredit = sqliteTable('personal_wallet_credit', {
  walletId: text('wallet_id')
    .primaryKey()
    .references(() => personalWallets.id, { onDelete: 'cascade' }),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  creditLimit: integer('credit_limit'),
  reportedValue: integer('reported_value'),
  reportedAt: text('reported_at'),
  updatedAt: text('updated_at').notNull(),
});

/** Account-level AI reading & sample-sharing consent plus chosen Android apps (0047, #121). */
export const personalCaptureConsent = sqliteTable(
  'personal_capture_consent',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** AI may read hard notifications (Gemini/Groq). */
    choice: text('choice', { enum: ['yes', 'no'] }),
    decidedAt: text('decided_at'),
    appsJson: text('apps_json'),
    lastTestAt: text('last_test_at'),
    /** Share masked samples with the CoinCrew team (0048). */
    samplesChoice: text('samples_choice', { enum: ['yes', 'no'] }),
    bookingPicturesChoice: text('booking_pictures_choice', { enum: ['yes', 'no'] }),
    messagesTextVersion: integer('messages_text_version'),
    samplesTextVersion: integer('samples_text_version'),
    bookingPicturesTextVersion: integer('booking_pictures_text_version'),
    samplesDecidedAt: text('samples_decided_at'),
    bookingPicturesDecidedAt: text('booking_pictures_decided_at'),
  },
  (t) => [
    check(
      'personal_capture_consent_booking_pictures_choice_check',
      sql`${t.bookingPicturesChoice} IS NULL OR ${t.bookingPicturesChoice} IN ('yes', 'no')`,
    ),
    check(
      'personal_capture_consent_choice_check',
      sql`${t.choice} IS NULL OR ${t.choice} IN ('yes', 'no')`,
    ),
    check(
      'personal_capture_consent_samples_choice_check',
      sql`${t.samplesChoice} IS NULL OR ${t.samplesChoice} IN ('yes', 'no')`,
    ),
  ],
);

/** Waiting capture items queued for hourly AI reading for consenting users (0047, #121). */
export const personalCaptureAiQueue = sqliteTable(
  'personal_capture_ai_queue',
  {
    itemId: text('item_id')
      .primaryKey()
      .references(() => personalPlannedItems.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    nextRunAt: text('next_run_at').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('personal_capture_ai_queue_next_run_idx').on(t.nextRunAt)],
);

/** Anonymous AI provider call metering log (0047, #121). No user id. */
export const personalCaptureAiCalls = sqliteTable(
  'personal_capture_ai_calls',
  {
    id: text('id').primaryKey(),
    provider: text('provider').notNull(),
    ok: integer('ok').notNull(),
    errorCode: text('error_code'),
    latencyMs: integer('latency_ms').notNull(),
    items: integer('items').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('personal_capture_ai_calls_created_idx').on(t.createdAt)],
);

/** Masked notification layout samples (owner erased upon delivery) for global format improvement (0047, #121). */
export const captureSamples = sqliteTable(
  'capture_samples',
  {
    id: text('id').primaryKey(),
    source: text('source').notNull(),
    fingerprint: text('fingerprint').notNull(),
    maskedText: text('masked_text').notNull(),
    reason: text('reason', { enum: ['unknown', 'corrected'] }).notNull(),
    correctedFields: text('corrected_fields'),
    createdAt: text('created_at').notNull(),
    deliveredAt: text('delivered_at'),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [
    index('capture_samples_owner_idx').on(t.ownerUserId),
    uniqueIndex('capture_samples_uq').on(t.source, t.fingerprint, t.reason),
    index('capture_samples_delivered_idx').on(t.deliveredAt, t.createdAt),
    check('capture_samples_reason_check', sql`${t.reason} IN ('unknown', 'corrected')`),
  ],
);

/** Daily cached exchange rates keyed by base currency (0043). */
export const exchangeRatesCache = sqliteTable('exchange_rates_cache', {
  baseCurrency: text('base_currency').primaryKey(),
  ratesJson: text('rates_json').notNull(),
  fetchedAt: text('fetched_at').notNull(),
});
/** Saved personal allocation plans (0042, #122). */
export const personalAllocPlans = sqliteTable(
  'personal_alloc_plans',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    isCurrent: integer('is_current').notNull().default(0),
    leanPreset: text('lean_preset', { enum: ['none', 'gentle', 'normal', 'strong', 'fastest'] })
      .notNull()
      .default('normal'),
    roundStep: integer('round_step').notNull().default(10000),
    priorityCapPct: integer('priority_cap_pct').notNull().default(50),
    triggerRuleId: text('trigger_rule_id').references(() => personalRecurringRules.id, {
      onDelete: 'set null',
    }),
    triggerCategoryId: text('trigger_category_id').references(() => personalCategories.id, {
      onDelete: 'set null',
    }),
    triggerWalletId: text('trigger_wallet_id').references(() => personalWallets.id, {
      onDelete: 'set null',
    }),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('personal_alloc_plans_user_idx').on(t.userId),
    uniqueIndex('personal_alloc_plans_current_uq')
      .on(t.userId)
      .where(sql`${t.isCurrent} = 1`),
    check('personal_alloc_plans_is_current_check', sql`${t.isCurrent} IN (0, 1)`),
    check(
      'personal_alloc_plans_lean_preset_check',
      sql`${t.leanPreset} IN ('none', 'gentle', 'normal', 'strong', 'fastest')`,
    ),
  ],
);

/** Fixed and percentage lines inside an allocation plan; a line targets a category, asset or wallet (0042, #122). */
export const personalAllocPlanLines = sqliteTable(
  'personal_alloc_plan_lines',
  {
    id: text('id').primaryKey(),
    planId: text('plan_id')
      .notNull()
      .references(() => personalAllocPlans.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lineType: text('line_type', { enum: ['fixed', 'kind'] }).notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    targetType: text('target_type', { enum: ['category', 'asset', 'wallet'] }),
    targetId: text('target_id'),
    walletId: text('wallet_id').references(() => personalWallets.id, { onDelete: 'cascade' }),
    ruleId: text('rule_id').references(() => personalRecurringRules.id, { onDelete: 'set null' }),
    amount: integer('amount'),
    bps: integer('bps'),
  },
  (t) => [
    index('personal_alloc_plan_lines_plan_idx').on(t.planId, t.sortOrder),
    index('personal_alloc_plan_lines_user_idx').on(t.userId),
    check('personal_alloc_plan_lines_line_type_check', sql`${t.lineType} IN ('fixed', 'kind')`),
    check(
      'personal_alloc_plan_lines_target_type_check',
      sql`${t.targetType} IS NULL OR ${t.targetType} IN ('category', 'asset', 'wallet')`,
    ),
    check(
      'personal_alloc_plan_lines_bps_check',
      sql`${t.bps} IS NULL OR ${t.bps} BETWEEN 0 AND 10000`,
    ),
  ],
);

/** Per-line wallet splits inside an allocation plan (0042, #122). */
export const personalAllocPlanServices = sqliteTable(
  'personal_alloc_plan_services',
  {
    planId: text('plan_id')
      .notNull()
      .references(() => personalAllocPlans.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetType: text('target_type', { enum: ['category', 'asset', 'wallet'] }).notNull(),
    targetId: text('target_id').notNull(),
    walletId: text('wallet_id')
      .notNull()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    bps: integer('bps').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.planId, t.targetType, t.targetId, t.walletId] }),
    index('personal_alloc_plan_services_user_idx').on(t.userId),
    check(
      'personal_alloc_plan_services_target_type_check',
      sql`${t.targetType} IN ('category', 'asset', 'wallet')`,
    ),
    check('personal_alloc_plan_services_bps_check', sql`${t.bps} BETWEEN 0 AND 10000`),
  ],
);

/** Manual VND conversion rate for a non-VND wallet that had none (0042, #122). */
export const personalWalletRates = sqliteTable(
  'personal_wallet_rates',
  {
    walletId: text('wallet_id')
      .primaryKey()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    forAmount: integer('for_amount').notNull(),
    vndAmount: integer('vnd_amount').notNull(),
    setOn: text('set_on').notNull(),
  },
  (t) => [index('personal_wallet_rates_user_idx').on(t.userId)],
);

/** Spreadsheet import batches (0045, #119). */
export const personalImports = sqliteTable(
  'personal_imports',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: ['gemini', 'sheet'] }).notNull(),
    headerFingerprint: text('header_fingerprint').notNull(),
    rowsHash: text('rows_hash').notNull(),
    rowCount: integer('row_count').notNull(),
    sentCount: integer('sent_count').notNull().default(0),
    unreadableCount: integer('unreadable_count').notNull().default(0),
    firstDate: text('first_date'),
    lastDate: text('last_date'),
    status: text('status', { enum: ['sending', 'done', 'undoing', 'undone'] })
      .notNull()
      .default('sending'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    undoneAt: text('undone_at'),
  },
  (t) => [
    index('personal_imports_user_created_idx').on(t.userId, t.createdAt),
    uniqueIndex('personal_imports_active_hash_uq')
      .on(t.userId, t.rowsHash)
      .where(sql`${t.status} IN ('sending', 'done')`),
    check('personal_imports_provider_check', sql`${t.provider} IN ('gemini', 'sheet')`),
    check(
      'personal_imports_status_check',
      sql`${t.status} IN ('sending', 'done', 'undoing', 'undone')`,
    ),
  ],
);

/** Planned items belonging to an import; no FK on item_id so links survive 30-day capture purge (0045, #119). */
export const personalImportItems = sqliteTable(
  'personal_import_items',
  {
    importId: text('import_id')
      .notNull()
      .references(() => personalImports.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    refKey: text('ref_key').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.importId, t.itemId] }),
    index('personal_import_items_user_item_idx').on(t.userId, t.itemId),
  ],
);

/** Snapshots of transactions replaced during import conflict resolution so undo can restore them (0045, #119). */
export const personalImportReplaced = sqliteTable(
  'personal_import_replaced',
  {
    importId: text('import_id')
      .notNull()
      .references(() => personalImports.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    snapshot: text('snapshot').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.importId, t.itemId] })],
);

/** Remembered column mappings keyed by normalised header fingerprint (0045, #119). */
export const personalImportMappings = sqliteTable(
  'personal_import_mappings',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    headerFingerprint: text('header_fingerprint').notNull(),
    mapping: text('mapping').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.headerFingerprint] })],
);

/** Remembered wallet, category and transfer-destination name mappings (0045, #119). */
export const personalImportNames = sqliteTable(
  'personal_import_names',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['wallet', 'category', 'to_wallet_default'] }).notNull(),
    nameKey: text('name_key').notNull(),
    targetId: text('target_id').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.kind, t.nameKey] }),
    check(
      'personal_import_names_kind_check',
      sql`${t.kind} IN ('wallet', 'category', 'to_wallet_default')`,
    ),
  ],
);

/** Personal contract (bank) loans (0046, #123). */
export const personalContractLoans = sqliteTable(
  'personal_contract_loans',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    lender: text('lender').notNull().default(''),
    principal: integer('principal').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    interestJson: text('interest_json').notNull(),
    principalMode: text('principal_mode', { enum: ['free', 'equal', 'annuity'] })
      .notNull()
      .default('free'),
    graceEnd: text('grace_end'),
    shortenOnPrepay: integer('shorten_on_prepay').notNull().default(1),
    dayCount: text('day_count', { enum: ['skip_first', 'skip_last'] })
      .notNull()
      .default('skip_first'),
    feeFreePerYear: integer('fee_free_per_year').notNull().default(0),
    minPrepay: integer('min_prepay').notNull().default(0),
    minPrincipalPerYear: integer('min_principal_per_year').notNull().default(0),
    paidBy: text('paid_by', { enum: ['owner', 'other'] }).notNull().default('owner'),
    fundWalletId: text('fund_wallet_id').references(() => personalWallets.id, {
      onDelete: 'set null',
    }),
    archivedAt: text('archived_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('personal_contract_loans_user_idx').on(t.userId),
    uniqueIndex('personal_contract_loans_owner_id_uq').on(t.userId, t.id),
    check(
      'personal_contract_loans_principal_mode_check',
      sql`${t.principalMode} IN ('free', 'equal', 'annuity')`,
    ),
    check('personal_contract_loans_shorten_check', sql`${t.shortenOnPrepay} IN (0, 1)`),
    check(
      'personal_contract_loans_day_count_check',
      sql`${t.dayCount} IN ('skip_first', 'skip_last')`,
    ),
    check('personal_contract_loans_paid_by_check', sql`${t.paidBy} IN ('owner', 'other')`),
  ],
);

/** Interest rate history for a personal contract loan (0046, #123). */
export const personalContractLoanRates = sqliteTable(
  'personal_contract_loan_rates',
  {
    id: text('id').primaryKey(),
    loanId: text('loan_id')
      .notNull()
      .references(() => personalContractLoans.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fromDate: text('from_date').notNull(),
    partAMicro: integer('part_a_micro').notNull(),
    partBMicro: integer('part_b_micro').notNull(),
  },
  (t) => [
    uniqueIndex('personal_contract_loan_rates_loan_date_uq').on(t.loanId, t.fromDate),
    index('personal_contract_loan_rates_user_idx').on(t.userId),
    index('personal_contract_loan_rates_loan_idx').on(t.loanId),
  ],
);

/** Early-repayment fee tiers for a personal contract loan (0046, #123). */
export const personalContractLoanFees = sqliteTable(
  'personal_contract_loan_fees',
  {
    loanId: text('loan_id')
      .notNull()
      .references(() => personalContractLoans.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fromMonth: integer('from_month').notNull(),
    feeBps: integer('fee_bps').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.loanId, t.fromMonth] }),
    index('personal_contract_loan_fees_user_idx').on(t.userId),
    index('personal_contract_loan_fees_loan_idx').on(t.loanId),
  ],
);

/** Recorded payments against a personal contract loan (0046, #123). */
export const personalContractLoanPayments = sqliteTable(
  'personal_contract_loan_payments',
  {
    id: text('id').primaryKey(),
    loanId: text('loan_id')
      .notNull()
      .references(() => personalContractLoans.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    part: text('part', { enum: ['principal', 'interest', 'fee'] }).notNull(),
    amount: integer('amount').notNull(),
    transactionId: text('transaction_id').references(() => personalTransactions.id, {
      onDelete: 'cascade',
    }),
    source: text('source', { enum: ['wallet', 'other'] }).notNull().default('wallet'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('personal_contract_loan_payments_user_idx').on(t.userId),
    index('personal_contract_loan_payments_loan_idx').on(t.loanId),
    index('personal_contract_loan_payments_tx_idx').on(t.transactionId),
    check(
      'personal_contract_loan_payments_part_check',
      sql`${t.part} IN ('principal', 'interest', 'fee')`,
    ),
    check(
      'personal_contract_loan_payments_source_check',
      sql`${t.source} IN ('wallet', 'other')`,
    ),
  ],
);

/** Extra money drawn on an existing personal contract loan (0052). */
export const personalContractLoanDisbursements = sqliteTable(
  'personal_contract_loan_disbursements',
  {
    id: text('id').primaryKey(),
    loanId: text('loan_id')
      .notNull()
      .references(() => personalContractLoans.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    amount: integer('amount').notNull(),
    transactionId: text('transaction_id').references(() => personalTransactions.id, {
      onDelete: 'cascade',
    }),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('personal_contract_loan_disbursements_user_idx').on(t.userId),
    index('personal_contract_loan_disbursements_loan_idx').on(t.loanId),
    index('personal_contract_loan_disbursements_tx_idx').on(t.transactionId),
    check('personal_contract_loan_disbursements_amount_check', sql`${t.amount} > 0`),
  ],
);

/** Bank-reported balance / interest-due figures overriding replay (0046, #123). */
export const personalContractLoanFigures = sqliteTable(
  'personal_contract_loan_figures',
  {
    id: text('id').primaryKey(),
    loanId: text('loan_id')
      .notNull()
      .references(() => personalContractLoans.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    principalLeft: integer('principal_left').notNull(),
    interestDue: integer('interest_due'),
  },
  (t) => [
    uniqueIndex('personal_contract_loan_figures_loan_date_uq').on(t.loanId, t.date),
    index('personal_contract_loan_figures_user_idx').on(t.userId),
    index('personal_contract_loan_figures_loan_idx').on(t.loanId),
  ],
);

/** Remembered category and report-exclusion defaults per loan payment part (0046, #123). */
export const personalContractLoanPartDefaults = sqliteTable(
  'personal_contract_loan_part_defaults',
  {
    loanId: text('loan_id')
      .notNull()
      .references(() => personalContractLoans.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    part: text('part', { enum: ['principal', 'interest', 'fee'] }).notNull(),
    categoryId: text('category_id').references(() => personalCategories.id, {
      onDelete: 'set null',
    }),
    excludeFromReports: integer('exclude_from_reports').notNull().default(0),
    tagsJson: text('tags_json').notNull().default('[]'),
  },
  (t) => [
    primaryKey({ columns: [t.loanId, t.part] }),
    index('personal_contract_loan_part_defaults_user_idx').on(t.userId),
    index('personal_contract_loan_part_defaults_loan_idx').on(t.loanId),
    check(
      'personal_contract_loan_part_defaults_part_check',
      sql`${t.part} IN ('principal', 'interest', 'fee')`,
    ),
    check(
      'personal_contract_loan_part_defaults_exclude_check',
      sql`${t.excludeFromReports} IN (0, 1)`,
    ),
  ],
);

/** Editable interest-cover months and stress margin per loan-linked fund wallet (0046, #123). */
export const personalLoanFundSettings = sqliteTable(
  'personal_loan_fund_settings',
  {
    walletId: text('wallet_id')
      .primaryKey()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    coverMonths: integer('cover_months').notNull().default(12),
    stressMicro: integer('stress_micro').notNull().default(20000),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('personal_loan_fund_settings_user_idx').on(t.userId)],
);

/** Fixed day-of-month trigger for an allocation plan (0046, #123, L3). */
export const personalAllocPlanDayTriggers = sqliteTable(
  'personal_alloc_plan_day_triggers',
  {
    planId: text('plan_id')
      .primaryKey()
      .references(() => personalAllocPlans.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    day: integer('day').notNull(),
  },
  (t) => [
    index('personal_alloc_plan_day_triggers_user_idx').on(t.userId),
    check('personal_alloc_plan_day_triggers_day_check', sql`${t.day} BETWEEN 1 AND 28`),
  ],
);

/** Loan repayment lines attached to an allocation plan (0046, #123 §17.5). */
export const personalAllocPlanLoans = sqliteTable(
  'personal_alloc_plan_loans',
  {
    planId: text('plan_id')
      .notNull()
      .references(() => personalAllocPlans.id, { onDelete: 'cascade' }),
    loanId: text('loan_id')
      .notNull()
      .references(() => personalContractLoans.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mode: text('mode', { enum: ['fixed', 'percent'] }).notNull(),
    amount: integer('amount'),
    bps: integer('bps'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.planId, t.loanId] }),
    index('personal_alloc_plan_loans_user_idx').on(t.userId),
    check('personal_alloc_plan_loans_mode_check', sql`${t.mode} IN ('fixed', 'percent')`),
    check(
      'personal_alloc_plan_loans_value_check',
      sql`(${t.mode} = 'fixed' AND ${t.amount} IS NOT NULL AND ${t.amount} >= 0 AND ${t.bps} IS NULL) OR (${t.mode} = 'percent' AND ${t.bps} BETWEEN 1 AND 10000 AND ${t.amount} IS NULL)`,
    ),
  ],
);

/** Saving target (amount, optional date) for a saving wallet (0046, #123 §18.7; date optional since 0057). */
export const personalSavingGoals = sqliteTable(
  'personal_saving_goals',
  {
    walletId: text('wallet_id')
      .primaryKey()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetAmount: integer('target_amount').notNull(),
    targetDate: text('target_date'),
    /** When a dated goal was first full; it then stays finished after the money is spent (0057). */
    reachedAt: text('reached_at'),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('personal_saving_goals_user_idx').on(t.userId),
    check('personal_saving_goals_target_amount_check', sql`${t.targetAmount} >= 0`),
  ],
);

/** Term deposits inside saving wallets (0049). */
export const personalTermDeposits = sqliteTable(
  'personal_term_deposits',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    walletId: text('wallet_id')
      .notNull()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    rateBps: integer('rate_bps').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    status: text('status', { enum: ['active', 'matured', 'closed_early'] })
      .notNull()
      .default('active'),
    depositTxId: text('deposit_tx_id').notNull(),
    principalTxId: text('principal_tx_id'),
    interestTxId: text('interest_tx_id'),
    remindedBeforeFor: text('reminded_before_for'),
    remindedDayFor: text('reminded_day_for'),
    note: text('note'),
    closedAt: text('closed_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    loanId: text('loan_id').references(() => personalContractLoans.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('personal_term_deposits_loan_idx').on(t.userId, t.loanId).where(sql`${t.loanId} IS NOT NULL`),
    index('personal_term_deposits_user_status_end_idx').on(t.userId, t.status, t.endDate),
    index('personal_term_deposits_status_end_idx').on(t.status, t.endDate),
    uniqueIndex('personal_term_deposits_owner_id_uq').on(t.userId, t.id),
    uniqueIndex('personal_term_deposits_owner_wallet_id_uq').on(t.userId, t.walletId, t.id),
    check('personal_term_deposits_amount_check', sql`${t.amount} > 0`),
    check('personal_term_deposits_rate_bps_check', sql`${t.rateBps} BETWEEN 0 AND 10000`),
    check(
      'personal_term_deposits_status_check',
      sql`${t.status} IN ('active', 'matured', 'closed_early')`,
    ),
    check('personal_term_deposits_end_after_start_check', sql`${t.endDate} > ${t.startDate}`),
  ],
);

// SQLite INTEGER affinity also accepts fractional values, so enforce the stored type and range.
function wholeVnd(column: AnySQLiteColumn) {
  return sql`typeof(${column}) = 'integer' AND ${column} BETWEEN 0 AND 9007199254740991`;
}

export const personalDepositLoans = sqliteTable(
  'personal_deposit_loans',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    depositId: text('deposit_id').notNull(),
    loanId: text('loan_id').notNull(),
    sortOrder: integer('sort_order').notNull(),
    typedAmount: integer('typed_amount'),
    finalAmount: integer('final_amount'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.depositId, t.loanId] }),
    foreignKey({ columns: [t.userId, t.depositId], foreignColumns: [personalTermDeposits.userId, personalTermDeposits.id] }).onDelete('cascade'),
    foreignKey({ columns: [t.userId, t.loanId], foreignColumns: [personalContractLoans.userId, personalContractLoans.id] }).onDelete('cascade'),
    index('personal_deposit_loans_loan_idx').on(t.userId, t.loanId),
    check('personal_deposit_loans_order_check', sql`${t.sortOrder} BETWEEN 0 AND 9`),
    check('personal_deposit_loans_typed_check',
      sql`${t.typedAmount} IS NULL OR (typeof(${t.typedAmount}) = 'integer' AND ${t.typedAmount} BETWEEN 1 AND 9007199254740991)`),
    check('personal_deposit_loans_final_check', sql`${t.finalAmount} IS NULL OR (${wholeVnd(t.finalAmount)})`),
  ],
);

export const personalReservationArchive = sqliteTable(
  'personal_reservation_archive',
  {
    kind: text('kind', { enum: ['purpose', 'holding', 'movement', 'loan_link'] }).notNull(),
    id: text('id').notNull(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    rowJson: text('row_json').notNull(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.id] })],
);

export const personalReservations = sqliteTable(
  'personal_reservations',
  {
    id: text('id').primaryKey().notNull(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    revision: integer('revision').notNull().default(0),
    archivedAt: text('archived_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('personal_reservations_owner_id_uq').on(t.userId, t.id),
    check('personal_reservations_revision_check', sql`${t.revision} >= 0`),
  ],
);

export const personalReservationHoldings = sqliteTable(
  'personal_reservation_holdings',
  {
    id: text('id').primaryKey().notNull(),
    userId: text('user_id').notNull(),
    reservationId: text('reservation_id'),
    walletId: text('wallet_id').notNull(),
    kind: text('kind', { enum: ['cash', 'deposit'] }).notNull(),
    depositId: text('deposit_id'),
    releasedAt: text('released_at'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.reservationId], foreignColumns: [personalReservations.userId, personalReservations.id] }).onDelete('restrict'),
    foreignKey({ columns: [t.userId, t.walletId], foreignColumns: [personalWallets.userId, personalWallets.id] }).onDelete('restrict'),
    foreignKey({ columns: [t.userId, t.walletId, t.depositId], foreignColumns: [personalTermDeposits.userId, personalTermDeposits.walletId, personalTermDeposits.id] }).onDelete('restrict'),
    uniqueIndex('personal_reservation_holdings_owner_id_uq').on(t.userId, t.id),
    index('personal_reservation_holdings_purpose_idx').on(t.userId, t.reservationId, t.releasedAt),
    index('personal_reservation_holdings_wallet_idx').on(t.userId, t.walletId, t.depositId),
    uniqueIndex('personal_reservation_holdings_active_deposit_uq')
      .on(t.depositId)
      .where(sql`${t.depositId} IS NOT NULL AND ${t.releasedAt} IS NULL`),
    uniqueIndex('personal_reservation_holdings_active_cash_uq')
      .on(t.userId, t.walletId, t.reservationId)
      .where(sql`${t.kind} = 'cash' AND ${t.reservationId} IS NOT NULL AND ${t.releasedAt} IS NULL`),
    // A cash holding without a purpose tracks released lots available for reuse.
    uniqueIndex('personal_reservation_holdings_active_free_uq')
      .on(t.userId, t.walletId)
      .where(sql`${t.kind} = 'cash' AND ${t.reservationId} IS NULL AND ${t.releasedAt} IS NULL`),
    check('personal_reservation_holdings_kind_check', sql`
      (${t.kind} = 'cash' AND ${t.depositId} IS NULL) OR
      (${t.kind} = 'deposit' AND (${t.depositId} IS NOT NULL OR ${t.releasedAt} IS NOT NULL))
    `),
  ],
);

export const personalReservationMovements = sqliteTable(
  'personal_reservation_movements',
  {
    sequence: integer('sequence').primaryKey({ autoIncrement: true }),
    id: text('id').notNull().unique(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    reservationId: text('reservation_id'),
    fromHoldingId: text('from_holding_id'),
    toHoldingId: text('to_holding_id'),
    kind: text('kind', { enum: ['contribution', 'earnings', 'move', 'release', 'payment', 'spend', 'reversal'] }).notNull(),
    amount: integer('amount').notNull(),
    date: text('date').notNull(),
    originMovementId: text('origin_movement_id'),
    reversesMovementId: text('reverses_movement_id'),
    transactionId: text('transaction_id'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.reservationId], foreignColumns: [personalReservations.userId, personalReservations.id] }).onDelete('restrict'),
    foreignKey({ columns: [t.userId, t.fromHoldingId], foreignColumns: [personalReservationHoldings.userId, personalReservationHoldings.id] }).onDelete('restrict'),
    foreignKey({ columns: [t.userId, t.toHoldingId], foreignColumns: [personalReservationHoldings.userId, personalReservationHoldings.id] }).onDelete('restrict'),
    foreignKey({ columns: [t.userId, t.transactionId], foreignColumns: [personalTransactions.userId, personalTransactions.id] }).onDelete('restrict'),
    // Check self-references at statement end so a complete history can be purged together.
    foreignKey({ columns: [t.userId, t.originMovementId], foreignColumns: [t.userId, t.id] }),
    foreignKey({ columns: [t.userId, t.reversesMovementId], foreignColumns: [t.userId, t.id] }),
    uniqueIndex('personal_reservation_movements_owner_id_uq').on(t.userId, t.id),
    uniqueIndex('personal_reservation_movements_reverse_uq').on(t.userId, t.reversesMovementId),
    index('personal_reservation_movements_origin_idx').on(t.userId, t.originMovementId),
    index('personal_reservation_movements_date_idx').on(t.userId, t.date, t.sequence),
    index('personal_reservation_movements_purpose_idx').on(t.userId, t.reservationId, t.date, t.sequence),
    index('personal_reservation_movements_from_idx').on(t.userId, t.fromHoldingId),
    index('personal_reservation_movements_to_idx').on(t.userId, t.toHoldingId),
    index('personal_reservation_movements_tx_idx').on(t.userId, t.transactionId),
    check('personal_reservation_movements_amount_check', sql`${wholeVnd(t.amount)} AND ${t.amount} > 0`),
    check('personal_reservation_movements_kind_check', sql`${t.kind} IN ('contribution', 'earnings', 'move', 'release', 'payment', 'spend', 'reversal')`),
    check('personal_reservation_movements_holding_check', sql`
      (${t.kind} IN ('contribution', 'earnings') AND ${t.fromHoldingId} IS NULL AND
       ${t.toHoldingId} IS NOT NULL AND ${t.originMovementId} IS NULL) OR
      (${t.kind} IN ('move', 'release') AND ${t.fromHoldingId} IS NOT NULL AND ${t.toHoldingId} IS NOT NULL) OR
      (${t.kind} IN ('payment', 'spend') AND ${t.fromHoldingId} IS NOT NULL AND ${t.toHoldingId} IS NULL) OR
      (${t.kind} = 'reversal' AND ${t.fromHoldingId} IS NULL AND ${t.toHoldingId} IS NULL AND ${t.originMovementId} IS NULL)
    `),
    check('personal_reservation_movements_origin_check', sql`${t.originMovementId} IS NULL OR ${t.originMovementId} <> ${t.id}`),
    check('personal_reservation_movements_reversal_check', sql`
      (${t.kind} = 'reversal' AND ${t.reversesMovementId} IS NOT NULL AND ${t.reversesMovementId} <> ${t.id}) OR
      (${t.kind} <> 'reversal' AND ${t.reversesMovementId} IS NULL)
    `),
  ],
);

export const personalLoanSettings = sqliteTable(
  'personal_loan_settings',
  {
    loanId: text('loan_id').primaryKey().notNull(),
    userId: text('user_id').notNull(),
    monthlyTarget: integer('monthly_target'),
    scheduledEndDate: text('scheduled_end_date'),
    cutoverDate: text('cutover_date'),
    cutoverVersion: integer('cutover_version'),
    needsReview: integer('needs_review', { mode: 'boolean' }).notNull().default(false),
    revision: integer('revision').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.loanId], foreignColumns: [personalContractLoans.userId, personalContractLoans.id] }).onDelete('restrict'),
    index('personal_loan_settings_owner_idx').on(t.userId, t.loanId),
    check('personal_loan_settings_target_check', sql`${t.monthlyTarget} IS NULL OR (${wholeVnd(t.monthlyTarget)})`),
    check('personal_loan_settings_revision_check', sql`${t.revision} >= 0`),
    check('personal_loan_settings_review_check', sql`${t.needsReview} IN (0, 1)`),
    check('personal_loan_settings_cutover_check', sql`
      (${t.cutoverDate} IS NULL AND ${t.cutoverVersion} IS NULL) OR
      (${t.cutoverDate} IS NOT NULL AND ${t.cutoverVersion} IS NOT NULL AND ${t.cutoverVersion} > 0)
    `),
  ],
);

export const personalLoanObligations = sqliteTable(
  'personal_loan_obligations',
  {
    id: text('id').primaryKey().notNull(),
    userId: text('user_id').notNull(),
    loanId: text('loan_id').notNull(),
    type: text('type', { enum: ['monthly', 'annual'] }).notNull(),
    date: text('date').notNull(),
    principal: integer('principal').notNull().default(0),
    interest: integer('interest').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.loanId], foreignColumns: [personalContractLoans.userId, personalContractLoans.id] }).onDelete('restrict'),
    uniqueIndex('personal_loan_obligations_owner_loan_id_uq').on(t.userId, t.loanId, t.id),
    uniqueIndex('personal_loan_obligations_type_date_uq').on(t.userId, t.loanId, t.type, t.date),
    index('personal_loan_obligations_date_idx').on(t.userId, t.date),
    check('personal_loan_obligations_principal_check', sql`${wholeVnd(t.principal)}`),
    check('personal_loan_obligations_interest_check', sql`${wholeVnd(t.interest)}`),
    check('personal_loan_obligations_type_check', sql`${t.type} = 'annual' OR (${t.type} = 'monthly' AND ${t.principal} = 0)`),
  ],
);

export const personalLoanPaymentAllocations = sqliteTable(
  'personal_loan_payment_allocations',
  {
    id: text('id').primaryKey().notNull(),
    userId: text('user_id').notNull(),
    loanId: text('loan_id').notNull(),
    transactionId: text('transaction_id'),
    obligationId: text('obligation_id'),
    date: text('date').notNull(),
    principal: integer('principal').notNull().default(0),
    extraPrincipal: integer('extra_principal').notNull().default(0),
    interest: integer('interest').notNull().default(0),
    fee: integer('fee').notNull().default(0),
    source: text('source', { enum: ['wallet', 'other'] }).notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.loanId], foreignColumns: [personalContractLoans.userId, personalContractLoans.id] }).onDelete('restrict'),
    foreignKey({ columns: [t.userId, t.loanId, t.obligationId], foreignColumns: [personalLoanObligations.userId, personalLoanObligations.loanId, personalLoanObligations.id] }).onDelete('restrict'),
    foreignKey({ columns: [t.userId, t.transactionId], foreignColumns: [personalTransactions.userId, personalTransactions.id] }).onDelete('restrict'),
    uniqueIndex('personal_loan_payment_allocations_tx_uq').on(t.userId, t.transactionId),
    index('personal_loan_payment_allocations_date_idx').on(t.userId, t.loanId, t.date),
    index('personal_loan_payment_allocations_due_idx').on(t.userId, t.loanId, t.obligationId),
    check('personal_loan_payment_allocations_principal_check', sql`${wholeVnd(t.principal)}`),
    check('personal_loan_payment_allocations_extra_principal_check', sql`${wholeVnd(t.extraPrincipal)}`),
    check('personal_loan_payment_allocations_interest_check', sql`${wholeVnd(t.interest)}`),
    check('personal_loan_payment_allocations_fee_check', sql`${wholeVnd(t.fee)}`),
    check('personal_loan_payment_allocations_total_check', sql`${t.principal} + ${t.extraPrincipal} + ${t.interest} + ${t.fee} BETWEEN 1 AND 9007199254740991`),
    check('personal_loan_payment_allocations_source_check', sql`
      (${t.source} = 'wallet' AND ${t.transactionId} IS NOT NULL) OR
      (${t.source} = 'other' AND ${t.transactionId} IS NULL)
    `),
  ],
);

export const personalLoanPrincipalAnchors = sqliteTable(
  'personal_loan_principal_anchors',
  {
    id: text('id').primaryKey().notNull(),
    userId: text('user_id').notNull(),
    loanId: text('loan_id').notNull(),
    date: text('date').notNull(),
    principal: integer('principal').notNull(),
    kind: text('kind', { enum: ['opening', 'cutover', 'correction'] }).notNull(),
    supersedesAnchorId: text('supersedes_anchor_id'),
    reversedAt: text('reversed_at'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.loanId], foreignColumns: [personalContractLoans.userId, personalContractLoans.id] }).onDelete('restrict'),
    foreignKey({ columns: [t.userId, t.loanId, t.supersedesAnchorId], foreignColumns: [t.userId, t.loanId, t.id] }),
    uniqueIndex('personal_loan_principal_anchors_owner_loan_id_uq').on(t.userId, t.loanId, t.id),
    uniqueIndex('personal_loan_principal_anchors_baseline_uq')
      .on(t.userId, t.loanId)
      .where(sql`${t.kind} IN ('opening', 'cutover') AND ${t.reversedAt} IS NULL`),
    index('personal_loan_principal_anchors_date_idx').on(t.userId, t.loanId, t.date, t.createdAt),
    index('personal_loan_principal_anchors_supersedes_idx').on(t.userId, t.loanId, t.supersedesAnchorId),
    check('personal_loan_principal_anchors_principal_check', sql`${wholeVnd(t.principal)}`),
    check('personal_loan_principal_anchors_kind_check', sql`${t.kind} IN ('opening', 'cutover', 'correction')`),
    check('personal_loan_principal_anchors_supersedes_check', sql`${t.supersedesAnchorId} IS NULL OR ${t.supersedesAnchorId} <> ${t.id}`),
  ],
);

export const personalWriteReceipts = sqliteTable(
  'personal_write_receipts',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    requestId: text('request_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    resultJson: text('result_json').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.requestId] }),
    check('personal_write_receipts_request_check', sql`length(${t.requestId}) > 0`),
    check('personal_write_receipts_fingerprint_check', sql`length(${t.fingerprint}) > 0`),
    check('personal_write_receipts_result_check', sql`json_valid(${t.resultJson})`),
  ],
);

/** What is kept of one bank check besides its lines (0063). Counts, gaps and difference are JSON. */
export const personalImportDetails = sqliteTable(
  'personal_import_details',
  {
    importId: text('import_id')
      .primaryKey()
      .references(() => personalImports.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['pictures', 'video', 'receipt', 'statement'] }).notNull(),
    bank: text('bank').notNull(),
    periodFrom: text('period_from'),
    periodTo: text('period_to'),
    counts: text('counts').notNull().default('{}'),
    gaps: text('gaps').notNull().default('[]'),
    differences: text('differences').notNull().default('[]'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    leftAt: text('left_at'),
    keepUntil: text('keep_until').notNull(),
    linesRemovedAt: text('lines_removed_at'),
  },
  (t) => [
    index('personal_import_details_user_idx').on(t.userId),
    check('personal_import_details_kind_check', sql`${t.kind} IN ('pictures', 'video', 'receipt', 'statement')`),
  ],
);

/** The lines of a bank check, removed after 90 days (0063). No balance, full account number or picture. */
export const personalBankLines = sqliteTable(
  'personal_bank_lines',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    importId: text('import_id')
      .notNull()
      .references(() => personalImports.id, { onDelete: 'cascade' }),
    refKey: text('ref_key').notNull(),
    walletId: text('wallet_id').references(() => personalWallets.id, { onDelete: 'set null' }),
    last4: text('last4'),
    kind: text('kind', { enum: ['account', 'card'] }).notNull(),
    date: text('date').notNull(),
    time: text('time').notNull(),
    direction: text('direction', { enum: ['in', 'out'] }),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull(),
    code: text('code'),
    words: text('words').notNull(),
    doubts: text('doubts').notNull().default('[]'),
    confirmed: text('confirmed').notNull().default('[]'),
    /** The answer to an overlap: 1 a separate payment, 0 a copy to drop. */
    overlapKeep: integer('overlap_keep'),
    state: text('state').notNull(),
    matchKind: text('match_kind'),
    matchId: text('match_id'),
    chosen: text('chosen'),
    notSame: text('not_same').notNull().default('[]'),
    keepMine: text('keep_mine'),
    itemId: text('item_id'),
    createdAt: text('created_at').notNull(),
    deleteAfter: text('delete_after').notNull(),
  },
  (t) => [
    uniqueIndex('personal_bank_lines_import_ref_uq').on(t.importId, t.refKey),
    index('personal_bank_lines_user_ref_idx').on(t.userId, t.refKey),
    index('personal_bank_lines_item_idx').on(t.itemId),
    index('personal_bank_lines_delete_after_idx').on(t.deleteAfter),
    check('personal_bank_lines_amount_check', sql`typeof(${t.amount}) = 'integer'`),
    check('personal_bank_lines_last4_check', sql`${t.last4} IS NULL OR ${t.last4} GLOB '[0-9][0-9][0-9][0-9]'`),
    check('personal_bank_lines_confirmed_check', sql`json_type(${t.confirmed}) = 'array'`),
    check('personal_bank_lines_overlap_check', sql`${t.overlapKeep} IS NULL OR ${t.overlapKeep} IN (0, 1)`),
  ],
);

/** How far each wallet was checked, per import, so that undo brings the earlier mark back (0063). */
export const personalBankChecked = sqliteTable(
  'personal_bank_checked',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    walletId: text('wallet_id')
      .notNull()
      .references(() => personalWallets.id, { onDelete: 'cascade' }),
    importId: text('import_id')
      .notNull()
      .references(() => personalImports.id, { onDelete: 'cascade' }),
    checkedUpTo: text('checked_up_to').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.walletId, t.importId] })],
);

/** Group payments recorded from a bank check, listed again by undo (0063). */
export const personalImportGroupPayments = sqliteTable(
  'personal_import_group_payments',
  {
    importId: text('import_id')
      .notNull()
      .references(() => personalImports.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    paymentId: text('payment_id').notNull(),
    tripId: text('trip_id').notNull(),
    personName: text('person_name').notNull(),
    amount: integer('amount').notNull(),
    createdAt: text('created_at').notNull(),
    /** The bank line's reference: the line is settled while these payments stay confirmed. */
    refKey: text('ref_key').notNull(),
    generation: text('generation'),
  },
  (t) => [
    primaryKey({ columns: [t.importId, t.paymentId] }),
    uniqueIndex('personal_import_group_payments_claim').on(t.userId, t.refKey, t.generation),
    index('personal_import_group_payments_user_idx').on(t.userId),
    check('personal_import_group_payments_amount_check', sql`typeof(${t.amount}) = 'integer'`),
  ],
);

/** Entries saved as Other from a bank check, still to be given a category (0063). */
export const personalEntriesToUpdate = sqliteTable(
  'personal_entries_to_update',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    transactionId: text('transaction_id')
      .notNull()
      .references(() => personalTransactions.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.transactionId] })],
);
