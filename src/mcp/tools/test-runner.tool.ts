import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as path from 'node:path';
import { getExecEnv } from '../../config/index.js';
import { assertPathInsideDir } from './safety.util.js';

const execFileAsync = promisify(execFile);

export interface TestRunResult {
  passed: boolean;
  output: string;
  durationMs: number;
}

export async function runExtractorTest(
  targetRepoPath: string,
  specPath: string,
): Promise<TestRunResult> {
  const startTime = Date.now();
  const extractorsDir = path.resolve(targetRepoPath, 'apps/extension/src/content/extractors');
  const safeSpecPath = assertPathInsideDir(specPath, extractorsDir);
  if (!safeSpecPath.endsWith('.extractor.spec.ts')) {
    throw new Error(`Invalid extractor spec filename "${specPath}"`);
  }

  const relativeSpecPath = path.relative(path.join(targetRepoPath, 'apps/extension'), safeSpecPath);
  const env = getExecEnv();

  try {
    const { stdout, stderr } = await execFileAsync(
      'pnpm',
      ['--filter', '@next-opportunity/extension', 'exec', 'vitest', 'run', relativeSpecPath],
      {
        cwd: targetRepoPath,
        env,
        timeout: 30000,
      },
    );

    const output = (stdout + '\n' + stderr).trim();
    const passed =
      !output.includes('FAIL') && (output.includes('passed') || output.includes('✓'));

    return {
      passed,
      output,
      durationMs: Date.now() - startTime,
    };
  } catch (err: any) {
    const output = (err.stdout || '') + '\n' + (err.stderr || '') + '\n' + (err.message || '');
    return {
      passed: false,
      output: output.trim(),
      durationMs: Date.now() - startTime,
    };
  }
}
