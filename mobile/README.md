# ID Riacho 1 — Android e iOS

Os dois aplicativos usam o pacote `br.com.igrejadeusrf1.app` e o nome **ID Riacho 1**. O conteúdo é o sistema atual da igreja, empacotado neste repositório.

## O que já está no pacote

- Site e aplicativo com as mesmas páginas públicas.
- API de produção: `https://api.igrejadeusrf1.com.br`.
- Origem do aplicativo: `https://igrejadeusrf1.com.br`, a origem que a API de produção aceita.
- Política de privacidade em `/privacidade/` e exclusão de conta em `/excluir-conta/`.
- Câmera somente para o QR Code de check-in.

## Compilar

```bash
npm ci
npm run build -w @idbrf/shared
npx prisma generate --schema packages/db/prisma/schema.prisma
npm run build -w @idbrf/db
npm run build:production -w @idbrf/web
cd mobile
npm install
npx cap add android   # só na primeira vez, se a pasta android ainda não existir
npx cap add ios       # só na primeira vez, se a pasta ios ainda não existir
npm run sync
cd android && ./gradlew assembleDebug
```

O APK de teste sai em `mobile/android/app/build/outputs/apk/debug/app-debug.apk`.

## Publicar nas lojas

A produção já publica o vínculo Android em `/.well-known/assetlinks.json` com a impressão digital da chave de assinatura. O AAB da Play Store precisa ser assinado com essa mesma chave. Ela não fica neste repositório.

O projeto iOS pode ser gerado neste ambiente. O IPA, o TestFlight e a App Store exigem um Mac, a conta Apple Developer da igreja e o Team ID para o arquivo `apple-app-site-association`.

A API e o site de produção precisam receber esta versão antes do envio às lojas. A exclusão de conta e a vida da igreja dependem dessa publicação.
