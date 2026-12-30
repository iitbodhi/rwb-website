// Turns the standard Capacitor Android project into the RWB App:
// permissions (location in the background, notifications), the sign-in return link, links to roninwb.in,
// the notification icon and channels, our icons and SOS sound, the version number and release signing.
// Runs on GitHub after `npx cap add android`.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const android = path.join(root, 'android');
const app = path.join(android, 'app');
const read = f => fs.readFileSync(f, 'utf8');
const write = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
const must = (s, what) => { if (!s) throw new Error('patch-android: ' + what + ' not found'); return s; };

/* Two versions are built from this project: "web" (the APK on roninwb.in) and "play" (the Google Play Store app,
   made by scripts/play-variant.mjs after the APK is built). */
const CHANNEL = process.env.RWB_CHANNEL === 'play' ? 'play' : 'web';

/* Google's package-name ownership check: the token from Play Console goes inside the app, signed with our key */
const adi = path.join(root, 'adi-registration.properties');
if (fs.existsSync(adi)) write(path.join(app, 'src/main/assets/adi-registration.properties'), read(adi).trim() + '\n');

/* ---------- AndroidManifest.xml ---------- */
const mf = path.join(app, 'src/main/AndroidManifest.xml');
let m = read(mf);
const perms = ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION',
  'POST_NOTIFICATIONS', 'WAKE_LOCK', 'VIBRATE', 'RECEIVE_BOOT_COMPLETED', 'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', 'ACCESS_BACKGROUND_LOCATION'];
