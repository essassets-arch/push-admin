using System;
using System.Collections.Generic;
using System.Runtime.Serialization;
using System.Threading;
using System.Threading.Tasks;
using ESS.MultiGameNotifications.Core;
using ESS.MultiGameNotifications.Handlers;
using ESS.MultiGameNotifications.Models;
using ESS.MultiGameNotifications.Networking;
using ESS.MultiGameNotifications.Utilities;
using NUnit.Framework;
using UnityEngine;

namespace ESS.MultiGameNotifications.Tests.Runtime
{
    public sealed class ESSNotificationRuntimeTests
    {
        private List<string> _capturedLogs;

        [SetUp]
        public void SetUp()
        {
            _capturedLogs = new List<string>();
            ESSNotificationLogger.DebugLoggingEnabled = true;
            ESSNotificationLogger.CustomLogSink = (_, msg) => _capturedLogs.Add(msg);
        }

        [TearDown]
        public void TearDown()
        {
            ESSNotificationLogger.CustomLogSink = null;
            ESSNotificationLogger.DebugLoggingEnabled = false;
        }

        [Test]
        public void NativeBridgeProvider_DistinguishesFidFromFcmToken_NeverMislabels()
        {
            var provider = new AndroidNativeFidPushProvider();
            var received = new List<ESSProviderRegistration>();
            provider.RegistrationUpdated += r => received.Add(r);

            provider.HandleNativeRegistrationCallback("{\"identifier\":\"fid_real_1234567890abcdef\",\"registrationType\":\"FID\"}");
            provider.HandleNativeRegistrationCallback("{\"identifier\":\"fcm_tok_9876543210zyxwvu\",\"registrationType\":\"FCM_TOKEN\"}");
            provider.HandleNativeRegistrationCallback("{\"identifier\":\"unknown_id_000000000000\",\"registrationType\":\"INVALID_TYPE\"}");

            Assert.AreEqual(2, received.Count);
            Assert.AreEqual(ESSRegistrationType.Fid, received[0].RegistrationType);
            Assert.AreEqual("fid_real_1234567890abcdef", received[0].Identifier);
            Assert.AreEqual(ESSRegistrationType.FcmToken, received[1].RegistrationType);
            Assert.AreEqual("fcm_tok_9876543210zyxwvu", received[1].Identifier);
        }

        [Test]
        public void Registrar_RegistersFid_DeduplicatesIdenticalSync_AndNeverLogsRawFid()
        {
            ESSNotificationSettings settings = CreateSettings("https://push.emperorsmartsolutions.com");
            var store = new InMemoryKeyValueStore();
            var transport = new FakeHttpTransport(ESSNotificationResult.Ok("OK", "Created", 200));
            var client = CreateClient(settings, transport, isDev: false);
            var registrar = new ESSInstallationRegistrar(settings, client, store, (_, __) => Task.CompletedTask);

            const string sampleFid = "fId_SecretValue_9876543210ABCD";
            var reg = new ESSProviderRegistration
            {
                Identifier = sampleFid,
                RegistrationType = ESSRegistrationType.Fid,
                ProviderName = "AndroidNativeFidBridge",
                ReceivedAtUtc = DateTime.UtcNow.ToString("O")
            };

            ESSNotificationResult first = registrar.SyncRegistrationAsync(
                reg, settings.ExpectedPackageName, "1.0.0", "Android 15", "Pixel 9", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.Granted, CancellationToken.None).GetAwaiter().GetResult();

            ESSNotificationResult second = registrar.SyncRegistrationAsync(
                reg, settings.ExpectedPackageName, "1.0.0", "Android 15", "Pixel 9", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.Granted, CancellationToken.None).GetAwaiter().GetResult();

            Assert.IsTrue(first.Success);
            Assert.IsTrue(second.Success);
            Assert.AreEqual("DEDUPLICATED", second.Code);
            Assert.AreEqual(1, transport.Requests.Count, "Duplicate identical registration must not trigger a second POST.");
            Assert.IsTrue(transport.Requests[0].Body.Contains("\"registrationType\":\"FID\""));
            Assert.IsTrue(transport.Requests[0].Body.Contains($"\"installationId\":\"{sampleFid}\""));

            foreach (string logLine in _capturedLogs)
            {
                Assert.IsFalse(logLine.Contains(sampleFid), $"Raw FID leaked into logs: {logLine}");
            }
        }

        [Test]
        public void Registrar_ReSyncsWhenFidRotatesOrPermissionChanges()
        {
            ESSNotificationSettings settings = CreateSettings("https://push.emperorsmartsolutions.com");
            var store = new InMemoryKeyValueStore();
            var transport = new FakeHttpTransport(ESSNotificationResult.Ok("OK", "Synced", 200));
            var client = CreateClient(settings, transport, isDev: false);
            var registrar = new ESSInstallationRegistrar(settings, client, store, (_, __) => Task.CompletedTask);

            var reg1 = new ESSProviderRegistration { Identifier = "fid_version_one_123456", RegistrationType = ESSRegistrationType.Fid };
            var reg2 = new ESSProviderRegistration { Identifier = "fid_version_two_654321", RegistrationType = ESSRegistrationType.Fid };

            registrar.SyncRegistrationAsync(reg1, settings.ExpectedPackageName, "1.0.0", "Android 15", "Pixel", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.NotDetermined, CancellationToken.None).GetAwaiter().GetResult();

            // Same FID, permission transitions to GRANTED -> must re-sync
            registrar.SyncRegistrationAsync(reg1, settings.ExpectedPackageName, "1.0.0", "Android 15", "Pixel", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.Granted, CancellationToken.None).GetAwaiter().GetResult();

            // FID rotates -> must re-sync
            registrar.SyncRegistrationAsync(reg2, settings.ExpectedPackageName, "1.0.0", "Android 15", "Pixel", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.Granted, CancellationToken.None).GetAwaiter().GetResult();

            Assert.AreEqual(3, transport.Requests.Count);
            Assert.IsTrue(transport.Requests[1].Body.Contains("\"notificationPermission\":\"GRANTED\""));
            Assert.IsTrue(transport.Requests[2].Body.Contains("\"installationId\":\"fid_version_two_654321\""));
        }

