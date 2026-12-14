import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.lastdonkey.game',
  appName: 'Last Donkey',
  webDir: 'android-shell',
  server: {
    url: 'https://lastdonkey.onrender.com',
    cleartext: false,
    errorPath: 'offline.html',
    allowNavigation: ['lastdonkey.onrender.com'],
  },
  android: {
    backgroundColor: '#0C3724',
    allowMixedContent: false,
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'disable',
      style: 'DARK',
    },
  },
};

export default config;