const add = perms.filter(p => !m.includes(`android.permission.${p}"`)).map(p => `    <uses-permission android:name="android.permission.${p}" />`).join('\n');
m = m.replace('</manifest>', `${add}\n    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n</manifest>`);
if (!m.includes('xmlns:tools=')) m = m.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
// the main activity: sign-in comes back through in.roninwb.twa://auth, and roninwb.in/app links open in the app
const filters = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="in.roninwb.twa" android:host="auth" />
            </intent-filter>
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="roninwb.in" android:pathPrefix="/app" />
            </intent-filter>
            <!-- Ride to…: Share → RWB (a Google Maps place, a WhatsApp location) and geo: links (NavPlaces.java) -->
            <intent-filter android:label="RWB">
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>
            <intent-filter android:label="RWB">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="geo" />
            </intent-filter>
            <!-- "Mute", "exit navigation" … from Gemini / Google Assistant (Google's car rule VC-1) -->
            <intent-filter android:label="RWB">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:scheme="geo.action" />
            </intent-filter>
            <!-- "Navigate to …" from Assistant and other apps (Google's car rule NF-6) -->
            <intent-filter android:label="RWB">
                <action android:name="androidx.car.app.action.NAVIGATE" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:scheme="geo" />
            </intent-filter>
        </activity>`;
must(m.match(/<\/activity>/), 'main activity');
m = m.replace('</activity>', filters);
// notifications: our icon, colour and default channel
m = m.replace('<application', '<application android:usesCleartextTraffic="false"');
m = m.replace(/(<application[^>]*>)/, `$1
        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_rwb" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_color" android:resource="@color/rwb_orange" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="rwb" />
        <service android:name=".TrackService" android:exported="false" android:stopWithTask="false" android:foregroundServiceType="location" />
        <service android:name="com.capacitorjs.plugins.pushnotifications.MessagingService" tools:node="remove" />
        <service android:name=".RwbMessagingService" android:exported="false">
            <intent-filter><action android:name="com.google.firebase.MESSAGING_EVENT" /></intent-filter>
        </service>`);
// Android Auto: RWB Track in the car, a navigation app (CarService.java + Google's Navigation SDK, RwbNav.java).
// android-auto.txt = "off" (Dec 7 2026): a phone-only build. Play reviews every Production release that declares an
// Android Auto app against the car rules (days to weeks), so the phone features (Ride to, Start ride on phone, Google's
// map on Track…) can go out first without the car screen. Everything else is the same build; NavInfoService stays
// (phone directions' voice reads its steps). "on" puts the car screen back.
const CAR = !/^\s*off\b/i.test(fs.existsSync(path.join(root, 'android-auto.txt')) ? read(path.join(root, 'android-auto.txt')) : 'on');
console.log('patch-android: Android Auto ' + (CAR ? 'ON (car screen included)' : 'OFF (phone-only build)'));
if (!m.includes('.NavInfoService"')) m = m.replace('</application>', `    <service android:name=".NavInfoService" android:exported="false" />
    </application>`);
if (CAR && !m.includes('androidx.car.app.CarAppService')) {
  m = m.replace('</application>', `    <service android:name=".CarService" android:exported="true">
            <intent-filter>
                <action android:name="androidx.car.app.CarAppService" />
                <category android:name="androidx.car.app.category.NAVIGATION" />
            </intent-filter>
        </service>
        <meta-data android:name="com.google.android.gms.car.application" android:resource="@xml/automotive_app_desc" />
        <meta-data android:name="androidx.car.app.minCarApiLevel" android:value="1" />
    </application>`);
  m = m.replace('</manifest>', `    <uses-permission android:name="androidx.car.app.NAVIGATION_TEMPLATES" />
    <uses-permission android:name="androidx.car.app.ACCESS_SURFACE" />
</manifest>`);
}
// "Start ride on phone": Google's turn-by-turn inside the app (NavActivity.java, same Navigator as the car).
// Own task + picture-in-picture (Dec 3 2026): Minimize/Home shrink it to a corner window and the RWB app stays usable.
if (!m.includes('.NavActivity"'))
  m = m.replace('</application>', `    <activity android:name=".NavActivity" android:exported="false" android:launchMode="singleTask" android:theme="@style/AppTheme.NoActionBar"
            android:taskAffinity="in.roninwb.twa.nav" android:label="RWB directions" android:supportsPictureInPicture="true" android:resizeableActivity="true"
            android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|uiMode" android:screenOrientation="fullUser" />
    </application>`);
/* Google Maps Platform key for the Navigation SDK (GitHub secret MAPS_API_KEY; restricted to this app's signing key) */
if (process.env.MAPS_API_KEY && !m.includes('com.google.android.geo.API_KEY'))
  m = m.replace(/(<application[^>]*>)/, `$1\n        <meta-data android:name="com.google.android.geo.API_KEY" android:value="${process.env.MAPS_API_KEY}" />`);
else if (!process.env.MAPS_API_KEY) console.log('patch-android: no MAPS_API_KEY: car navigation will open Google Maps instead');
// event share cards (TrackPlugin.shareImage): our own FileProvider for pictures in the app's cache
if (!m.includes('.rwbshare"')) m = m.replace('</application>', `    <provider android:name=".ShareProvider" android:authorities="\${applicationId}.rwbshare" android:exported="false" android:grantUriPermissions="true">
            <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/rwb_share_paths" />
        </provider>
    </application>`);
write(mf, m);
write(path.join(app, 'src/main/res/xml/rwb_share_paths.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<paths><cache-path name="share" path="share/" /></paths>\n');

/* ---------- RWB Track: our own background service (keeps sharing with the screen off) ---------- */
const javaRoot = path.join(app, 'src/main/java');
const findMain = dir => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name);
  if (e.isDirectory()) { const r = findMain(f); if (r) return r; } else if (e.name === 'MainActivity.java') return dir; } return null; };
const mainDir = must(findMain(javaRoot), 'MainActivity.java');
const pkg = must(read(path.join(mainDir, 'MainActivity.java')).match(/^package\s+([\w.]+);/m), 'MainActivity package')[1];
for (const f of fs.readdirSync(path.join(root, 'native')))
  write(path.join(mainDir, f), read(path.join(root, 'native', f)).replace(/^package\s+[\w.]+;/m, `package ${pkg};`));
console.log('patch-android: RWB Track service added in ' + path.relative(app, mainDir));

/* ---------- resources: icons, notification icon, SOS sound, colours, texts ---------- */
const res = path.join(app, 'src/main/res');
const copyDir = (from, to) => { for (const e of fs.readdirSync(from, { withFileTypes: true })) {
  const a = path.join(from, e.name), b = path.join(to, e.name);
  if (e.isDirectory()) copyDir(a, b); else { fs.mkdirSync(to, { recursive: true }); fs.copyFileSync(a, b); } } };
copyDir(path.join(root, 'res'), res);
if (!CAR) fs.rmSync(path.join(res, 'xml', 'automotive_app_desc.xml'), { force: true });   /* phone-only: nothing that says "car app" */
// the start-up picture: the RWB club logo on dark (the intro then plays Daybreak / Nightfall) instead of Capacitor's
(function splash(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
  const f = path.join(dir, e.name);
  if (e.isDirectory()) splash(f); else if (e.name === 'splash.png') fs.copyFileSync(path.join(root, dir.includes('land') ? 'splash-land.png' : 'splash.png'), f); } })(res);
write(path.join(res, 'values/rwb_channel.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="rwb_channel" translatable="false">${CHANNEL}</string>
</resources>
`);
write(path.join(res, 'values/rwb_colors.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="rwb_orange">#D4501A</color>
</resources>
`);
const strings = path.join(res, 'values/strings.xml');
let s = read(strings);
if (!s.includes('capacitor_background_geolocation_notification_channel_name'))
  s = s.replace('</resources>', '    <string name="capacitor_background_geolocation_notification_channel_name">Live location (Track)</string>\n</resources>');
s = s.replace(/<string name="app_name">[^<]*<\/string>/, '<string name="app_name">RWB</string>')
     .replace(/<string name="title_activity_main">[^<]*<\/string>/, '<string name="title_activity_main">RWB</string>');
write(strings, s);

/* ---------- Gradle download: a slow server shouldn't fail the build (default wait is 10 s) ---------- */
const gw = path.join(android, 'gradle/wrapper/gradle-wrapper.properties');
if (fs.existsSync(gw)) { let w = read(gw); w = /networkTimeout=/.test(w) ? w.replace(/networkTimeout=\d+/, 'networkTimeout=120000') : w + '\nnetworkTimeout=120000\n'; write(gw, w); }

/* ---------- android/build.gradle: Google's Navigation SDK 7.9.x needs Android Gradle plugin 8.13.2+ ---------- */
{
  const rb = path.join(android, 'build.gradle');
  let r = read(rb);
  r = r.replace(/com\.android\.tools\.build:gradle:(\d+)\.(\d+)\.(\d+)/, (all, a, b, c) =>
    (+a > 8 || (+a === 8 && (+b > 13 || (+b === 13 && +c >= 2)))) ? all : 'com.android.tools.build:gradle:8.13.2');
  /* Google's open-source licences list (Navigation SDK attribution, Dec 3 2026): its Gradle plugin collects the notices */
  if (!r.includes('oss-licenses-plugin')) r = r.replace(/(classpath\s+['"]com\.android\.tools\.build:gradle:[^'"]+['"])/, "$1\n        classpath 'com.google.android.gms:oss-licenses-plugin:0.10.6'");
  write(rb, r);
}

/* ---------- app/build.gradle: version and release signing ---------- */
const bg = path.join(app, 'build.gradle');
let g = read(bg);
const run = Number(process.env.GITHUB_RUN_NUMBER || 1);
g = must(g.replace(/versionCode\s+\d+/, `versionCode ${100 + run}`), 'versionCode')
       .replace(/versionName\s+"[^"]*"/, `versionName "2.0.${run}"`);
if (process.env.RWB_KEYSTORE) {
  g = g.replace(/android\s*\{/, `android {
    signingConfigs {
        release {
            storeFile file(System.getenv("RWB_KEYSTORE"))
            storePassword System.getenv("RWB_STORE_PASSWORD")
            keyAlias System.getenv("RWB_KEY_ALIAS")
            keyPassword System.getenv("RWB_KEY_PASSWORD")
        }
    }`);
  g = must(g.replace(/buildTypes\s*\{\s*release\s*\{/, 'buildTypes {\n        release {\n            signingConfig signingConfigs.release\n            ndk { debugSymbolLevel \'SYMBOL_TABLE\' }   /* native debug symbols go into the bundle (Play\'s crash reports) */'), 'release build type');
}
/* Release builds are shrunk, optimised and obfuscated with R8 (Google Play: "DEX code optimisation" / "Improve your
   app's memory and performance with R8 optimisation", Dec 2026). Play scores how much code R8 could optimise and
   rename, so there are NO package-wide keep rules: Android keeps the activities/services named in the manifest by
   itself, Capacitor's own rules (capacitor-android consumer rules) keep plugin classes and @PluginMethod methods, and
   only the few Google SDK methods we call by name (reflection) are kept below. */
g = g.replace(/minifyEnabled\s+false/, 'minifyEnabled true').replace(/getDefaultProguardFile\('proguard-android\.txt'\)/, "getDefaultProguardFile('proguard-android-optimize.txt')");
{
  const pr = path.join(app, 'proguard-rules.pro');
  let rules = fs.existsSync(pr) ? read(pr) : '';
  if (!rules.includes('RWB rules')) {
    rules += `
# ---- RWB rules ----
# our Capacitor plugin (Capacitor finds its methods by name; capacitor-android's rules cover this too)
-keep class in.roninwb.twa.TrackPlugin { *; }
# the WebView's JavaScript bridge (Capacitor)
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
# Google Navigation SDK methods RWB calls by name (reflection: newer SDK switches, skipped when missing)
-keepclassmembers class com.google.android.libraries.navigation.NavigationView { public *; }
-keepclassmembers class com.google.android.libraries.navigation.NavigationViewForAuto { public *; }
# the map inside the car view, found by its type (RwbNav.innerView: day/night)
-keepclassmembers class com.google.android.libraries.navigation.NavigationViewForAuto { com.google.android.libraries.navigation.NavigationView *; }
-keepclassmembers class com.google.android.libraries.navigation.StylingOptions { public *; }
-keepclassmembers class com.google.android.libraries.navigation.Waypoint$Builder { public *; }
-keepclassmembers class com.google.android.libraries.mapsplatform.turnbyturn.model.StepInfo { public *; }
-keepclassmembers class com.google.android.libraries.mapsplatform.turnbyturn.model.Maneuver { public static final int *; }
-keepclassmembers class com.google.android.gms.maps.GoogleMap { public *** followMyLocation(...); }
-keepclassmembers class com.google.android.gms.maps.model.FollowMyLocationOptions { public *; }
-keepclassmembers class com.google.android.gms.maps.model.FollowMyLocationOptions$* { public *; }
# Google sign-in sheet (Credential Manager), as Google's documentation asks
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
-dontwarn org.slf4j.**
`;
    write(pr, rules);
  }
}
/* Google's fused location provider for RWB Track (the same location engine WhatsApp live location uses) */
if (!g.includes('play-services-location')) g = must(g.replace(/dependencies\s*\{/, "dependencies {\n    implementation 'com.google.android.gms:play-services-location:21.3.0'"), 'dependencies block');
/* Android Auto: Google's Car App Library (templates for the car screen) + Google's Navigation SDK (turn-by-turn map).
   The Navigation SDK brings its own Google Maps: the separate Maps SDK must never be added too. 7.9.x is the newest that
   builds with Capacitor's Gradle 8 (8.x needs Gradle 9 / AGP 9). It needs Java 8+ library desugaring. */
if (!g.includes('androidx.car.app:app:')) g = g.replace(/dependencies\s*\{/, `dependencies {
    implementation 'androidx.car.app:app:1.7.0'
    implementation('com.google.android.libraries.navigation:navigation:7.9.1') { exclude group: 'com.google.android.gms', module: 'play-services-maps' }
    coreLibraryDesugaring 'com.android.tools:desugar_jdk_libs_nio:2.1.5'`);
if (!g.includes('coreLibraryDesugaringEnabled')) g += `
android {
    compileOptions { coreLibraryDesugaringEnabled true }
}
`;
/* our Firebase message handler (Track's wake-up with the app closed) builds on Capacitor's */
if (!g.includes('firebase-messaging')) g = g.replace(/dependencies\s*\{/, "dependencies {\n    implementation 'com.google.firebase:firebase-messaging:24.1.0'");
/* Play Store app: Google's in-app update screen ("New Update Available" → update without leaving the app) */
if (!g.includes('com.google.android.play:app-update')) g = g.replace(/dependencies\s*\{/, "dependencies {\n    implementation 'com.google.android.play:app-update:2.1.0'");
/* Google sign-in with Android's own account sheet (Credential Manager) */
if (!g.includes('androidx.credentials:credentials:')) g = g.replace(/dependencies\s*\{/, "dependencies {\n    implementation 'androidx.credentials:credentials:1.3.0'\n    implementation 'androidx.credentials:credentials-play-services-auth:1.3.0'\n    implementation 'com.google.android.libraries.identity.googleid:googleid:1.1.1'");
/* Legal notices: Google's open-source licences screen (Me → Open-source licences), asked for by the Navigation SDK's terms */
if (!g.includes('play-services-oss-licenses')) g = g.replace(/dependencies\s*\{/, "dependencies {\n    implementation 'com.google.android.gms:play-services-oss-licenses:17.1.0'");
if (!g.includes('oss-licenses-plugin')) g += "\napply plugin: 'com.google.android.gms.oss-licenses-plugin'\n";
/* 16 KB page-size phones (Play Console warning, Dec 3 2026): AndroidX DataStore 1.2.x (pulled in by Firebase / Google
   libraries) ships libdatastore_shared_counter.so built with an old NDK (r20) whose RELRO end isn't 16 KB aligned.
   DataStore 1.3.0 ships the same library rebuilt (NDK r27, aligned). Force every androidx.datastore module up to it. */
if (!g.includes('RWB 16 KB')) g += `
// RWB 16 KB: newer AndroidX DataStore (16 KB-aligned native library)
configurations.configureEach {
    resolutionStrategy.eachDependency { details ->
        if (details.requested.group == 'androidx.datastore') {
            def v = details.requested.version ?: '0'
            def p = v.tokenize('.-')
            def maj = p.size() > 0 && p[0].isInteger() ? p[0].toInteger() : 0
            def min = p.size() > 1 && p[1].isInteger() ? p[1].toInteger() : 0
            if (maj < 1 || (maj == 1 && min < 3)) { details.useVersion '1.3.0'; details.because '16 KB page size support' }
        }
    }
}
`;
write(bg, g);
console.log('patch-android: done (versionCode ' + (100 + run) + (process.env.RWB_KEYSTORE ? ', signed' : ', unsigned check build') + ')');
