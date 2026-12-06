import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';

const apkPath = process.argv[2];
const outputDir = process.argv[3] || path.dirname(apkPath || '.');
if (!apkPath || !fs.existsSync(apkPath)) throw new Error('Usage: node scripts/create-release-metadata.mjs <signed-apk> <output-dir>');
const { SHEESH_VERSION_CODE, SHEESH_VERSION_NAME, SHEESH_RELEASE_TAG } = process.env;
if (!/^\d+$/.test(SHEESH_VERSION_CODE || '') || !SHEESH_VERSION_NAME || !/^v\d+\.\d+\.\d+$/.test(SHEESH_RELEASE_TAG || '')) {
  throw new Error('Resolved Android versionCode, versionName, or stable release tag is invalid.');
}
const versionCode = Number(SHEESH_VERSION_CODE);
if (!Number.isSafeInteger(versionCode) || versionCode < 1 || versionCode > 2100000000) throw new Error('Resolved Android versionCode is outside Android’s allowed range.');
const assetName = 'sheeshs-phone-release.apk';
const digest = crypto.createHash('sha256').update(fs.readFileSync(apkPath)).digest('hex');
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, `${assetName}.sha256`), `${digest}  ${assetName}\n`);
const changelog = fs.readFileSync(path.join(outputDir, 'CHANGELOG.md'), 'utf8').trim();
const metadata = {
  schemaVersion: 1,
  applicationId: 'com.awwsheeshh.sheeshsphone',
  versionCode,
  versionName: SHEESH_VERSION_NAME,
  releaseTag: SHEESH_RELEASE_TAG,
  apkAsset: assetName,
  apkUrl: `https://github.com/awwsheeshh-ui/Sheesh-s-phone/releases/download/${SHEESH_RELEASE_TAG}/${assetName}`,
  apkSha256: digest,
  changelog,
  publicationStatus: 'ready',
  minimumSupportedVersionCode: null,
  critical: false
};
fs.writeFileSync(path.join(outputDir, 'release-metadata.json'), `${JSON.stringify(metadata, null, 2)}\n`);
process.stdout.write(`Wrote verified metadata for ${metadata.releaseTag} (${metadata.versionCode}); APK SHA-256 ${digest}\n`);
