import { exec } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';

const execAsync = promisify(exec);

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
  const relativeSpecPath = path.relative(
    path.join(targetRepoPath, 'apps/extension'),
    specPath,
  );

  const env = {
    ...process.env,
    PATH: `${process.env.HOME}/.nvm/versions/node/v24.22.2/bin:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}`,
  };

  try {
    const command = `pnpm --filter @next-opportunity/extension exec vitest run ${relativeSpecPath}`;
    const { stdout, stderr } = await execAsync(command, {
      cwd: targetRepoPath,
      env,
      timeout: 30000,
    });

    const output = (stdout + '\n' + stderr).trim();
    const passed =
      !output.includes('FAIL') &&
      (output.includes('passed') || output.includes('✓'));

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
