const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const javaDestDir = path.join(
  root,
  "android",
  "app",
  "src",
  "main",
  "java",
  "com",
  "tc4roast",
  "scope"
);

fs.mkdirSync(javaDestDir, { recursive: true });

// 1. Copy native Bluetooth Classic plugin & MainActivity
const copies = [
  ["BluetoothClassicPlugin.java", "BluetoothClassicPlugin.java"],
  ["MainActivity.java", "MainActivity.java"],
];
for (const [srcName, dstName] of copies) {
  const src = path.join(root, "android-plugin", srcName);
  const dst = path.join(javaDestDir, dstName);
  fs.copyFileSync(src, dst);
  console.log(`Copied android-plugin/${srcName} -> ${dst}`);
}

// 2. Patch AndroidManifest.xml with Bluetooth permissions + landscape orientation
const manifestPath = path.join(
  root,
  "android",
  "app",
  "src",
  "main",
  "AndroidManifest.xml"
);
let manifest = fs.readFileSync(manifestPath, "utf8");

const btPermissions = [
  '    <uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />',
  '    <uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />',
  '    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />',
  '    <uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" />',
  '    <uses-feature android:name="android.hardware.bluetooth" android:required="false" />',
];

if (!manifest.includes("android.permission.BLUETOOTH_CONNECT")) {
  manifest = manifest.replace(
    "<application",
    `${btPermissions.join("\n")}\n\n    <application`
  );
  console.log("Added Bluetooth permissions to AndroidManifest.xml");
}

if (!manifest.includes("android:screenOrientation=")) {
  manifest = manifest.replace(
    "<activity",
    '<activity\n            android:screenOrientation="landscape"'
  );
  console.log("Set MainActivity orientation to landscape");
}

fs.writeFileSync(manifestPath, manifest, "utf8");
console.log("Done patching Android project.");