        [Test]
        public void Registrar_BlocksCrossGamePackageMismatch()
        {
            ESSNotificationSettings settings = CreateSettings("https://push.emperorsmartsolutions.com");
            var store = new InMemoryKeyValueStore();
            var transport = new FakeHttpTransport(ESSNotificationResult.Ok("OK", "Synced", 200));
            var client = CreateClient(settings, transport, isDev: false);
            var registrar = new ESSInstallationRegistrar(settings, client, store, (_, __) => Task.CompletedTask);

            var reg = new ESSProviderRegistration { Identifier = "fid_mismatch_test_12345", RegistrationType = ESSRegistrationType.Fid };
            ESSNotificationResult res = registrar.SyncRegistrationAsync(
                reg, "com.emperorsmartsolutions.carromclash", "1.0.0", "Android 15", "Pixel", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.Granted, CancellationToken.None).GetAwaiter().GetResult();

            Assert.IsFalse(res.Success);
            Assert.AreEqual("PACKAGE_MISMATCH", res.Code);
            Assert.AreEqual(0, transport.Requests.Count);
        }

        [Test]
        public void Registrar_RetriesTransientFailures_AndRecoversOfflinePendingOnRestart()
        {
            ESSNotificationSettings settings = CreateSettings("https://push.emperorsmartsolutions.com");
            settings.MaxRetryAttempts = 3;
            var store = new InMemoryKeyValueStore();
            var transport = new FakeHttpTransport(
                ESSNotificationResult.Fail("NET_503", "Unavailable", 503, true),
                ESSNotificationResult.Fail("NET_503", "Unavailable", 503, true),
                ESSNotificationResult.Fail("NET_503", "Unavailable", 503, true),
                ESSNotificationResult.Ok("OK", "Recovered", 200));

            int delayCalls = 0;
            var client = CreateClient(settings, transport, isDev: false);
            var registrar = new ESSInstallationRegistrar(settings, client, store, (_, __) => { delayCalls++; return Task.CompletedTask; });

            var reg = new ESSProviderRegistration { Identifier = "fid_offline_recover_9999", RegistrationType = ESSRegistrationType.Fid };
            ESSNotificationResult failed = registrar.SyncRegistrationAsync(
                reg, settings.ExpectedPackageName, "1.0.0", "Android 15", "Pixel", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.Granted, CancellationToken.None).GetAwaiter().GetResult();

            Assert.IsFalse(failed.Success);
            Assert.AreEqual(3, transport.Requests.Count);
            Assert.AreEqual(2, delayCalls);
            Assert.IsFalse(registrar.IsRegisteredWithBackend);

            // Simulate app restart with same persistent store once network returns
            var restartedRegistrar = new ESSInstallationRegistrar(settings, client, store, (_, __) => Task.CompletedTask);
            ESSNotificationResult recovered = restartedRegistrar.FlushPendingRegistrationAsync(CancellationToken.None).GetAwaiter().GetResult();

            Assert.IsTrue(recovered.Success);
            Assert.IsTrue(restartedRegistrar.IsRegisteredWithBackend);
            Assert.AreEqual(4, transport.Requests.Count);
            Assert.AreEqual(registrar.InstallationUuid, restartedRegistrar.InstallationUuid);
        }

        [Test]
        public void Registrar_DoesNotRetryPermanent400Failure()
        {
            ESSNotificationSettings settings = CreateSettings("https://push.emperorsmartsolutions.com");
            settings.MaxRetryAttempts = 4;
            var transport = new FakeHttpTransport(ESSNotificationResult.Fail("BAD_REQUEST", "Invalid App ID", 400, false));
            var client = CreateClient(settings, transport, isDev: false);
            var registrar = new ESSInstallationRegistrar(settings, client, new InMemoryKeyValueStore(), (_, __) => Task.CompletedTask);

            var reg = new ESSProviderRegistration { Identifier = "fid_perm_fail_123456", RegistrationType = ESSRegistrationType.Fid };
            ESSNotificationResult res = registrar.SyncRegistrationAsync(
                reg, settings.ExpectedPackageName, "1.0.0", "Android 15", "Pixel", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.Granted, CancellationToken.None).GetAwaiter().GetResult();

            Assert.IsFalse(res.Success);
            Assert.AreEqual(1, transport.Requests.Count, "Permanent 400 errors must not be retried.");
        }

        [Test]
        public void Registrar_UnregisterRevokesBackendAndClearsLocalState()
        {
            ESSNotificationSettings settings = CreateSettings("https://push.emperorsmartsolutions.com");
            var store = new InMemoryKeyValueStore();
            var transport = new FakeHttpTransport(
                ESSNotificationResult.Ok("OK", "Registered", 200),
                ESSNotificationResult.Ok("OK", "Revoked", 200));
            var client = CreateClient(settings, transport, isDev: false);
            var registrar = new ESSInstallationRegistrar(settings, client, store, (_, __) => Task.CompletedTask);

            var reg = new ESSProviderRegistration { Identifier = "fid_to_revoke_123456", RegistrationType = ESSRegistrationType.Fid };
            registrar.SyncRegistrationAsync(reg, settings.ExpectedPackageName, "1.0.0", "Android 15", "Pixel", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.Granted, CancellationToken.None).GetAwaiter().GetResult();
            Assert.IsTrue(registrar.IsRegisteredWithBackend);

            ESSNotificationResult revoke = registrar.HandleUnregisteredAsync(settings.ExpectedPackageName, CancellationToken.None).GetAwaiter().GetResult();
            Assert.IsTrue(revoke.Success);
            Assert.IsFalse(registrar.IsRegisteredWithBackend);
            Assert.AreEqual(2, transport.Requests.Count);
            Assert.IsTrue(transport.Requests[1].Url.EndsWith("/api/v1/installations/revoke"));
        }

