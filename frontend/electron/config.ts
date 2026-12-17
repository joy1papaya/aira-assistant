import fs from 'node:fs';
import path from 'node:path';

export interface AppConfig {
  name: string;
  version: string;
  dataFolder: string;
}

const DEFAULT_CONFIG: AppConfig = {
  name: 'Aira',
  version: '0.2.0',
  dataFolder: 'Aira-Python',
};

/** Read the shared root config file (friend/app.config.json). */
export function loadAppConfig(): AppConfig {
  const configPath = path.resolve(__dirname, '..', '..', 'app.config.json');
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    if (raw && typeof raw === 'object') {
      const record = raw as Record<string, unknown>;
      const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : DEFAULT_CONFIG.name;
      const version =
        typeof record.version === 'string' && record.version.trim() ? record.version.trim() : DEFAULT_CONFIG.version;
      const dataFolder =
        typeof record.dataFolder === 'string' && record.dataFolder.trim()
          ? record.dataFolder.trim()
          : DEFAULT_CONFIG.dataFolder;
      return { name, version, dataFolder };
    }
  } catch {
    // Fall back to defaults when the file is missing or invalid.
  }
  return DEFAULT_CONFIG;
}
