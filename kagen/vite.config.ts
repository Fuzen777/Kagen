/// <reference types="vitest/config" />
import { defineConfig, type PluginOption } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const host = process.env.TAURI_DEV_HOST;

async function loadLocalFuzenKit(): Promise<PluginOption | null> {
  const appRoot = path.dirname(fileURLToPath(import.meta.url));
  const localPluginPath = path.resolve(appRoot, "../../Fuzen-Kit/scripts/vite-local-kit.mjs");
  if (!fs.existsSync(localPluginPath)) return null;
  const mod = (await import(/* @vite-ignore */ pathToFileURL(localPluginPath).href)) as {
    fuzenLocalKit?: (options?: { appRoot?: string }) => PluginOption;
  };
  return mod.fuzenLocalKit ? mod.fuzenLocalKit({ appRoot }) : null;
}

export default defineConfig(async () => {
  const localKit = await loadLocalFuzenKit();
  return {
    plugins: [...(localKit ? [localKit] : []), react(), tailwindcss()],
    resolve: {
      dedupe: ["react", "react-dom", "@tauri-apps/api"],
    },
    clearScreen: false,
    server: {
      port: 1420,
      strictPort: true,
      host: host || false,
      fs: {
        allow: [".."],
      },
      hmr: host
        ? {
            protocol: "ws",
            host,
            port: 1421,
          }
        : undefined,
      watch: {
        ignored: ["**/src-tauri/**", "**/core/**", "**/target/**"],
      },
    },
    test: {
      include: ["src/**/*.test.ts"],
    },
  };
});