        [Test]
        public void ApiClient_EnforcesHttpsInRelease_AndAttachesPluggableAttestationHeader()
        {
            var transport = new FakeHttpTransport(ESSNotificationResult.Ok("OK", "Synced", 200));
            var attestation = new FakeAttestationProvider("X-Firebase-AppCheck", "ephemeral-play-integrity-proof");

            var insecureReleaseClient = new ESSNotificationApiClient(
                "http://push.emperorsmartsolutions.com",
                "/api/v1/installations/register",
                "/api/v1/installations/revoke",
                "/api/v1/events/ingest",
                allowInsecureHttpInDev: true,
                timeoutSeconds: 15,
                transport: transport,
                attestationProvider: attestation,
                isDevelopmentEnvironment: () => false);

            ESSNotificationResult blocked = insecureReleaseClient.RegisterInstallationAsync(
                new ESSInstallationRegistration { packageName = "com.emperorsmartsolutions.block_grid_zen_offline", installationId = "fid_1" },
                CancellationToken.None).GetAwaiter().GetResult();

            Assert.IsFalse(blocked.Success);
            Assert.AreEqual("INSECURE_ENDPOINT", blocked.Code);

            var httpsClient = new ESSNotificationApiClient(
                "https://push.emperorsmartsolutions.com",
                "/api/v1/installations/register",
                "/api/v1/installations/revoke",
                "/api/v1/events/ingest",
                allowInsecureHttpInDev: false,
                timeoutSeconds: 15,
                transport: transport,
                attestationProvider: attestation,
                isDevelopmentEnvironment: () => false);

            ESSNotificationResult allowed = httpsClient.RegisterInstallationAsync(
                new ESSInstallationRegistration { packageName = "com.emperorsmartsolutions.block_grid_zen_offline", installationId = "fid_1" },
                CancellationToken.None).GetAwaiter().GetResult();

            Assert.IsTrue(allowed.Success);
            Assert.AreEqual(1, transport.Requests.Count);
            Assert.AreEqual("X-Firebase-AppCheck", transport.Requests[0].Attestation.HeaderName);
            Assert.AreEqual("ephemeral-play-integrity-proof", transport.Requests[0].Attestation.TokenValue);
        }

        [Test]
        public void Settings_DefaultsToPromptOnceOnFirstInit_AndPromptsAutomaticallyWithoutLogin()
        {
            ESSNotificationSettings settings = CreateSettings("https://push-api.emperorsmartsolutions.com");
            // Verify real Unity ScriptableObject field initializer default when running in Unity
            try
            {
                ESSNotificationSettings raw = ScriptableObject.CreateInstance<ESSNotificationSettings>();
                Assert.AreEqual(ESSPermissionPromptMode.PromptOnceOnFirstInit, raw.PermissionPromptMode);
            }
            catch
            {
                Assert.AreEqual(ESSPermissionPromptMode.PromptOnceOnFirstInit, settings.PermissionPromptMode);
            }

            var store = new InMemoryKeyValueStore();
            var transport = new FakeHttpTransport(ESSNotificationResult.Ok("OK", "OK", 200));
            var registrar = new ESSInstallationRegistrar(settings, CreateClient(settings, transport, false), store, (_, __) => Task.CompletedTask);
            var fakeProvider = new FakePushProvider { PermissionState = ESSNotificationPermissionState.NotDetermined };

            var init = new ESSNotificationInitializer(settings, fakeProvider, registrar, store, isEditorRuntime: () => false);
            ESSNotificationResult res = init.InitializeAsync("ESSNotificationManager", settings.ExpectedPackageName, CancellationToken.None).GetAwaiter().GetResult();

            Assert.IsTrue(res.Success);
            Assert.AreEqual(1, fakeProvider.PermissionRequestCount);
        }

        [Test]
        public void Initializer_BlocksRuntimePackageMismatch_AndPromptsPermissionOnlyOnce()
        {
            ESSNotificationSettings settings = CreateSettings("https://push.emperorsmartsolutions.com");
            settings.PermissionPromptMode = ESSPermissionPromptMode.PromptOnceOnFirstInit;
            var store = new InMemoryKeyValueStore();
            var transport = new FakeHttpTransport(ESSNotificationResult.Ok("OK", "OK", 200));
            var registrar = new ESSInstallationRegistrar(settings, CreateClient(settings, transport, false), store, (_, __) => Task.CompletedTask);
            var fakeProvider = new FakePushProvider { PermissionState = ESSNotificationPermissionState.NotDetermined };

            // Mismatch on Android device (non-editor) must halt cleanly
            var badInit = new ESSNotificationInitializer(settings, fakeProvider, registrar, store, isEditorRuntime: () => false);
            ESSNotificationResult mismatch = badInit.InitializeAsync("ESSNotificationManager", "com.wrong.game", CancellationToken.None).GetAwaiter().GetResult();
            Assert.IsFalse(mismatch.Success);
            Assert.AreEqual("PACKAGE_MISMATCH", mismatch.Code);
            Assert.IsFalse(badInit.IsInitialized);

            // Matching package initializes and prompts permission strictly ONCE
            var goodInit = new ESSNotificationInitializer(settings, fakeProvider, registrar, store, isEditorRuntime: () => false);
            ESSNotificationResult ok = goodInit.InitializeAsync("ESSNotificationManager", settings.ExpectedPackageName, CancellationToken.None).GetAwaiter().GetResult();
            Assert.IsTrue(ok.Success);
            Assert.IsTrue(goodInit.IsInitialized);
            Assert.AreEqual(1, fakeProvider.PermissionRequestCount);

            // Calling TryPromptPermissionOnce again must NOT nag the player!
            goodInit.TryPromptPermissionOnce();
            Assert.AreEqual(1, fakeProvider.PermissionRequestCount);
        }

        [Test]
        public void Payload_ValidatesSchemaVersion_AndRejectsUnsafeDeepLinks()
        {
            var validData = new Dictionary<string, string>
            {
                ["schemaVersion"] = "1",
                ["campaignId"] = "camp-101",
                ["gameId"] = "block-grid-zen",
                ["deepLink"] = "essgame://rewards",
                ["deduplicationId"] = "msg-101"
            };

            Assert.IsTrue(ESSNotificationPayload.TryParse(validData, "Daily Gift", "Claim 100 coins", true, false, out ESSNotificationPayload ok, out _));
            Assert.AreEqual("camp-101", ok.CampaignId);
            Assert.AreEqual("essgame://rewards", ok.DeepLink);

            // Unsupported schema version
            var badSchema = new Dictionary<string, string> { ["schemaVersion"] = "99" };
            Assert.IsFalse(ESSNotificationPayload.TryParse(badSchema, "Hi", "Body", true, false, out _, out _));

            // Unsafe URI schemes & SSRF private-IP HTTPS
            Assert.IsFalse(ESSNotificationPayload.IsSafeDeepLinkSyntax("javascript:alert(1)"));
            Assert.IsFalse(ESSNotificationPayload.IsSafeDeepLinkSyntax("intent://scan/#Intent;end"));
            Assert.IsFalse(ESSNotificationPayload.IsSafeDeepLinkSyntax("file:///data/data/secret"));
            Assert.IsFalse(ESSNotificationPayload.IsSafeDeepLinkSyntax("https://127.0.0.1/admin"));
            Assert.IsFalse(ESSNotificationPayload.IsSafeDeepLinkSyntax("https://192.168.1.5/internal"));
            Assert.IsTrue(ESSNotificationPayload.IsSafeDeepLinkSyntax("https://emperorsmartsolutions.com/events"));
        }

