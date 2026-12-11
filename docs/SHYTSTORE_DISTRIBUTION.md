# Shytstore distribution architecture

Shytstore is a repository-backed app marketplace. The store catalog is independent of the Sheesh's Phone launcher registry.

## Repository contract

- Canonical catalog: `store/manifest.json`
- Schema: `store/manifest.schema.json`
- Public catalog URL: `https://raw.githubusercontent.com/awwsheeshh-ui/Sheesh-s-phone/main/store/manifest.json`
- Refresh fetches the manifest from the repository and reconciles it with the locally installed package records.
- Apps are identified by immutable `id`; display names are not identifiers.
- A missing or invalid manifest must never erase the last-known-good catalog or installed apps.

## Two independent targets

Every published app may provide either or both targets:

1. **Internal package** — a versioned web/runtime package installed into Sheesh's Phone's app runtime. This does not install an Android package.
2. **Standalone Android package** — a separately signed APK with its own application ID, version code, storage, permissions and Android lifecycle.

Target availability is independent. Installing, updating or uninstalling one target must not mutate the other target or the source app in the phone.

## Android install contract

- Shytstore downloads only HTTPS APK URLs listed in the trusted manifest.
- The catalog must include the APK SHA-256 digest; the installer verifies it before handing the APK to Android.
- Android's package installer owns the final confirmation step. Shytstore must not claim an installation succeeded until Android reports the result.
- An APK update must preserve its application ID and signing certificate.
- Do not silently downgrade an installed app or replace a different package.
- The standalone app must not depend on Sheesh's Phone being installed or running.

## Internal package contract

Internal packages will use a versioned package manifest and a signed archive. The runtime must validate package identity, compatibility, requested capabilities and archive integrity before activation. Install/update/uninstall operations must be atomic and preserve app data unless the user explicitly chooses to clear it.

## Initial catalog entry: Re-Focus

The first listing is intentionally **Android-only**. Its internal target is unavailable. The Android target remains `building` until the standalone Re-Focus APK is built, signed, checksum-verified and attached to a GitHub Release. Do not expose an install action while the target is unavailable.

The standalone implementation must preserve the existing Re-Focus feature set (focus timer, schedules, app blocking, limits, usage statistics and Stamp Book) while using independent Android package identity and app-private storage. The current in-phone Re-Focus source and behavior must remain untouched.

## Second listing: Syllabus Tracker

Syllabus Tracker is published as an independent Android package
(`com.awwsheeshh.syllabustracker`) with its own version file
(`syllabus-tracker-standalone/version.json`), its own release tag
(`syllabus-tracker-v<version>`) and its own workflow
(`.github/workflows/build-syllabus-tracker.yml`). Its internal target is always
available because the same app ships inside Sheesh's Phone.

Publishing a Syllabus Tracker version updates `store/manifest.json` only for the
`syllabus-tracker` app — version, versionCode, apkUrl, sha256 and the changelog
Shytstore shows before an update. Because `build-android.yml` ignores pushes that
touch only `store/manifest.json`, a Syllabus Tracker release never forces a
Sheesh's Phone release or phone-wide update prompt.

The catalog also publishes `iconUrl` and `changelog` per app; both are part of
`store/manifest.schema.json`, and Shytstore renders the published logo and the
changelog dialog from them.

## Update detection, including same-version rebuilds

Shytstore compares the installed app's version code with the catalog. That alone
made a rebuilt APK invisible: same version, new bytes, and the card said
"Installed". `Shytstore.getInstalledState` can now also return the SHA-256 of the
installed APK (`{ sha256: true }`), and `storeNeedsUpdate()` treats a
`versionCode` that has not moved but a digest that has as an update, shown as
"Update to v<version>" with the already-published changelog. The hash is only
computed when the versions match, so a routine store refresh does not walk every
installed APK.

When an APK's content changes, bump `version.json` anyway (Syllabus Tracker does:
the logo rebuild is `1.0.1`). The digest check is the safety net, not the plan.

The phone's own update is surfaced at the top of Shytstore
(`#storePhoneUpdate`) through the same `UpdateManager`-backed flow Settings uses,
so it no longer lives only behind Settings.

## The New feed (replaces the old Games tab)

The store's Games section is gone. The **New** filter shows:

- catalog apps that first appeared after this feature shipped and have not
  been downloaded yet, and
- installed apps that have an update waiting (`storeNeedsUpdate()`).

Both kinds leave the feed the moment they are obtained: an install result
drops the id immediately, and every catalog refresh prunes `fresh` once
`getInstalledState` reports the package installed (installing the in-phone
target from the detail page counts as obtaining the app too).

Membership is `localStorage` under `shytstore.new.v1` and is UI state only:
the first successful refresh that returns apps seeds the baseline (nothing
already listed is "new"), later refreshes add newly discovered ids to
`fresh`, and losing the key simply re-seeds the feed.

When an update is waiting, the app's info page lists the published
`changelog` under **What's new in v…**, in plain consumer wording — no
version codes, digests or rebuild talk. The changelog in
`store/manifest.json` is the source of truth (Syllabus Tracker's is
republished from `syllabus-tracker-standalone/version.json`, so keep the two
identical).
