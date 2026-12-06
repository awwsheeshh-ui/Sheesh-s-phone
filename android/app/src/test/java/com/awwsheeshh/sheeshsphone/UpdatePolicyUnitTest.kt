package com.awwsheeshh.sheeshsphone

import org.junit.Assert.*
import org.junit.Test

class UpdatePolicyUnitTest {
    private fun manifest(
        applicationId: String = UpdatePolicy.APP_ID,
        tag: String = "v1.2.3",
        versionCode: Long = 1004L,
        checksum: String = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        apk: String = "sheeshs-phone-release.apk"
    ) = """{"schemaVersion":1,"applicationId":"$applicationId","versionCode":$versionCode,"versionName":"1.2.3","releaseTag":"$tag","apkAsset":"$apk","apkUrl":"https://github.com/awwsheeshh-ui/Sheesh-s-phone/releases/download/$tag/sheeshs-phone-release.apk","apkSha256":"$checksum","changelog":"new things","publicationStatus":"ready","minimumSupportedVersionCode":null,"critical":false}"""

    @Test fun comparesVersionCodesAndBlocksDowngrades() {
        assertTrue(UpdatePolicy.isNewer(1005, 1004))
        assertFalse(UpdatePolicy.isNewer(1004, 1004))
        assertFalse(UpdatePolicy.isNewer(1003, 1004))
    }

    @Test fun parsesManifestOnlyForPublishedStableRelease() {
        val release = UpdatePolicy.parseManifest(manifest(), "v1.2.3", true, false, false)
        assertEquals(1004L, release.versionCode)
        assertEquals("1.2.3", release.versionName)
        assertEquals("new things", release.changelog)
        assertTrue(UpdatePolicy.isStable(true, false, false))
        assertFalse(UpdatePolicy.isStable(false, false, false))
        assertFalse(UpdatePolicy.isStable(true, true, false))
        assertFalse(UpdatePolicy.isStable(true, false, true))
        assertThrows(IllegalArgumentException::class.java) { UpdatePolicy.parseManifest(manifest(), "v1.2.3", true, false, true) }
    }

    @Test fun rejectsWrongApplicationAndReleaseTag() {
        assertThrows(IllegalArgumentException::class.java) { UpdatePolicy.parseManifest(manifest(applicationId = "com.other.app"), "v1.2.3", true, false, false) }
        assertThrows(IllegalArgumentException::class.java) { UpdatePolicy.parseManifest(manifest(), "v1.2.4", true, false, false) }
    }

    @Test fun rejectsMissingApkAndMalformedChecksum() {
        assertThrows(IllegalArgumentException::class.java) { UpdatePolicy.parseManifest(manifest(apk = "wrong.apk"), "v1.2.3", true, false, false) }
        assertThrows(IllegalArgumentException::class.java) { UpdatePolicy.parseManifest(manifest(checksum = "sha256-missing"), "v1.2.3", true, false, false) }
        assertFalse(UpdatePolicy.hasRequiredAssets(setOf("release-metadata.json", "sheeshs-phone-release.apk")))
        assertTrue(UpdatePolicy.hasRequiredAssets(setOf("sheeshs-phone-release.apk", "sheeshs-phone-release.apk.sha256")))
    }

    @Test fun detectsChecksumTamperingAndEnforcesPermanentCertificatePin() {
        val digest = "0123456789abcdef".repeat(4)
        assertTrue(UpdatePolicy.checksumMatches(digest, digest.uppercase()))
        assertFalse(UpdatePolicy.checksumMatches(digest, "f".repeat(64)))
        assertFalse(UpdatePolicy.checksumMatches("bad", digest))
        assertTrue(UpdatePolicy.certificateMatches(UpdatePolicy.EXPECTED_CERT_SHA256.lowercase()))
        assertFalse(UpdatePolicy.certificateMatches("00".repeat(32)))
    }