        [Test]
        public void ForegroundHandler_DeduplicatesRepeatedMessages()
        {
            var handler = new ESSForegroundNotificationHandler();
            int count = 0;
            handler.NotificationReceivedInForeground += _ => count++;

            var payload = new ESSNotificationPayload { CampaignId = "c1", DeduplicationId = "dup-key-1", Title = "Hi" };
            Assert.IsTrue(handler.HandleForegroundMessage(payload));
            Assert.IsFalse(handler.HandleForegroundMessage(payload));
            Assert.AreEqual(1, count);
        }

        [Test]
        public void OpenHandler_EnforcesSchemeAllowlist_AndPreservesCarromOAuthPrefix()
        {
            ESSNotificationSettings settings = CreateSettings("https://push.emperorsmartsolutions.com");
            settings.AllowedDeepLinkSchemes = new[] { "essgame", "carromclash", "https" };
            settings.ReservedNonPushDeepLinkPrefixes = new[] { "carromclash://oauth" };

            var handler = new ESSNotificationOpenHandler(settings);
            var routedLinks = new List<string>();
            handler.DeepLinkValidated += (link, _) => routedLinks.Add(link);

            // Allowed deep link -> routed
            handler.HandleNotificationOpen(new ESSNotificationPayload { DeduplicationId = "1", DeepLink = "essgame://rewards", OpenedFromTap = true });
            // Reserved Carrom Clash OAuth route -> NEVER hijacked by push deep-link handler!
            handler.HandleNotificationOpen(new ESSNotificationPayload { DeduplicationId = "2", DeepLink = "carromclash://oauth?code=abc", OpenedFromTap = true });
            // Unallowlisted scheme -> blocked
            handler.HandleNotificationOpen(new ESSNotificationPayload { DeduplicationId = "3", DeepLink = "evilscheme://takeover", OpenedFromTap = true });

            Assert.AreEqual(1, routedLinks.Count);
            Assert.AreEqual("essgame://rewards", routedLinks[0]);
        }

        [Test]
        public void AppCheckProvider_AcquiresCachesAndRefreshesExpiredToken_WithoutLeakingRawJwt()
        {
            long fakeNow = 1_700_000_000_000L;
            int nativeCalls = 0;
            const string jwt1 = "eyJhbGciOiJSUzI1NiJ9.PlayIntegrityTokenOne_SecretValue.sig1";
            const string jwt2 = "eyJhbGciOiJSUzI1NiJ9.PlayIntegrityTokenTwo_SecretValue.sig2";

            ESSAndroidAppCheckAttestationProvider provider = null;
            provider = new ESSAndroidAppCheckAttestationProvider(
                allowDebugInDebuggableBuild: false,
                timeoutMs: 5_000,
                nativeInitializerOverride: _ => true,
                nativeTokenRequesterOverride: (reqId, _) =>
                {
                    nativeCalls++;
                    string tok = nativeCalls == 1 ? jwt1 : jwt2;
                    long exp = fakeNow + 300_000L;
                    provider.HandleNativeAppCheckResult(
                        $"{{\"requestId\":\"{reqId}\",\"ok\":true,\"token\":\"{tok}\",\"expireTimeMs\":{exp},\"provider\":\"PlayIntegrity\",\"error\":\"\"}}");
                },
                utcNowMsOverride: () => fakeNow);

            ESSAttestationProof proof1 = provider.GetAttestationProofAsync("com.emperorsmartsolutions.block_grid_zen_offline", CancellationToken.None).GetAwaiter().GetResult();
            Assert.IsNotNull(proof1);
            Assert.AreEqual("X-Firebase-AppCheck", proof1.HeaderName);
            Assert.AreEqual(jwt1, proof1.TokenValue);
            Assert.AreEqual("FIREBASE_APP_CHECK_PLAYINTEGRITY", proof1.ProviderType);
            Assert.AreEqual(1, nativeCalls);

            // Second call within valid TTL must reuse cache without extra Play Integrity call
            fakeNow += 60_000L;
            ESSAttestationProof proofCached = provider.GetAttestationProofAsync("com.emperorsmartsolutions.block_grid_zen_offline", CancellationToken.None).GetAwaiter().GetResult();
            Assert.AreEqual(jwt1, proofCached.TokenValue);
            Assert.AreEqual(1, nativeCalls);

            // Advance past expiry buffer -> must fetch fresh token
            fakeNow += 250_000L;
            ESSAttestationProof proof2 = provider.GetAttestationProofAsync("com.emperorsmartsolutions.block_grid_zen_offline", CancellationToken.None).GetAwaiter().GetResult();
            Assert.AreEqual(jwt2, proof2.TokenValue);
            Assert.AreEqual(2, nativeCalls);

            foreach (string logLine in _capturedLogs)
            {
                Assert.IsFalse(logLine.Contains(jwt1), $"Raw App Check JWT leaked in logs: {logLine}");
                Assert.IsFalse(logLine.Contains(jwt2), $"Raw App Check JWT leaked in logs: {logLine}");
            }
        }

