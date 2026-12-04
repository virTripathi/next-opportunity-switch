import * as path from 'node:path';
import { loadConfig, APP_CONFIG } from './configuration.js';
import type { AppConfig } from './configuration.js';

const appConfigInstance: AppConfig = loadConfig();

/**
 * Laravel-style config helper:
 * 
 * Usage 1: Direct property access
 *   import { config } from '../config/index.js';
 *   const port = config.app.port;
 *   const repoPath = config.targetRepo.path;
 * 
 * Usage 2: Dot-notation helper (like Laravel's config('app.port', 3010))
 *   import { config } from '../config/index.js';
 *   const port = config('app.port');
 *   const repoPath = config('targetRepo.path');
 */
export function config<T = any>(keyPath?: string, defaultValue?: T): any {
  if (!keyPath) {
    return appConfigInstance;
  }

  const parts = keyPath.split('.');
  let current: any = appConfigInstance;

  for (const part of parts) {
    if (current === undefined || current === null) {
      return defaultValue;
    }
    current = current[part];
  }

  return current !== undefined ? current : defaultValue;
}

// Attach properties to config function so both `config.app.port` and `config('app.port')` work seamlessly!
Object.assign(config, appConfigInstance);

export function getExecEnv(): NodeJS.ProcessEnv {
  const nodeBin = path.dirname(process.execPath);
  return {
    ...process.env,
    PATH: `${nodeBin}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${process.env.PATH || ''}`,
  };
}

export { APP_CONFIG, loadConfig };
export type { AppConfig };
