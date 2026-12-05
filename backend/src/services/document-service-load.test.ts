import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('document service module load', () => {
  it('imports under node ESM without the pdf-parse debug fixture crash', () => {
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--input-type=module',
        '-e',
        `
          process.env.SUPABASE_URL ||= 'https://example.supabase.co';
          process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-service-role';
          process.env.SUPABASE_ANON_KEY ||= 'test-anon-key';
          process.env.NODE_ENV = 'test';
          await import('./src/services/document.service.ts');
          console.log('loaded');
        `,
      ],
      {
        cwd: backendRoot,
        encoding: 'utf8',
        env: { ...process.env, NODE_ENV: 'test' },
      }
    );

    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(result.stdout).toContain('loaded');
    expect(`${result.stdout}\n${result.stderr}`).not.toContain('05-versions-space.pdf');
  });
});