        [Test]
        public void AppCheckProvider_HandlesNativeFailureAndUnavailableGracefully()
        {
            ESSAndroidAppCheckAttestationProvider failing = null;
            failing = new ESSAndroidAppCheckAttestationProvider(
                allowDebugInDebuggableBuild: false,
                timeoutMs: 2_000,
                nativeInitializerOverride: _ => true,
                nativeTokenRequesterOverride: (reqId, _) =>
                {
                    failing.HandleNativeAppCheckResult(
                        $"{{\"requestId\":\"{reqId}\",\"ok\":false,\"token\":\"\",\"expireTimeMs\":0,\"provider\":\"PlayIntegrity\",\"error\":\"PLAY_INTEGRITY_UNVERIFIED_DEV_APK\"}}");
                });

            ESSAttestationProof failedProof = failing.GetAttestationProofAsync("com.emperorsmartsolutions.block_grid_zen_offline", CancellationToken.None).GetAwaiter().GetResult();
            Assert.IsNull(failedProof);

            var unavailable = new ESSAndroidAppCheckAttestationProvider(
                nativeInitializerOverride: _ => false,
                nativeTokenRequesterOverride: (_, __) => { });
            Assert.IsNull(unavailable.GetAttestationProofAsync("com.emperorsmartsolutions.block_grid_zen_offline", CancellationToken.None).GetAwaiter().GetResult());
        }

        [Test]
        public void PayloadAndOpenHandler_HandleTextImageAndImageUrlTypesSafely()
        {
            ESSNotificationSettings settings = CreateSettings("https://push-api.emperorsmartsolutions.com");
            settings.AutoOpenHttpsClickUrls = true;
            var openedWebUrls = new List<string>();
            var validatedLinks = new List<string>();
            var openedPayloads = new List<ESSNotificationPayload>();

            var openHandler = new ESSNotificationOpenHandler(settings, url => openedWebUrls.Add(url));
            openHandler.NotificationOpened += p => openedPayloads.Add(p);
            openHandler.DeepLinkValidated += (link, _) => validatedLinks.Add(link);

            // 1. Normal Text notification -> opens app cleanly, no image or external URL
            Assert.IsTrue(ESSNotificationPayload.TryParse(
                new Dictionary<string, string>
                {
                    ["schemaVersion"] = "1",
                    ["campaignId"] = "camp-text-1",
                    ["notificationType"] = "TEXT",
                },
                "Daily Reward",
                "Collect your coins now!",
                receivedInForeground: false,
                openedFromTap: true,
                out ESSNotificationPayload textPayload,
                out string textErr));
            Assert.IsNull(textErr);
            Assert.AreEqual("TEXT", textPayload.NotificationType);
            Assert.IsFalse(textPayload.HasImage);
            Assert.IsFalse(textPayload.HasClickUrl);
            Assert.IsTrue(openHandler.HandleNotificationOpen(textPayload));
            Assert.AreEqual(1, openedPayloads.Count);
            Assert.AreEqual(0, openedWebUrls.Count);
            Assert.AreEqual(0, validatedLinks.Count);

            // 2. Image-Based notification -> preserves safe HTTPS imageUrl, opens app cleanly
            Assert.IsTrue(ESSNotificationPayload.TryParse(
                new Dictionary<string, string>
                {
                    ["schemaVersion"] = "1",
                    ["campaignId"] = "camp-img-1",
                    ["notificationType"] = "IMAGE",
                    ["imageUrl"] = "https://cdn.emperorsmartsolutions.com/promos/banner.jpg",
                },
                "New Theme",
                "Check out our festival board!",
                receivedInForeground: false,
                openedFromTap: true,
                out ESSNotificationPayload imagePayload,
                out string imgErr));
            Assert.IsNull(imgErr);
            Assert.AreEqual("IMAGE", imagePayload.NotificationType);
            Assert.IsTrue(imagePayload.HasImage);
            Assert.IsFalse(imagePayload.HasClickUrl);
            Assert.IsTrue(openHandler.HandleNotificationOpen(imagePayload));
            Assert.AreEqual(2, openedPayloads.Count);
            Assert.AreEqual(0, openedWebUrls.Count);

            // 3. Image + Clickable Webpage URL -> fires DeepLinkValidated AND opens webpage automatically
            Assert.IsTrue(ESSNotificationPayload.TryParse(
                new Dictionary<string, string>
                {
                    ["schemaVersion"] = "1",
                    ["campaignId"] = "camp-img-url-1",
                    ["notificationType"] = "IMAGE_URL",
                    ["image_url"] = "https://cdn.emperorsmartsolutions.com/promos/cup.png",
                    ["click_url"] = "https://emperorsmartsolutions.com/tournaments/live",
                },
                "Championship Live",
                "Tap to view event rules and rewards.",
                receivedInForeground: false,
                openedFromTap: true,
                out ESSNotificationPayload webUrlPayload,
                out string webErr));
            Assert.IsNull(webErr);
            Assert.AreEqual("IMAGE_URL", webUrlPayload.NotificationType);
            Assert.IsTrue(webUrlPayload.HasImage);
            Assert.IsTrue(webUrlPayload.HasClickUrl);
            Assert.IsTrue(webUrlPayload.IsWebClickUrl);
            Assert.IsTrue(openHandler.HandleNotificationOpen(webUrlPayload));
            Assert.AreEqual(1, openedWebUrls.Count);
            Assert.AreEqual("https://emperorsmartsolutions.com/tournaments/live", openedWebUrls[0]);
            Assert.AreEqual(1, validatedLinks.Count);

            // 4. Image + In-Game Deep Link -> fires DeepLinkValidated, does NOT call external browser opener
            Assert.IsTrue(ESSNotificationPayload.TryParse(
                new Dictionary<string, string>
                {
                    ["schemaVersion"] = "1",
                    ["campaignId"] = "camp-img-deeplink-1",
                    ["notificationType"] = "IMAGE_URL",
                    ["imageUrl"] = "https://cdn.emperorsmartsolutions.com/promos/shop.png",
                    ["clickUrl"] = "essgame://rewards",
                },
                "Bonus Shop",
                "Claim your bonus chest!",
                receivedInForeground: false,
                openedFromTap: true,
                out ESSNotificationPayload deepLinkPayload,
                out string dlErr));
            Assert.IsNull(dlErr);
            Assert.IsFalse(deepLinkPayload.IsWebClickUrl);
            Assert.IsTrue(openHandler.HandleNotificationOpen(deepLinkPayload));
            Assert.AreEqual(1, openedWebUrls.Count, "Custom in-game schemes must route in-game, not open external browser.");
            Assert.AreEqual(2, validatedLinks.Count);
            Assert.AreEqual("essgame://rewards", validatedLinks[1]);

            // 5. Unsafe click URL rejected cleanly during parse
            Assert.IsFalse(ESSNotificationPayload.TryParse(
                new Dictionary<string, string>
                {
                    ["schemaVersion"] = "1",
                    ["campaignId"] = "camp-bad-1",
                    ["notificationType"] = "IMAGE_URL",
                    ["imageUrl"] = "https://cdn.emperorsmartsolutions.com/promos/shop.png",
                    ["clickUrl"] = "javascript:alert(1)",
                },
                "Bad",
                "Bad",
                receivedInForeground: false,
                openedFromTap: true,
                out _,
                out string badErr));
            Assert.IsNotNull(badErr);
        }

