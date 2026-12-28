// Finds a command line program. Returns [file, ...first arguments], or null when it is not installed.
import fs from 'node:fs';
import path from 'node:path';

export function find(cmd, dirs, windows = process.platform === 'win32') {
  for (const dir of dirs.filter(Boolean)) {
    for (const ext of windows ? ['.exe', '.cmd'] : ['']) {
      const file = path.join(dir, cmd + ext);
      try {
        fs.accessSync(file, fs.constants.X_OK);
        if (!fs.statSync(file).isFile()) continue;
        if (ext !== '.cmd') return [file];
        // npm installs a .cmd launcher. Running it would let cmd.exe interpret symbols such as & and %
        // in a prompt, so run the program it points to instead.
        const inside = fs.readFileSync(file, 'utf8').match(/"%(?:~dp0|dp0%)\\?([^"%]+\.(exe|[cm]?js))"\s+%\*/i);
        const target = inside && path.join(dir, ...inside[1].split('\\'));
        if (target && fs.existsSync(target)) return inside[2].toLowerCase() === 'exe' ? [target] : [process.execPath, target];
      } catch { /* not here */ }
    }
  }
  return null;
}
