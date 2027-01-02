import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const icon = fileURLToPath(new URL("../resources/icon.png", import.meta.url));
const splash = fileURLToPath(new URL("../resources/splash.png", import.meta.url));

const androidIcons = [
  ["mipmap-mdpi", 48],
  ["mipmap-hdpi", 72],
  ["mipmap-xhdpi", 96],
  ["mipmap-xxhdpi", 144],
  ["mipmap-xxxhdpi", 192],
];

async function writePng(target, size, source) {
  await mkdir(dirname(target), { recursive: true });
  await sharp(source).resize(size, size).png().toFile(target);
}

for (const [folder, size] of androidIcons) {
  const base = fileURLToPath(new URL(`../android/app/src/main/res/${folder}/`, import.meta.url));
  await writePng(`${base}ic_launcher.png`, size, icon);
  await writePng(`${base}ic_launcher_round.png`, size, icon);
  await writePng(`${base}ic_launcher_foreground.png`, size, icon);
}

const androidSplashes = [
  "drawable/splash.png",
  "drawable-land-mdpi/splash.png",
  "drawable-land-hdpi/splash.png",
  "drawable-land-xhdpi/splash.png",
  "drawable-land-xxhdpi/splash.png",
  "drawable-land-xxxhdpi/splash.png",
  "drawable-port-mdpi/splash.png",
  "drawable-port-hdpi/splash.png",
  "drawable-port-xhdpi/splash.png",
  "drawable-port-xxhdpi/splash.png",
  "drawable-port-xxxhdpi/splash.png",
];
for (const relative of androidSplashes) {
  const target = fileURLToPath(new URL(`../android/app/src/main/res/${relative}`, import.meta.url));
  await mkdir(dirname(target), { recursive: true });
  await sharp(splash).resize(1280, 1280).png().toFile(target);
}

const iosIcon = fileURLToPath(new URL("../ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png", import.meta.url));
await writePng(iosIcon, 1024, icon);
for (const name of ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"]) {
  const target = fileURLToPath(new URL(`../ios/App/App/Assets.xcassets/Splash.imageset/${name}`, import.meta.url));
  await sharp(splash).png().toFile(target);
}
console.log("Ícones do ID Riacho 1 aplicados.");
