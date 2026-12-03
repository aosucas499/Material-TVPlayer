import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const androidAppDir = path.join(root, 'android', 'app');
const javaDestDir = path.join(androidAppDir, 'src', 'main', 'java', 'com', 'telotv', 'client');
const layoutDestDir = path.join(androidAppDir, 'src', 'main', 'res', 'layout');

fs.mkdirSync(javaDestDir, { recursive: true });
fs.mkdirSync(layoutDestDir, { recursive: true });

// 1. Copy native Java classes & XML layout
const filesToCopy = [
  {
    src: path.join(root, 'android-native', 'java', 'com', 'telotv', 'client', 'MainActivity.java'),
    dest: path.join(javaDestDir, 'MainActivity.java'),
  },
  {
    src: path.join(root, 'android-native', 'java', 'com', 'telotv', 'client', 'TeloExoPlayerPlugin.java'),
    dest: path.join(javaDestDir, 'TeloExoPlayerPlugin.java'),
  },
  {
    src: path.join(root, 'android-native', 'res', 'layout', 'layout_exo_player.xml'),
    dest: path.join(layoutDestDir, 'layout_exo_player.xml'),
  },
];

for (const { src, dest } of filesToCopy) {
  fs.copyFileSync(src, dest);
  console.log(`Copied ${path.relative(root, src)} -> ${path.relative(root, dest)}`);
}

// 2. Patch AndroidManifest.xml (cleartext HTTP LAN + rotation configChanges without recreating Activity)
const manifestPath = path.join(androidAppDir, 'src', 'main', 'AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
if (!manifest.includes('android:usesCleartextTraffic="true"')) {
  manifest = manifest.replace('<application', '<application\n        android:usesCleartextTraffic="true"');
}
if (!manifest.includes('android:supportsPictureInPicture')) {
  manifest = manifest.replace(
    /<activity\b/,
    '<activity\n            android:supportsPictureInPicture="true"'
  );
}
fs.writeFileSync(manifestPath, manifest, 'utf8');

// 3. Patch android/app/build.gradle with Media3 + Jellyfin FFmpeg + OkHttp Digest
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

// 4. Ensure mavenCentral() & google() exist in android/build.gradle
const rootGradlePath = path.join(root, 'android', 'build.gradle');
let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
if (!rootGradle.includes('mavenCentral()')) {
  rootGradle = rootGradle.replace('google()', 'google()\n        mavenCentral()');
  fs.writeFileSync(rootGradlePath, rootGradle, 'utf8');
}
console.log('Android ExoPlayer native configuration completed.');
