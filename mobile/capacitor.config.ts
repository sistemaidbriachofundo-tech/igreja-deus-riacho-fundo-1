import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "br.com.igrejadeusrf1.app",
  appName: "ID Riacho 1",
  webDir: "../apps/web/out",
  backgroundColor: "#142339",
  server: {
    hostname: "igrejadeusrf1.com.br",
    androidScheme: "https",
    iosScheme: "https",
    errorPath: "offline.html",
    allowNavigation: [
      "igrejadeusrf1.com.br",
      "api.igrejadeusrf1.com.br",
      "*.youtube.com",
      "*.youtube-nocookie.com",
      "*.ytimg.com",
    ],
  },
  android: {
    allowMixedContent: false,
  },
  ios: {
    contentInset: "automatic",
    preferredContentMode: "mobile",
  },
};

export default config;
