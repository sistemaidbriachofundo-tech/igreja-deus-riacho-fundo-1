import type { NextConfig } from "next";

/**
 * GitHub Pages: site em /igreja-deus-riacho-fundo-1/
 * Apex/produção Hostinger: IDBRF_STATIC_APEX=1 (PowerShell apaga env vazia).
 * Override com NEXT_PUBLIC_BASE_PATH="" / Vercel na raiz.
 */
const basePath =
  process.env.IDBRF_STATIC_APEX === "1"
    ? ""
    : (process.env.NEXT_PUBLIC_BASE_PATH ?? (process.env.VERCEL === "1" ? "" : "/igreja-deus-riacho-fundo-1"));

const devBranches = new Set(["feat/rf1-revisao-18-11", "chatgpt/rf1-pacote-front-dev-20261120"]);
const isRiachoDevPreview = process.env.VERCEL_ENV === "preview" &&
  devBranches.has(process.env.VERCEL_GIT_COMMIT_REF ?? "");

/** Pareamento isolado: só em preview, se NEXT_PUBLIC_CANDIDATE_API_URL estiver setado. Não altera aliases QA/HML. */
const candidateApiUrl = (process.env.NEXT_PUBLIC_CANDIDATE_API_URL ?? "").trim().replace(/\/+$/, "");
const previewPairedApi =
  process.env.VERCEL_ENV === "preview" && candidateApiUrl ? candidateApiUrl : undefined;

const nextConfig: NextConfig = {
  output: "export",
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    ...(previewPairedApi && {
      NEXT_PUBLIC_API_URL: previewPairedApi,
    }),
    ...(isRiachoDevPreview && !previewPairedApi && {
      NEXT_PUBLIC_API_URL: "https://id-riacho1-api-qa.vercel.app",
      NEXT_PUBLIC_HML_ENABLED: "true",
      NEXT_PUBLIC_MEMBERSHIP_MAP_DEMO: "1",
      NEXT_PUBLIC_YOUTUBE_LIVE_TEST: "1",
    }),
  },
  trailingSlash: true,
  transpilePackages: ["@idbrf/shared"],
  images: {
    unoptimized: true,
  },
  webpack: (config) => {
    // unzipper only loads the S3 client inside Open.s3_v3; the spreadsheet export never uses it.
    config.resolve.alias = {
      ...config.resolve.alias,
      "@aws-sdk/client-s3": false,
    };
    return config;
  },
  basePath: basePath || undefined,
  assetPrefix: basePath || undefined,
};

export default nextConfig;
