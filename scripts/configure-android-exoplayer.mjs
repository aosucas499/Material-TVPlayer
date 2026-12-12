import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const androidAppDir = path.join(root, 'android', 'app');
const javaSrcDir = path.join(root, 'android-native', 'java', 'com', 'telotv', 'client');
const javaDestDir = path.join(androidAppDir, 'src', 'main', 'java', 'com', 'telotv', 'client');
const resSrcDir = path.join(root, 'android-native', 'res');
const resDestDir = path.join(androidAppDir, 'src', 'main', 'res');

fs.mkdirSync(javaDestDir, { recursive: true });
fs.mkdirSync(resDestDir, { recursive: true });

// 1. Copy all native Java classes
for (const entry of fs.readdirSync(javaSrcDir, { withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith('.java')) {
    const src = path.join(javaSrcDir, entry.name);
    const dest = path.join(javaDestDir, entry.name);
    fs.copyFileSync(src, dest);
    console.log(`Copied ${path.relative(root, src)} -> ${path.relative(root, dest)}`);
  }
}

// 2. Copy all native resources (layouts, mipmaps, adaptive icon XMLs, launcher background color)
if (fs.existsSync(resSrcDir)) {
  fs.cpSync(resSrcDir, resDestDir, { recursive: true, force: true });
  console.log(`Copied ${path.relative(root, resSrcDir)} -> ${path.relative(root, resDestDir)}`);
}

// 3. Patch AndroidManifest.xml (Permissions, Android TV Leanback, FGS MediaPlayback Service, Cleartext LAN, PiP & configChanges)
const manifestPath = path.join(androidAppDir, 'src', 'main', 'AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');

const requiredFeatures = [
  {
    needle: 'android.hardware.touchscreen',
    tag: '    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />',
  },
  {
    needle: 'android.software.leanback',
    tag: '    <uses-feature android:name="android.software.leanback" android:required="false" />',
  },
];

for (const feat of requiredFeatures) {
  if (!manifest.includes(feat.needle)) {
    manifest = manifest.replace('<application', `${feat.tag}\n\n    <application`);
  }
}

const requiredPermissions = [
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'android.permission.WAKE_LOCK',
  'android.permission.POST_NOTIFICATIONS',
];

for (const perm of requiredPermissions) {
  if (!manifest.includes(perm)) {
    manifest = manifest.replace(
      '<application',
      `<uses-permission android:name="${perm}" />\n\n    <application`
    );
  }
}

if (!manifest.includes('android:usesCleartextTraffic="true"')) {
  manifest = manifest.replace('<application', '<application\n        android:usesCleartextTraffic="true"');
}

if (!manifest.includes('android:banner=')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:banner="@drawable/tv_banner"'
  );
  manifest = manifest.replace(
    /<activity\b/,
    '<activity\n            android:banner="@drawable/tv_banner"'
  );
}

if (!manifest.includes('android:supportsPictureInPicture')) {
  manifest = manifest.replace(
    /<activity\b/,
    '<activity\n            android:supportsPictureInPicture="true"'
  );
}

if (!manifest.includes('android:launchMode=')) {
  manifest = manifest.replace(
    /<activity\b/,
    '<activity\n            android:launchMode="singleTask"'
  );
}

if (!manifest.includes('android.intent.category.LEANBACK_LAUNCHER')) {
  manifest = manifest.replace(
    '</activity>',
    `            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />
            </intent-filter>
        </activity>`
  );
}

manifest = manifest.replace(/android:configChanges="([^"]*)"/, (_m, existing) => {
  const parts = existing.split('|').map((s) => s.trim()).filter(Boolean);
  for (const needed of ['screenSize', 'smallestScreenSize', 'screenLayout', 'orientation', 'uiMode']) {
    if (!parts.includes(needed)) parts.push(needed);
  }
  return `android:configChanges="${parts.join('|')}"`;
});

if (!manifest.includes('TeloAudioForegroundService')) {
  manifest = manifest.replace(
    '</application>',
    `        <service
            android:name="com.telotv.client.TeloAudioForegroundService"
            android:foregroundServiceType="mediaPlayback"
            android:exported="false" />
    </application>`
  );
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('Patched AndroidManifest.xml with Android TV Leanback, PiP, cleartext LAN, and MediaPlayback foreground service');

// 4. Patch android/app/build.gradle with Media3 1.8.0 + NextLib FFmpeg + OkHttp Digest
const appGradlePath = path.join(androidAppDir, 'build.gradle');
let appGradle = fs.readFileSync(appGradlePath, 'utf8');

const media3Deps = `
    // TeloTV ExoPlayer (Media3 1.8.0 + NextLib FFmpeg AAC-LATM/AC3/MP2/EAC3 + OkHttp Digest Auth)
    implementation 'androidx.media3:media3-exoplayer:1.8.0'
    implementation 'androidx.media3:media3-exoplayer-hls:1.8.0'
    implementation 'androidx.media3:media3-ui:1.8.0'
    implementation 'androidx.media3:media3-datasource-okhttp:1.8.0'
    implementation 'androidx.media3:media3-extractor:1.8.0'
    implementation 'io.github.anilbeesetti:nextlib-media3ext:1.8.0-0.9.0'
    implementation 'com.squareup.okhttp3:okhttp:4.12.0'
    implementation 'io.github.rburgst:okhttp-digest:3.1.1'
`;

if (!appGradle.includes('androidx.media3:media3-exoplayer')) {
  const depsAnchor = 'dependencies {';
  const idx = appGradle.indexOf(depsAnchor);
  if (idx === -1) {
    throw new Error('Could not find dependencies block in android/app/build.gradle');
  }
  appGradle =
    appGradle.slice(0, idx + depsAnchor.length) +
    media3Deps +
    appGradle.slice(idx + depsAnchor.length);
  fs.writeFileSync(appGradlePath, appGradle, 'utf8');
  console.log('Injected Media3 ExoPlayer & FFmpeg dependencies into android/app/build.gradle');
}

// 5. Ensure mavenCentral() & google() exist in android/build.gradle
const rootGradlePath = path.join(root, 'android', 'build.gradle');
let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
if (!rootGradle.includes('mavenCentral()')) {
  rootGradle = rootGradle.replace('google()', 'google()\n        mavenCentral()');
  fs.writeFileSync(rootGradlePath, rootGradle, 'utf8');
}
console.log('Android ExoPlayer, PiP, Background Audio & Icon configuration completed.');
