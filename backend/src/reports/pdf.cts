import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ServiceUnavailableException } from '@nestjs/common';

const root = resolve(__dirname, '../..');
const local = resolve(root, '.local/aar-python', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const python = existsSync(local) ? local : process.platform === 'win32' ? 'python' : 'python3';
let rendering = 0;

export async function renderPdf(revision: unknown): Promise<Buffer> {
  if (rendering >= 3) throw new ServiceUnavailableException();
  rendering++;
  try {
    return await new Promise<Buffer>((accept, reject) => {
      const child = spawn(python, ['-I', resolve(root, 'scripts/aar_pdf.py')], {
        stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, timeout: 45000,
        env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP,
          TMP: process.env.TMP, WINDIR: process.env.WINDIR },
      });
      const buffers: Buffer[] = [];
      let size = 0;
      const fail = () => reject(new ServiceUnavailableException());
      child.once('error', fail);
      child.stdin.on('error', fail);
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 32 * 1024 * 1024) child.kill();
        else buffers.push(chunk);
      });
      child.once('close', code => {
        if (code || code === null || !buffers[0]?.toString('ascii', 0, 5).startsWith('%PDF-')) return fail();
        accept(Buffer.concat(buffers));
      });
      child.stdin.end(JSON.stringify(revision), 'utf8');
    });
  } finally {
    rendering--;
  }
}
