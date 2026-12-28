// Reads a ZIP file with nothing but Node. Used for skills from claude.ai and from GitHub.
import { inflateRawSync } from 'node:zlib';
import { need } from './track.js';

// Gives { files: [{ path, size, run, data() }], note }. Paths that could leave the folder are refused.
export function readZip(buf, most = 2e7) {
  let end = buf.length - 22;
  while (end >= 0 && end > buf.length - 65_600 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  need(end >= 0 && buf.readUInt32LE(end) === 0x06054b50, 'That is not a ZIP file.');
  const count = buf.readUInt16LE(end + 10), files = [];
  need(count < 65_535, 'That ZIP file has too many files.');
  try {
    for (let i = 0, at = buf.readUInt32LE(end + 16); i < count; i++) {
      need(buf.readUInt32LE(at) === 0x02014b50, 'That ZIP file is damaged.');
      const [method, packed, size, name, extra, note] = [buf.readUInt16LE(at + 10), buf.readUInt32LE(at + 20), buf.readUInt32LE(at + 24), buf.readUInt16LE(at + 28), buf.readUInt16LE(at + 30), buf.readUInt16LE(at + 32)];
      const path = buf.toString('utf8', at + 46, at + 46 + name), local = buf.readUInt32LE(at + 42), mode = buf.readUInt32LE(at + 38) >>> 16;
      at += 46 + name + extra + note;
      if (path.endsWith('/') || (mode & 0o170000) === 0o120000) continue; // folders come with their files, and links are left out
      need(!/[\\:\0-\x1f]/.test(path) && !path.startsWith('/') && !path.split('/').includes('..'), 'That ZIP file has a file name that is not allowed.');
      files.push({ path, size, run: !!(mode & 0o111), data: () => {
        need([0, 8].includes(method) && size <= most, `${path} cannot be read.`);
        const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28), raw = buf.subarray(start, start + packed);
        try { return method ? inflateRawSync(raw, { maxOutputLength: Math.max(1, size) }) : raw; } catch { return need(false, 'That ZIP file is damaged.'); }
      } });
    }
  } catch (e) { need(!(e instanceof RangeError), 'That ZIP file is damaged.'); throw e; }
  return { files, note: buf.toString('utf8', end + 22, end + 22 + buf.readUInt16LE(end + 20)) };
}