        [Test]
        public void IosNativeProvider_AcceptsOnlyFcmToken_AndParsesRichTapPayloads()
        {
            var iosProvider = new ESSiOSPushProvider();
            var regs = new List<ESSProviderRegistration>();
            var messages = new List<ESSNotificationPayload>();
            iosProvider.RegistrationUpdated += r => regs.Add(r);
            iosProvider.MessageReceived += m => messages.Add(m);

            iosProvider.HandleNativeRegistrationCallback("{\"identifier\":\"ios_fcm_tok_9876543210abcdef\",\"registrationType\":\"FCM_TOKEN\"}");
            // Must reject mislabeled FID on iOS
            iosProvider.HandleNativeRegistrationCallback("{\"identifier\":\"bad_fid_on_ios\",\"registrationType\":\"FID\"}");

            Assert.AreEqual(1, regs.Count);
            Assert.AreEqual(ESSRegistrationType.FcmToken, regs[0].RegistrationType);
            Assert.AreEqual("ios_fcm_tok_9876543210abcdef", regs[0].Identifier);

            iosProvider.HandleNativeMessageCallback(
                "{\"title\":\"iOS Promo\",\"body\":\"Tap now\",\"foreground\":false,\"openedFromTap\":true," +
                "\"keys\":[\"schemaVersion\",\"campaignId\",\"notificationType\",\"imageUrl\",\"clickUrl\"]," +
                "\"values\":[\"1\",\"camp-ios-1\",\"IMAGE_URL\",\"https://push-api.emperorsmartsolutions.com/api/v1/media/notification-images/a.jpg\",\"https://emperorsmartsolutions.com/events\"]}");

            Assert.AreEqual(1, messages.Count);
            Assert.AreEqual("IMAGE_URL", messages[0].NotificationType);
            Assert.IsTrue(messages[0].OpenedFromTap);
            Assert.IsTrue(messages[0].HasImage);
            Assert.IsTrue(messages[0].IsWebClickUrl);
        }

        [Test]
        public void IosRegistrarAndAppCheck_SendIosPlatformAndNeverLeakRawJwt()
        {
            ESSNotificationSettings settings = CreateSettings("https://push-api.emperorsmartsolutions.com");
            // Leave ExpectedIosBundleId empty -> must fall back cleanly to ExpectedPackageName!
            settings.ExpectedIosBundleId = string.Empty;
            settings.ExpectedIosFirebaseAppId = "1:403886749307:ios:aabbccddeeff0011223344";

            long fakeNow = 1_750_000_000_000L;
            const string appleJwt = "eyJhbGciOiJSUzI1NiJ9.AppleAppAttestToken_Secret.sig";
            ESSiOSAppCheckAttestationProvider iosAppCheck = null;
            iosAppCheck = new ESSiOSAppCheckAttestationProvider(
                allowDebugInDebugBuild: false,
                timeoutMs: 5_000,
                nativeInitializerOverride: _ => true,
                nativeTokenRequesterOverride: (reqId, _) =>
                {
                    iosAppCheck.HandleNativeAppCheckResult(
                        $"{{\"requestId\":\"{reqId}\",\"ok\":true,\"token\":\"{appleJwt}\",\"expireTimeMs\":{fakeNow + 600_000L},\"provider\":\"AppAttest\",\"error\":\"\"}}");
                },
                utcNowMsOverride: () => fakeNow);

            var transport = new FakeHttpTransport(ESSNotificationResult.Ok("OK", "Registered", 200));
            var client = new ESSNotificationApiClient(
                settings.BackendBaseUrl,
                settings.RegistrationEndpointPath,
                settings.RevocationEndpointPath,
                settings.TelemetryEndpointPath,
                false,
                15,
                transport,
                iosAppCheck,
                () => false);

            var registrar = new ESSInstallationRegistrar(settings, client, new InMemoryKeyValueStore(), (_, __) => Task.CompletedTask);
            var reg = new ESSProviderRegistration
            {
                Identifier = "ios_fcm_token_live_test_1234567890",
                RegistrationType = ESSRegistrationType.FcmToken,
                ProviderName = "iOSNativeFcmBridge"
            };

            ESSNotificationResult res = registrar.SyncRegistrationAsync(
                reg,
                settings.ExpectedPackageName,
                "1.3.0",
                "iOS 18.2",
                "iPhone 16 Pro",
                "en",
                "Asia/Kolkata",
                ESSNotificationPermissionState.Granted,
                CancellationToken.None,
                platformOverride: RuntimePlatform.IPhonePlayer).GetAwaiter().GetResult();

            Assert.IsTrue(res.Success);
            Assert.AreEqual(1, transport.Requests.Count);
            Assert.IsTrue(transport.Requests[0].Body.Contains("\"platform\":\"IOS\""));
            Assert.IsTrue(transport.Requests[0].Body.Contains("\"registrationType\":\"FCM_TOKEN\""));
            Assert.IsTrue(transport.Requests[0].Body.Contains("\"firebaseAppId\":\"1:403886749307:ios:aabbccddeeff0011223344\""));
            Assert.AreEqual("X-Firebase-AppCheck", transport.Requests[0].Attestation.HeaderName);
            Assert.AreEqual("FIREBASE_APP_CHECK_APPATTEST", transport.Requests[0].Attestation.ProviderType);

            foreach (string logLine in _capturedLogs)
            {
                Assert.IsFalse(logLine.Contains(appleJwt), $"Raw Apple App Check JWT leaked in logs: {logLine}");
            }
        }

