# Sheesh’s Phone 2.0 — performance benchmark report

**No baseline or migrated performance measurements have been made. No 60/90/120 Hz performance, startup improvement, battery reduction, memory reduction or jank reduction is claimed.** No Android device/emulator or local JDK/adb was available in the audit workspace.

## Required measurement protocol before and after migration

- Compare the same realistic user data, build type, signing/optimization settings, OS and device conditions. Record device model, Android version/API, CPU, RAM, display refresh rate, thermal state, build commit/version and measurement date.
- Capture cold/warm startup distributions, launcher open/scroll/drag/frame-time distributions, screen navigation, widget setup/update, journal/notes editing and continuous music playback using Macrobenchmark/FrameTimingMetric, Baseline Profiles and Android profiling tools.
- Capture peak and steady-state memory, process recreation, CPU/network activity, foreground/background battery and long-run regressions. Compare 60, 90 and 120 Hz only on hardware that supports each mode.
- Report sample count, median and tail percentiles, jank definition and measurement variability, along with regressions, unsupported cases and reproduction commands. Never convert a build or static source review into a performance claim.
- Keep the old application, realistic upgrade datasets and opt-in test scenarios available until equivalent migration/backup verification is complete.
