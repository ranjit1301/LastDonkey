import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

/**
 * Computes a deterministic short content hash across all files in public/audio/foxy/v2/
 * so adding or replacing any MP3 automatically invalidates browser, PWA, and APK caches.
 */
function computeFoxyAudioCacheVersion(rootDir: string): string {
  const audioDir = path.resolve(rootDir, 'public', 'audio', 'foxy', 'v2');
  const hash = crypto.createHash('sha256');
  hash.update('foxy-v2:');
  if (fs.existsSync(audioDir)) {
    const walk = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, {withFileTypes: true});
      const files: string[] = [];
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          files.push(...walk(full));
        } else if (entry.isFile()) {
          files.push(full);
        }
      }
      return files;
    };
    const sortedFiles = walk(audioDir).sort();
    for (const filePath of sortedFiles) {
      const rel = path.relative(audioDir, filePath).split(path.sep).join('/');
      hash.update(rel);
      hash.update(':');
      hash.update(fs.readFileSync(filePath));
      hash.update('\n');
    }
  }
  return hash.digest('hex').slice(0, 10);
}

function computeWebBuildVersion(rootDir: string): string {
  const explicit = (process.env.VITE_WEB_BUILD_VERSION || '').trim();
  if (explicit) {
    return explicit;
  }

  const buildDate = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
  const commitSha = (process.env.RENDER_GIT_COMMIT || process.env.GITHUB_SHA || '').trim();
  if (commitSha) {
    return `${buildDate} (${commitSha.slice(0, 7)})`;
  }

  const hash = crypto.createHash('sha256');
  hash.update('last-donkey-web:');
  for (const relFile of ['package.json', 'index.html']) {
    const absFile = path.resolve(rootDir, relFile);
    if (fs.existsSync(absFile)) {
      hash.update(relFile);
      hash.update(':');
      hash.update(fs.readFileSync(absFile));
      hash.update('\n');
    }
  }
  const srcDir = path.resolve(rootDir, 'src');
  if (fs.existsSync(srcDir)) {
    const walkSrc = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, {withFileTypes: true});
      const files: string[] = [];
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          files.push(...walkSrc(full));
        } else if (
          entry.isFile() &&
          !/\.(test|spec)\.[jt]sx?$/.test(entry.name)
        ) {
          files.push(full);
        }
      }
      return files;
    };
    for (const filePath of walkSrc(srcDir).sort()) {
      const rel = path.relative(rootDir, filePath).split(path.sep).join('/');
      hash.update(rel);
      hash.update(':');
      hash.update(fs.readFileSync(filePath));
      hash.update('\n');
    }
  }
  return `${buildDate} (${hash.digest('hex').slice(0, 7)})`;
}

export default defineConfig(() => {
  const hmrEnabled = process.env.DISABLE_HMR !== 'true';
  const foxyAudioVersion = computeFoxyAudioCacheVersion(import.meta.dirname);
  const webBuildVersion = computeWebBuildVersion(import.meta.dirname);
  return {
    define: {
      __FOXY_AUDIO_VERSION__: JSON.stringify(foxyAudioVersion),
      __WEB_BUILD_VERSION__: JSON.stringify(webBuildVersion),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'logo.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'Last Donkey — Rang Vapas',
          short_name: 'Last Donkey',
          description:
            'Classic Indian 2 to 6 player trick-taking shedding card game. Clear your hand and avoid becoming the Donkey.',
          theme_color: '#0C3724',
          background_color: '#0C3724',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          categories: ['games', 'card'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,jpg,jpeg,webp,svg,woff,woff2}'],
          globIgnores: ['**/assets/aistudio/**'],
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/auth(?:\/|$)/i,
            /^\/ws/,
            /^\/healthz/,
            /^\/audio\//,
            /^\/delete-account(?:\/|$)/i,
            /^\/privacy(?:-policy)?(?:\/|$)/i,
          ],
          runtimeCaching: [
            {
              // Never let the SW cache or intercept OAuth redirects, callbacks, or popup flows
              urlPattern: /\/auth(?:\/|$)/i,
              handler: 'NetworkOnly',
            },
            {
              // Always fetch live custom avatars from server so updates and moderation removals reflect immediately
              urlPattern: /\/api\/avatars\//i,
              handler: 'NetworkOnly',
            },
            {
              // Never let the SW cache failed audio responses or interfere with 206 byte-range MP3 streaming
              urlPattern: /\/audio\//i,
              handler: 'NetworkOnly',
            },
            {
              // Avoid SW range-request interference for the Soft Jazz Lounge background music MP3
              urlPattern: /\/assets\/aistudio\/.*\.mp3$/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          // Disable the dev service worker so it never intercepts Vite dev modules
          // or calls import.meta.hot.send when server.ts runs with hmr: false.
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const rootDir = import.meta.dirname;
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // Allow AI Studio Preview and reverse-proxy hostnames without 403 blocks.
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: hmrEnabled,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: !hmrEnabled ? null : {},
    },
  };
});