        // === Test Doubles ===

        private static ESSNotificationApiClient CreateClient(ESSNotificationSettings s, IESSNotificationHttpTransport transport, bool isDev)
        {
            return new ESSNotificationApiClient(
                s.BackendBaseUrl,
                s.RegistrationEndpointPath,
                s.RevocationEndpointPath,
                s.TelemetryEndpointPath,
                s.AllowCleartextHttpInDevBuilds,
                s.RequestTimeoutSeconds,
                transport,
                null,
                () => isDev);
        }

        [Test]
        public void Registrar_SendsSessionHeartbeatEvenWhenPermissionDenied_AndThrottlesRepeatCalls()
        {
            ESSNotificationSettings settings = CreateSettings("https://push-api.emperorsmartsolutions.com");
            settings.SessionHeartbeatIntervalMinutes = 15;
            var store = new InMemoryKeyValueStore();
            var transport = new FakeHttpTransport(
                ESSNotificationResult.Ok("OK", "{\"installationCredential\":\"ess_inst_hb_test_token\"}", 200),
                ESSNotificationResult.Ok("OK", "{\"ok\":true}", 200));
            var client = CreateClient(settings, transport, isDev: false);
            var registrar = new ESSInstallationRegistrar(settings, client, store, (_, __) => Task.CompletedTask);

            var reg = new ESSProviderRegistration { Identifier = "fid_hb_test_1234567890", RegistrationType = ESSRegistrationType.Fid };
            registrar.SyncRegistrationAsync(
                reg, settings.ExpectedPackageName, "1.0.40", "Android 15", "Pixel", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.Denied, CancellationToken.None).GetAwaiter().GetResult();

            ESSNotificationResult hb1 = registrar.SendSessionHeartbeatAsync(
                settings.ExpectedPackageName, "1.0.40", ESSNotificationPermissionState.Denied,
                "Asia/Kolkata", CancellationToken.None, force: true).GetAwaiter().GetResult();
            ESSNotificationResult hb2 = registrar.SendSessionHeartbeatAsync(
                settings.ExpectedPackageName, "1.0.40", ESSNotificationPermissionState.Denied,
                "Asia/Kolkata", CancellationToken.None, force: false).GetAwaiter().GetResult();

            Assert.IsTrue(hb1.Success);
            Assert.IsTrue(hb2.Success);
            Assert.AreEqual("HEARTBEAT_THROTTLED", hb2.Code);
            Assert.AreEqual(2, transport.Requests.Count);
            Assert.IsTrue(transport.Requests[1].Url.EndsWith("/api/v1/installations/heartbeat"));
            Assert.IsTrue(transport.Requests[1].Body.Contains("\"permissionStatus\":\"DENIED\""));
            Assert.IsTrue(transport.Requests[1].Body.Contains("\"sdkVersion\":\"1.4.1\""));
        }

        [Test]
        public void Registrar_QueuesFailedTelemetryOffline_AndFlushesCleanlyOnResume()
        {
            ESSNotificationSettings settings = CreateSettings("https://push-api.emperorsmartsolutions.com");
            var store = new InMemoryKeyValueStore();
            var transport = new FakeHttpTransport(
                ESSNotificationResult.Fail("NET_503", "Offline", 503, true),
                ESSNotificationResult.Ok("OK", "{\"recorded\":true}", 200));
            var client = CreateClient(settings, transport, isDev: false);
            var registrar = new ESSInstallationRegistrar(settings, client, store, (_, __) => Task.CompletedTask);

            var evt = new ESSNotificationTelemetryEvent
            {
                campaignId = "11111111-2222-3333-4444-555555555555",
                installationUuid = registrar.InstallationUuid,
                packageName = settings.ExpectedPackageName,
                eventType = "notification_opened",
                notificationId = "fcm_msg_abc123",
                payloadVersion = "1",
                occurredAtUtc = DateTime.UtcNow.ToString("O")
            };

            ESSNotificationResult firstAttempt = registrar.SendOrQueueTelemetryAsync(evt, CancellationToken.None).GetAwaiter().GetResult();
            Assert.IsFalse(firstAttempt.Success);
            Assert.AreEqual(1, transport.Requests.Count);

            // Simulate app restart / reconnect and flush queued telemetry
            var restarted = new ESSInstallationRegistrar(settings, client, store, (_, __) => Task.CompletedTask);
            restarted.FlushPendingTelemetryAsync(CancellationToken.None).GetAwaiter().GetResult();

            Assert.AreEqual(2, transport.Requests.Count);
            Assert.IsTrue(transport.Requests[1].Url.EndsWith("/api/v1/events/ingest"));
            Assert.IsTrue(transport.Requests[1].Body.Contains("\"notificationId\":\"fcm_msg_abc123\""));
            Assert.IsTrue(transport.Requests[1].Body.Contains("\"eventType\":\"notification_opened\""));
        }

        [Test]
        public void Registrar_GuestDeviceWithoutLogin_UpdatesFromNotDeterminedToGrantedImmediately()
        {
            ESSNotificationSettings settings = CreateSettings("https://push-api.emperorsmartsolutions.com");
            var store = new InMemoryKeyValueStore();
            var transport = new FakeHttpTransport(
                ESSNotificationResult.Ok("OK", "{\"installationCredential\":\"ess_inst_guest_1\"}", 200),
                ESSNotificationResult.Ok("OK", "{\"installationCredential\":\"ess_inst_guest_2\"}", 200));
            var client = CreateClient(settings, transport, isDev: false);
            var registrar = new ESSInstallationRegistrar(settings, client, store, (_, __) => Task.CompletedTask);

            var reg = new ESSProviderRegistration { Identifier = "fid_guest_allow_12345678", RegistrationType = ESSRegistrationType.Fid };

            // First launch while Android 13+ dialog is still visible (no login required)
            ESSNotificationResult r1 = registrar.SyncRegistrationAsync(
                reg, settings.ExpectedPackageName, "1.0.41", "Android 15", "Pixel", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.NotDetermined, CancellationToken.None).GetAwaiter().GetResult();

            // Player taps Allow -> OnApplicationFocus(true) re-syncs GRANTED immediately
            ESSNotificationResult r2 = registrar.SyncRegistrationAsync(
                reg, settings.ExpectedPackageName, "1.0.41", "Android 15", "Pixel", "en", "Asia/Kolkata",
                ESSNotificationPermissionState.Granted, CancellationToken.None).GetAwaiter().GetResult();

            Assert.IsTrue(r1.Success);
            Assert.IsTrue(r2.Success);
            Assert.AreEqual(2, transport.Requests.Count);
            Assert.IsTrue(transport.Requests[0].Body.Contains("\"notificationPermission\":\"NOT_DETERMINED\""));
            Assert.IsTrue(transport.Requests[1].Body.Contains("\"notificationPermission\":\"GRANTED\""));
            Assert.IsTrue(transport.Requests[1].Body.Contains("\"sdkVersion\":\"1.4.1\""));
        }