    @Test fun handlesGithubFailuresAndRateLimitsClearly() {
        assertTrue(UpdatePolicy.httpFailureMessage(403, "0").contains("limit"))
        assertTrue(UpdatePolicy.httpFailureMessage(429, null).contains("limit"))
        assertTrue(UpdatePolicy.httpFailureMessage(404, null).contains("No published"))
        assertTrue(UpdatePolicy.httpFailureMessage(502, null).contains("HTTP 502"))
    }

    @Test fun rejectsInterruptedDownloadsAndAllowsRetryAfterPartialFileIsDiscarded() {
        assertFalse(UpdatePolicy.isCompleteDownload(1024, 2048))
        assertFalse(UpdatePolicy.isCompleteDownload(0, 0))
        assertTrue(UpdatePolicy.isCompleteDownload(2048, 2048))
        assertTrue(UpdatePolicy.isCompleteDownload(2048, -1))
    }

    @Test fun notificationRulesRespectDuplicateQuietHoursRumiAndOverlayState() {
        assertTrue(UpdatePolicy.shouldNotify("v1.2.3", "", false, false))
        assertFalse(UpdatePolicy.shouldNotify("v1.2.3", "v1.2.3", false, false))
        assertFalse(UpdatePolicy.shouldNotify("v1.2.3", "", true, false))
        assertFalse(UpdatePolicy.shouldNotify("v1.2.3", "", false, true))
        assertTrue(UpdatePolicy.quietHoursContain(23, 22, 7, false))
        assertTrue(UpdatePolicy.quietHoursContain(6, 22, 7, false))
        assertFalse(UpdatePolicy.quietHoursContain(12, 22, 7, false))
        assertTrue(UpdatePolicy.quietHoursContain(12, 7, 7, true))
        assertFalse(UpdatePolicy.shouldUseRumi(false, true, true, true))
        assertFalse(UpdatePolicy.shouldUseRumi(true, false, true, true))
        assertFalse(UpdatePolicy.shouldUseRumi(true, true, false, true))
        assertTrue(UpdatePolicy.shouldUseRumi(true, true, true, true))
        assertTrue(UpdatePolicy.shouldRumiAnnounce(true, true, false, true, true))
        assertFalse(UpdatePolicy.shouldRumiAnnounce(false, true, false, true, true))
        assertFalse(UpdatePolicy.shouldRumiAnnounce(true, false, false, true, true))
        assertFalse(UpdatePolicy.shouldRumiAnnounce(true, true, true, true, true))
        assertFalse(UpdatePolicy.shouldRumiAnnounce(true, true, false, false, true))
        assertFalse(UpdatePolicy.shouldRumiAnnounce(true, true, false, true, false))
    }

    @Test fun updaterRumiAnnouncementKeysDeduplicateAndProgressIsRateLimited() {
        assertTrue(UpdatePolicy.isDuplicateAnnouncement("ready:v2", "ready:v2", 100L, 200L, 1000L))
        assertFalse(UpdatePolicy.isDuplicateAnnouncement("release:v2", "ready:v2", 100L, 200L, 1000L))
        assertFalse(UpdatePolicy.isDuplicateAnnouncement("ready:v2", "ready:v2", 100L, 1200L, 1000L))
        assertFalse(UpdatePolicy.isDuplicateAnnouncement("", "", 0L, 1L, 1000L))
        assertFalse(UpdatePolicy.shouldAnnounceProgress(49, -1))
        assertTrue(UpdatePolicy.shouldAnnounceProgress(50, -1))
        assertFalse(UpdatePolicy.shouldAnnounceProgress(100, 50))
    }

    @Test fun detectsInstalledUpdateAfterInstallerAndPreservesPendingOnCancellation() {
        assertTrue(UpdatePolicy.installedUpdateDetected(1005, 1005))
        assertFalse(UpdatePolicy.installedUpdateDetected(1004, 1005))
        assertFalse(UpdatePolicy.installedUpdateDetected(1005, 0))
    }
}
