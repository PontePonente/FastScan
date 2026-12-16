import type { Config } from "@react-router/dev/config";

export default {
  // SPA mode: genera build/client/index.html statico + tutti i font, ideale per Vercel + Firebase Client SDK
  ssr: false,
} satisfies Config;