        private static ESSNotificationSettings CreateSettings(string backendUrl)
        {
            ESSNotificationSettings s;
            bool usedUninitializedFallback = false;
            try
            {
                s = ScriptableObject.CreateInstance<ESSNotificationSettings>();
            }
            catch
            {
                s = (ESSNotificationSettings)FormatterServices.GetUninitializedObject(typeof(ESSNotificationSettings));
                usedUninitializedFallback = true;
            }

            if (usedUninitializedFallback)
            {
                s.PermissionPromptMode = ESSPermissionPromptMode.PromptOnceOnFirstInit;
            }

            s.GameDisplayName = "Block Grid Zen";
            s.ExpectedPackageName = "com.emperorsmartsolutions.block_grid_zen_offline";
            s.ExpectedFirebaseProjectId = "ess-multigame-notifications";
            s.ExpectedFirebaseAppId = "1:403886749307:android:84e86a26eebf5b0a96d4de";
            s.BackendBaseUrl = backendUrl;
            s.RegistrationEndpointPath = "/api/v1/installations/register";
            s.RevocationEndpointPath = "/api/v1/installations/revoke";
            s.TelemetryEndpointPath = "/api/v1/events/ingest";
            s.HeartbeatEndpointPath = "/api/v1/installations/heartbeat";
            s.SessionHeartbeatIntervalMinutes = 15;
            s.AllowCleartextHttpInDevBuilds = false;
            s.RequestTimeoutSeconds = 15;
            s.EnableNotifications = true;
            s.EnableBackendRegistration = true;
            s.EnableTelemetryReporting = true;
            s.EnableDebugLogging = true;
            s.DefaultChannelId = "ess_general_alerts";
            s.DefaultChannelName = "Game Alerts";
            s.DefaultChannelDescription = "Alerts";
            s.AllowedDeepLinkSchemes = new[] { "essgame", "https" };
            s.AutoOpenHttpsClickUrls = true;
            s.ReservedNonPushDeepLinkPrefixes = new[] { "carromclash://oauth" };
            s.MaxRetryAttempts = 3;
            s.InitialRetryDelaySeconds = 2f;
            s.MaxRetryDelaySeconds = 30f;
            return s;
        }

        private sealed class InMemoryKeyValueStore : IESSKeyValueStore
        {
            private readonly Dictionary<string, string> _data = new Dictionary<string, string>(StringComparer.Ordinal);
            public string GetString(string key, string defaultValue = "") => _data.TryGetValue(key, out string v) ? v : defaultValue;
            public void SetString(string key, string value) => _data[key] = value ?? string.Empty;
            public void DeleteKey(string key) => _data.Remove(key);
            public void Save() { }
        }

        private sealed class RecordedRequest
        {
            public string Method;
            public string Url;
            public string Body;
            public ESSAttestationProof Attestation;
        }

        private sealed class FakeHttpTransport : IESSNotificationHttpTransport
        {
            private readonly Queue<ESSNotificationResult> _responses;
            public List<RecordedRequest> Requests { get; } = new List<RecordedRequest>();

            public FakeHttpTransport(params ESSNotificationResult[] responses)
            {
                _responses = new Queue<ESSNotificationResult>(responses);
            }

            public Task<ESSNotificationResult> SendJsonAsync(
                string method,
                string absoluteUrl,
                string jsonBody,
                ESSAttestationProof attestation,
                int timeoutSeconds,
                CancellationToken cancellationToken)
            {
                Requests.Add(new RecordedRequest { Method = method, Url = absoluteUrl, Body = jsonBody, Attestation = attestation });
                ESSNotificationResult next = _responses.Count > 1 ? _responses.Dequeue() : _responses.Peek();
                return Task.FromResult(next);
            }
        }

        private sealed class FakeAttestationProvider : IESSAttestationProvider
        {
            private readonly string _header;
            private readonly string _token;
            public FakeAttestationProvider(string header, string token) { _header = header; _token = token; }

            public Task<ESSAttestationProof> GetAttestationProofAsync(string packageName, CancellationToken cancellationToken)
            {
                return Task.FromResult(new ESSAttestationProof { HeaderName = _header, TokenValue = _token, ProviderType = "TEST" });
            }
        }

        private sealed class FakePushProvider : IESSPushProvider
        {
            public string ProviderName => "FakePushProvider";
            public bool IsAvailable => true;
            public ESSNotificationPermissionState PermissionState = ESSNotificationPermissionState.NotDetermined;
            public int PermissionRequestCount;

            public event Action<ESSProviderRegistration> RegistrationUpdated { add { } remove { } }
            public event Action<string> RegistrationRevoked { add { } remove { } }
            public event Action<ESSNotificationPayload> MessageReceived { add { } remove { } }
            public event Action<ESSNotificationPermissionState> PermissionChanged { add { } remove { } }

            public Task<ESSNotificationResult> InitializeAsync(ESSNotificationSettings settings, string unityCallbackGameObjectName, CancellationToken ct)
                => Task.FromResult(ESSNotificationResult.Ok("OK", "Init"));

            public Task<ESSNotificationResult> RequestRegistrationAsync(CancellationToken ct)
                => Task.FromResult(ESSNotificationResult.Ok("OK", "Reg"));

            public ESSNotificationPermissionState GetPermissionState() => PermissionState;
            public void RequestNotificationPermission() => PermissionRequestCount++;
            public void PollPendingLaunchNotification() { }
            public void Dispose() { }
        }
    }
}
