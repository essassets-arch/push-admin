import type { AdminRoleCode, PermissionCode } from '@ess-push/shared';

export interface AdminProfile {
  id: string;
  email: string;
  fullName: string;
  role: AdminRoleCode;
  permissions: PermissionCode[];
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface GameFirebaseLinkSummary {
  id: string;
  isPrimary: boolean;
  firebaseAndroidApp: {
    id: string;
    firebaseAppId: string;
    packageName: string;
    platform?: 'ANDROID' | 'IOS';
    appleTeamId?: string | null;
    displayName: string;
    active: boolean;
    firebaseProject: {
      id: string;
      projectId: string;
      projectNumber: string;
      displayName: string;
    };
  };
}

export interface GameListItem {
  id: string;
  slug: string;
  name: string;
  packageId: string;
  platform: 'ANDROID' | 'IOS';
  platforms?: Array<'ANDROID' | 'IOS'>;
  currentVersion: string;
  targetingEnabled: boolean;
  status: 'ACTIVE' | 'PAUSED' | 'DRAFT' | 'ARCHIVED';
  defaultChannelId: string;
  deepLinkScheme: string | null;
  lastActivityAt: string | null;
  createdAt: string;
  updatedAt: string;
  firebaseProjectId: string | null;
  firebaseAppId: string | null;
  iosFirebaseAppId?: string | null;
  registeredInstallations: number;
  activeTokens: number;
  androidEligibleCount?: number;
  iosEligibleCount?: number;
  lastSubscriberSyncAt?: string | null;
  totalInstallations?: number;
  activeTokenCount?: number;
}

export interface GameDetailResponse {
  game: {
    id: string;
    slug: string;
    name: string;
    packageId: string;
    platform: 'ANDROID' | 'IOS';
    currentVersion: string;
    targetingEnabled: boolean;
    status: 'ACTIVE' | 'PAUSED' | 'DRAFT' | 'ARCHIVED';
    defaultChannelId: string;
    deepLinkScheme: string | null;
    lastActivityAt: string | null;
    createdAt: string;
    updatedAt: string;
    firebaseLinks: GameFirebaseLinkSummary[];
    sdkKeys: Array<{
      id: string;
      keyId: string;
      keyVersion: number;
      status: 'ACTIVE' | 'ROTATING' | 'REVOKED';
      expiresAt: string | null;
      lastUsedAt: string | null;
      createdAt: string;
    }>;
  };
  statistics: {
    gameId: string;
    totalInstallations: number;
    activeTokens: number;
    staleTokens: number;
    invalidTokens: number;
    permissionGranted: number;
    campaignsTargetingGame: number;
    deliveries: {
      submitted: number;
      fcmAccepted: number;
      failedPermanent: number;
      failedTransient: number;
      fcmAcceptanceRatePct: number;
    };
    telemetry: {
      received: number;
      displayed: number;
      opened: number;
      actionClicked: number;
      openRateVsFcmAcceptedPct: number;
    };
  };
}

export interface InstallationItem {
  id: string;
  gameId: string;
  installationUuid: string;
  platform: 'ANDROID' | 'IOS';
  appVersion: string;
  sdkVersion?: string;
  osVersion: string | null;
  deviceModel: string | null;
  locale: string;
  timezone: string;
  countryCode: string | null;
  identifierType?: 'FID' | 'FCM_TOKEN';
  fcmTokenMasked: string;
  tokenStatus: 'VALID' | 'STALE' | 'INVALID' | 'UNREGISTERED';
  permissionStatus: 'GRANTED' | 'PROVISIONAL' | 'DENIED' | 'NOT_DETERMINED' | 'UNKNOWN';
  attestationStatus?:
    | 'UNVERIFIED'
    | 'DEV_BYPASS'
    | 'APP_CHECK_VERIFIED'
    | 'PLAY_INTEGRITY_VERIFIED'
    | 'HMAC_VERIFIED'
    | 'FAILED';
  attestationVerifiedAt?: string | null;
  status: 'ACTIVE' | 'DISABLED' | 'REVOKED';
  lastTokenUpdatedAt: string;
  lastHeartbeatAt: string | null;
  lastActivityAt: string;
  createdAt: string;
  game: {
    id: string;
    slug: string;
    name: string;
    packageId: string;
  };
  isDuplicateToken?: boolean;
}

export interface InstallationDetailResponse {
  installation: InstallationItem & {
    firebaseAndroidApp: {
      id: string;
      firebaseAppId: string;
      packageName: string;
    };
    topicSubscriptions: Array<{
      id: string;
      topicName: string;
      subscribed: boolean;
      syncedAt: string;
    }>;
  };
  recentDeliveries: Array<{
    id: string;
    campaignId: string;
    status: string;
    errorCode: string | null;
    sentAt: string | null;
    createdAt: string;
    campaign: { id: string; name: string; title: string };
  }>;
}

export interface CampaignTargetSummary {
  id: string;
  gameId: string;
  topicName: string | null;
  estimatedInstallations: number;
  game: {
    id: string;
    name: string;
    slug: string;
    packageId: string;
    targetingEnabled?: boolean;
  };
}

export type NotificationType = 'TEXT' | 'IMAGE' | 'IMAGE_URL';

export interface CampaignListItem {
  id: string;
  name: string;
  notificationType?: NotificationType;
  title: string;
  body: string;
  imageUrl: string | null;
  category: string;
  deepLink: string | null;
  clickUrl?: string | null;
  customDataJson: Record<string, string>;
  language: string;
  priority: 'NORMAL' | 'HIGH';
  targetMode:
    | 'ALL_GAMES'
    | 'SINGLE_GAME'
    | 'SELECTED_GAMES'
    | 'SPECIFIC_DEVICES'
    | 'TOPIC'
    | 'SEGMENT';
  targetInstallationIdsJson?: string[] | null;
  status:
    | 'DRAFT'
    | 'SCHEDULED'
    | 'QUEUED'
    | 'PROCESSING'
    | 'COMPLETED'
    | 'PARTIALLY_FAILED'
    | 'FAILED'
    | 'CANCELLED';
  estimatedTargetCount: number;
  submittedCount: number;
  fcmAcceptedCount: number;
  failedCount: number;
  submittedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  targets: CampaignTargetSummary[];
  schedule: {
    id: string;
    scheduledForUtc: string;
    displayTimezone: string;
    status: string;
  } | null;
  createdBy: { id: string; fullName: string; email: string } | null;
  telemetry: {
    received: number;
    displayed: number;
    opened: number;
    actionClicked: number;
  };
}

export interface CampaignDetailMetrics {
  targetedRecipients: number;
  submitted: number;
  successfullySent: number;
  confirmedDelivered: number | null;
  impressions: number | null;
  uniqueClicks: number;
  totalClicks: number;
  notClicked: number;
  pendingCount: number;
  failedCount: number;
  retryableFailedCount: number;
  permanentFailedCount: number;
  acceptanceRatePct: number | null;
  confirmedDeliveryRatePct: number | null;
  ctrPct: number | null;
  ctrVsConfirmedDeliveredPct: number | null;
}

export interface CampaignPerApplicationBreakdownItem {
  gameId: string;
  gameName: string;
  packageId: string;
  targetedRecipients: number;
  submitted: number;
  accepted: number;
  confirmedDelivered: number | null;
  uniqueClicks: number;
  totalClicks: number;
  notClicked: number;
  failed: number;
  invalidTokens: number;
  pending: number;
  acceptanceRatePct: number | null;
  ctrPct: number | null;
}

export interface CampaignDetailResponse extends CampaignListItem {
  deliveriesByStatus: Record<string, number>;
  template: { id: string; name: string; language: string } | null;
  metrics?: CampaignDetailMetrics;
  perApplicationBreakdown?: CampaignPerApplicationBreakdownItem[];
  recentClicks?: Array<{
    id: string;
    eventType: string;
    occurredAtUtc: string;
    gameName: string;
    installationId: string;
    platform: 'ANDROID' | 'IOS';
    deviceModel: string | null;
    appVersion: string;
    fcmTokenMasked: string;
  }>;
}

export interface NotificationHistoryItem {
  id: string;
  name: string;
  notificationType: NotificationType;
  title: string;
  body: string;
  imageUrl: string | null;
  clickUrl: string | null;
  deepLink: string | null;
  targetMode: CampaignListItem['targetMode'];
  status: CampaignListItem['status'];
  targetGames: Array<{ id: string; name: string; slug: string; packageId: string }>;
  createdBy: { id: string; fullName: string; email: string } | null;
  schedule: {
    id: string;
    scheduledForUtc: string;
    displayTimezone: string;
    status: string;
  } | null;
  submittedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  targetedRecipients: number;
  sentCount: number;
  acceptedCount: number;
  confirmedDeliveredCount: number | null;
  impressionsCount: number | null;
  uniqueClickedCount: number;
  totalClickedCount: number;
  notClickedCount: number;
  pendingCount: number;
  failedCount: number;
  retryableFailedCount: number;
  permanentFailedCount: number;
  acceptanceRatePct: number | null;
  ctrPct: number | null;
  ctrVsConfirmedDeliveredPct: number | null;
}

export interface NotificationHistoryResponse {
  range: {
    preset: string;
    from: string;
    to: string;
    fromDate: string;
    toDate: string;
    displayTimezone: string;
  };
  filters: {
    gameId: string | null;
    status: string | null;
    notificationType: string | null;
    search: string | null;
  };
  audience: {
    totalRegisteredDevices: number;
    notificationEnabledDevices: number;
    eligibleDevices: number;
  };
  downloads?: {
    totalDownloads: number | null;
    androidDownloads: number | null;
    iosDownloads: number | null;
    rangeStatus: 'AVAILABLE' | 'PENDING_STORE_REPORT' | 'NO_DATA_IN_RANGE' | 'NOT_CONNECTED';
    latestAvailableDate: string | null;
  };
  summary: {
    totalCampaigns: number;
    totalTargetedRecipients: number;
    totalSubmitted: number;
    successfullySent: number;
    confirmedDelivered: number | null;
    confirmedDeliveredRaw: number;
    impressions: number | null;
    impressionsRaw: number;
    uniqueClicks: number;
    totalClicks: number;
    deliveredButNotClicked: number;
    confirmedDeliveredNotClicked: number | null;
    pendingNotifications: number;
    failedNotifications: number;
    failedRetryable: number;
    failedPermanent: number;
    failedUninstalled?: number;
    failedDeliveryErrors?: number;
    deliveryRatePct: number | null;
    confirmedDeliveryRatePct: number | null;
    ctrPct: number | null;
    ctrVsConfirmedDeliveredPct: number | null;
  };
  dailySeries: Array<{
    day: string;
    submitted: number;
    fcmAccepted: number;
    failed: number;
    received: number;
    displayed: number;
    opened: number;
    clicked: number;
  }>;
  items: NotificationHistoryItem[];
  pagination: PaginationMeta;
  metricDefinitions: Record<string, string>;
}

export interface DeliveryRowItem {
  id: string;
  deliveryKey: string;
  deliveryChannel: 'TOKEN' | 'FID' | 'TOPIC';
  topicName: string | null;
  fcmMessageId: string | null;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  attemptCount: number;
  retryOfDeliveryId: string | null;
  sentAt: string | null;
  createdAt: string;
  game: { id: string; name: string; slug: string; packageId: string };
  installation: {
    id: string;
    installationUuid: string;
    platform?: 'ANDROID' | 'IOS';
    deviceModel?: string | null;
    appVersion: string;
    fcmTokenMasked: string;
    tokenStatus: string;
    status: string;
  } | null;
}

export interface TargetEstimateResponse {
  targetMode: string;
  totalEstimatedInstallations: number;
  affectedGames: Array<{
    gameId: string;
    slug: string;
    name: string;
    packageId: string;
    topicName: string | null;
    estimatedInstallations: number;
    androidEligible?: number;
    iosEligible?: number;
  }>;
  audienceSummary?: {
    selectedApplications: number;
    totalRegisteredDevices: number;
    eligibleSubscribers: number;
    androidSubscribers: number;
    iosSubscribers: number;
    excludedSubscribers: number;
    invalidSubscriptions: number;
    estimatedRecipients: number;
    geographicCoverage: string;
    appliedFilters: string[];
    calculatedAt: string;
  };
}

export interface ScheduleListItem {
  id: string;
  campaignId: string;
  scheduledForUtc: string;
  displayTimezone: string;
  status: 'SCHEDULED' | 'ENQUEUED' | 'EXECUTED' | 'CANCELLED' | 'FAILED';
  executedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  campaign: {
    id: string;
    name: string;
    title: string;
    body: string;
    status: string;
    targetMode: string;
    estimatedTargetCount: number;
    targets: Array<{
      game: { id: string; name: string; slug: string; packageId: string };
    }>;
    createdBy?: { id: string; fullName: string; email: string } | null;
  };
}

export interface TemplateItem {
  id: string;
  gameId: string | null;
  name: string;
  language: string;
  notificationType?: NotificationType;
  title: string;
  body: string;
  imageUrl: string | null;
  deepLink: string | null;
  clickUrl?: string | null;
  customPayloadJson: Record<string, string>;
  variablesSchemaJson: string[];
  createdAt: string;
  updatedAt: string;
  game: { id: string; name: string; slug: string } | null;
}

export interface OverviewAnalyticsResponse {
  range: {
    preset: string;
    from: string;
    to: string;
    fromDate?: string;
    toDate?: string;
    displayTimezone: string;
  };
  summary: {
    totalGames: number;
    activeGames: number;
    targetingEnabledGames: number;
    totalInstallations: number;
    activeInstallations: number;
    newInstallationsInRange?: number;
    totalCampaigns: number;
    scheduledCampaigns: number;
    messagesSubmitted: number;
    fcmAccepted: number;
    failedSends: number;
    failedPermanent: number;
    failedTransient: number;
    deliveryTelemetryReceived: number;
    notificationsDisplayed: number;
    notificationsOpened: number;
    notificationActionsClicked: number;
  };
  rates: {
    fcmAcceptanceRatePct: number | null;
    openRateVsFcmAcceptedPct: number | null;
    openRateVsDisplayedPct: number | null;
  };
  metricDefinitions: Record<string, string>;
  dailySeries: Array<{
    day: string;
    submitted: number;
    fcmAccepted: number;
    failed: number;
    received: number;
    displayed: number;
    opened: number;
  }>;
  recentCampaigns: Array<{
    id: string;
    name: string;
    title: string;
    status: string;
    targetMode: string;
    submittedCount: number;
    fcmAcceptedCount: number;
    failedCount: number;
    createdAt: string;
    submittedAt: string | null;
    targets: Array<{ game: { id: string; name: string; slug: string } }>;
    schedule: { scheduledForUtc: string; displayTimezone: string; status: string } | null;
  }>;
}

export interface GameAnalyticsRow {
  id: string;
  slug: string;
  name: string;
  packageId: string;
  status: string;
  targetingEnabled: boolean;
  currentVersion: string;
  lastActivityAt: string | null;
  totalInstallations: number;
  activeValidTokens: number;
  messagesSubmitted: number;
  fcmAccepted: number;
  failedSends: number;
  failedPermanent: number;
  failedTransient: number;
  deliveryTelemetryReceived: number;
  notificationsDisplayed: number;
  notificationsOpened: number;
  rates: {
    fcmAcceptanceRatePct: number | null;
    openRateVsFcmAcceptedPct: number | null;
    openRateVsDisplayedPct: number | null;
  };
}

export interface EligibilityExclusionBreakdown {
  grantedButUnregisteredToken: number;
  grantedButInvalidOrStaleToken: number;
  permissionDeniedValidToken: number;
  permissionDeniedInactiveToken: number;
  deviceDisabledOrRevoked: number;
  gameTargetingPaused: number;
  otherIneligible: number;
  grantedButIneligibleTotal: number;
}

export interface PublisherPerGameRow {
  id: string;
  slug: string;
  name: string;
  packageId: string;
  status: string;
  targetingEnabled: boolean;
  currentVersion: string;
  lastActivityAt: string | null;
  storeDownloads: number | null;
  androidDownloads: number | null;
  iosDownloads: number | null;
  totalRegistered: number;
  uninstalledDevices?: number | null;
  unregisteredTokens?: number;
  ineligibleDevices?: number;
  registeredInRange: number;
  activeDevices: number;
  activePlayers24h?: number;
  activePlayers7d?: number;
  activeInRange: number;
  eligibleDevices: number;
  androidRegistered: number;
  iosRegistered: number;
  permissions: {
    granted: number;
    provisional: number;
    denied: number;
    notDetermined: number;
    unknown: number;
  };
  messagesSubmitted: number;
  fcmAccepted: number;
  confirmedDelivered?: number | null;
  failedSends: number;
  failedPermanent: number;
  failedTransient: number;
  received: number;
  displayed: number;
  opened: number;
  actionClicked: number;
  clicked: number;
  totalClicks?: number;
  rates: {
    allowedRatePct: number | null;
    fcmAcceptanceRatePct: number | null;
    clickRateVsConfirmedDeliveredPct?: number | null;
    clickRateVsAcceptedPct: number | null;
    clickRateVsDisplayedPct: number | null;
  };
}

export interface RecentNotificationClickItem {
  id: string;
  campaignId: string;
  campaignName: string;
  notificationTitle: string;
  gameId: string;
  gameName: string;
  installationId: string;
  platform: 'ANDROID' | 'IOS';
  deviceModel: string | null;
  fcmTokenMasked: string;
  notificationId: string | null;
  eventType: 'notification_opened' | 'notification_action_clicked';
  occurredAtUtc: string;
}

export interface PublisherAnalyticsResponse {
  range: { preset: string; from: string; to: string; displayTimezone: string };
  filters: { gameId: string | null; platform: 'ANDROID' | 'IOS' | null };
  storeDownloads: {
    hasStoreData: boolean;
    hasAnyStoreData?: boolean;
    rangeStatus?: 'AVAILABLE' | 'PENDING_STORE_REPORT' | 'NO_DATA_IN_RANGE' | 'NOT_CONNECTED';
    totalDownloads: number | null;
    androidDownloads: number | null;
    iosDownloads: number | null;
    fromDate?: string;
    toDate?: string;
    earliestAvailableDate?: string | null;
    latestAvailableDate?: string | null;
    latestAvailableDayDownloads?: number | null;
    allTimeSyncedDownloads?: number;
    lastUpdatedAt: string | null;
    sources: string[];
  };
  devices: {
    totalRegistered: number;
    confirmedUninstalls?: number | null;
    uninstalledDevices?: number | null;
    registeredInRange: number;
    activeDevices: number;
    activePlayers24h?: number;
    activePlayers7d?: number;
    activePlayers30d?: number;
    activeInRange: number;
    eligibleDevices: number;
    ineligibleDevices?: number;
    androidRegistered: number;
    iosRegistered: number;
    androidEligible: number;
    iosEligible: number;
    permissions: {
      granted: number;
      provisional: number;
      denied: number;
      notDetermined: number;
      unknown: number;
      optInRatePct: number | null;
      deniedRatePct?: number | null;
    };
    tokenHealth: {
      valid: number;
      stale: number;
      invalid: number;
      unregistered: number;
    };
    statusBreakdown: {
      active: number;
      disabled: number;
      revoked: number;
    };
    exclusionBreakdown?: EligibilityExclusionBreakdown;
  };
  notifications: {
    totalCampaigns?: number;
    draftOrScheduledCampaigns?: number;
    targetedRecipients?: number;
    submitted: number;
    fcmAccepted: number;
    confirmedDelivered?: number | null;
    confirmedDeliveredRaw?: number;
    unconfirmedDeliveries?: number;
    deliveryCoverageReliable?: boolean;
    deliveryTelemetryNote?: string | null;
    impressions?: number | null;
    pending?: number;
    processing?: number;
    skipped?: number;
    cancelled?: number;
    retryAttempts?: number;
    unreconciledRecipients?: number;
    failed: number;
    failedPermanent: number;
    failedTransient: number;
    received: number;
    displayed: number;
    opened: number;
    actionClicked: number;
    clicked: number;
    uniqueClicks?: number;
    totalClicks?: number;
    deliveredButNotClicked?: number | null;
    acceptedNotClicked?: number;
    rates: {
      registeredVsDownloadsPct: number | null;
      allowedVsRegisteredPct: number | null;
      deniedVsRegisteredPct?: number | null;
      eligibleVsRegisteredPct: number | null;
      fcmAcceptanceRatePct: number | null;
      attemptFailureRatePct?: number | null;
      deliveryRatePct?: number | null;
      receivedVsAcceptedPct: number | null;
      displayedVsAcceptedPct: number | null;
      sentBasedCtrPct?: number | null;
      clickRateVsConfirmedDeliveredPct?: number | null;
      clickRateVsAcceptedPct: number | null;
      clickRateVsDisplayedPct: number | null;
    };
  };
  dailySeries: Array<{
    day: string;
    submitted: number;
    fcmAccepted: number;
    failed: number;
    received: number;
    displayed: number;
    opened: number;
    clicked: number;
  }>;
  errorBreakdown: Array<{ errorCode: string; status: string; count: number }>;
  perGame: PublisherPerGameRow[];
  recentClicks: RecentNotificationClickItem[];
  metricDefinitions: Record<string, string>;
}

export interface StoreDownloadsSyncStatus {
  syncing: boolean;
  googlePlayConfigured: boolean;
  appleConfigured: boolean;
  googlePlayBucket: string | null;
  appleVendorNumber: string | null;
  intervalHours: number;
  lastResult: {
    startedAt: string;
    completedAt: string;
    daysBack: number;
    googlePlay: {
      configured: boolean;
      status: 'ok' | 'skipped' | 'error';
      rowsUpserted: number;
      downloadsSynced: number;
      gamesMatched: number;
      error: string | null;
    };
    appleAppStore: {
      configured: boolean;
      status: 'ok' | 'skipped' | 'error';
      rowsUpserted: number;
      downloadsSynced: number;
      gamesMatched: number;
      error: string | null;
    };
  } | null;
}

export interface DeviceBreakdownSummary {
  totalRegistered: number;
  activeDevices: number;
  eligibleDevices: number;
  ineligibleDevices?: number;
  androidCount: number;
  iosCount: number;
  permissions: {
    granted: number;
    provisional: number;
    denied: number;
    notDetermined: number;
    unknown: number;
  };
  tokens: {
    valid: number;
    stale: number;
    invalid: number;
    unregistered: number;
  };
  statuses: {
    active: number;
    disabled: number;
    revoked: number;
  };
  exclusionBreakdown?: EligibilityExclusionBreakdown;
  attestations: {
    verified: number;
    signedKey: number;
    devTest: number;
    unverified: number;
    failed: number;
  };
}

export interface AdminAccountItem {
  id: string;
  email: string;
  fullName: string;
  status: 'ACTIVE' | 'DISABLED' | 'LOCKED';
  failedLoginCount: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  role: {
    id: string;
    code: AdminRoleCode;
    name: string;
    description: string;
  };
}

export interface AuditLogItem {
  id: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  beforeJson: unknown;
  afterJson: unknown;
  createdAt: string;
}

export interface FirebaseProjectsResponse {
  runtimeStatus: {
    initialized: boolean;
    dryRun: boolean;
    projectId: string;
    initError: string | null;
  };
  projects: Array<{
    id: string;
    projectId: string;
    projectNumber: string;
    displayName: string;
    fcmSenderId: string;
    isDefault: boolean;
    active: boolean;
    androidApps: Array<{
      id: string;
      firebaseAppId: string;
      packageName: string;
      displayName: string;
      active: boolean;
      gameLinks: Array<{
        game: {
          id: string;
          slug: string;
          name: string;
          status: string;
          targetingEnabled: boolean;
        };
      }>;
    }>;
  }>;
}
