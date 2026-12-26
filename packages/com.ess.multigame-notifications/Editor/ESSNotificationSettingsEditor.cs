using System.IO;
using ESS.MultiGameNotifications.Core;
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;

namespace ESS.MultiGameNotifications.Editor
{
    [CustomEditor(typeof(ESSNotificationSettings))]
    public sealed class ESSNotificationSettingsEditor : UnityEditor.Editor
    {
        private ESSValidationReport _lastReport;

        public override void OnInspectorGUI()
        {
            EditorGUILayout.HelpBox(
                "ESS Multi-Game Push Notification Settings\n" +
                "Store ONLY public game identity and HTTPS backend settings here.\n" +
                "NEVER place Firebase service-account JSON, private keys, or static HMAC secrets inside Unity.",
                MessageType.Info);

            EditorGUILayout.Space(4);
            DrawDefaultInspector();
            EditorGUILayout.Space(10);

            if (GUILayout.Button("Validate Android Setup & google-services.json", GUILayout.Height(28)))
            {
                var settings = (ESSNotificationSettings)target;
                string projectRoot = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
                string androidPkg = PlayerSettings.GetApplicationIdentifier(NamedBuildTarget.Android);
                _lastReport = ESSNotificationValidator.ValidateProjectSetup(
                    settings,
                    projectRoot,
                    androidPkg,
                    !EditorUserBuildSettings.development);
            }

            EditorGUILayout.Space(4);

            if (GUILayout.Button("Validate iOS Setup & GoogleService-Info.plist", GUILayout.Height(28)))
            {
                var settings = (ESSNotificationSettings)target;
                string projectRoot = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
                string iosBundle = PlayerSettings.GetApplicationIdentifier(NamedBuildTarget.iOS);
                _lastReport = ESSNotificationValidator.ValidateIosProjectSetup(
                    settings,
                    projectRoot,
                    iosBundle,
                    !EditorUserBuildSettings.development);
            }

            if (_lastReport != null)
            {
                EditorGUILayout.Space(6);
                if (_lastReport.IsValid && !_lastReport.HasWarnings)
                {
                    EditorGUILayout.HelpBox("All configuration and google-services.json checks passed.", MessageType.Info);
                }

                foreach (ESSValidationIssue issue in _lastReport.Issues)
                {
                    MessageType msgType = MessageType.Info;
                    if (issue.Severity == ESSValidationSeverity.Error)
                    {
                        msgType = MessageType.Error;
                    }
                    else if (issue.Severity == ESSValidationSeverity.Warning)
                    {
                        msgType = MessageType.Warning;
                    }

                    EditorGUILayout.HelpBox($"[{issue.Code}] {issue.Message}", msgType);
                }
            }
        }
    }
}
