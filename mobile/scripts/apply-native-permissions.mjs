import { readFile, writeFile } from "node:fs/promises";

const cameraText = "O ID Riacho 1 usa a câmera para ler o QR Code de check-in.";

async function patchAndroid() {
  const path = new URL("../android/app/src/main/AndroidManifest.xml", import.meta.url);
  let xml = await readFile(path, "utf8");
  if (!xml.includes("android.permission.CAMERA")) {
    xml = xml.replace(
      "</manifest>",
      "    <uses-permission android:name=\"android.permission.CAMERA\" />\n    <uses-feature android:name=\"android.hardware.camera\" android:required=\"false\" />\n</manifest>",
    );
  }
  if (!xml.includes("android:usesCleartextTraffic")) {
    xml = xml.replace("<application", "<application android:usesCleartextTraffic=\"false\"");
  }
  await writeFile(path, xml);
}

async function patchIos() {
  const path = new URL("../ios/App/App/Info.plist", import.meta.url);
  let plist = await readFile(path, "utf8");
  if (!plist.includes("NSCameraUsageDescription")) {
    plist = plist.replace(
      "</dict>\n</plist>",
      `  <key>NSCameraUsageDescription</key>\n  <string>${cameraText}</string>\n</dict>\n</plist>`,
    );
  }
  await writeFile(path, plist);
}

await patchAndroid();
await patchIos();
console.log("Permissões de câmera aplicadas.");
