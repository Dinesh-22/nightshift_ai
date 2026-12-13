import {
  constants,
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  statfsSync,
} from "node:fs";
import { isAbsolute, join, normalize, parse, sep } from "node:path";

const localFs = new Set([
  0xef53, 0x58465342, 0x9123683e, 0x794c7630, 0x01021994, 0x2fc12fc1,
]);

function lstatIfPresent(path: string) {
  try {
    return lstatSync(path, { throwIfNoEntry: false });
  } catch {
    throw new Error("STATE_DIRECTORY_UNAVAILABLE");
  }
}

export function privateDatabasePath(
  directory: string,
  filename = "nightshift.sqlite",
): string {
  const uid = process.getuid?.();
  if (
    uid === undefined ||
    !isAbsolute(directory) ||
    directory !== normalize(directory) ||
    directory === parse(directory).root
  )
    throw new Error("STATE_DIRECTORY_INVALID");
  const atoms = directory.split(sep).filter(Boolean);
  let path = parse(directory).root;
  for (const [index, atom] of atoms.entries()) {
    path = join(path, atom);
    if (!lstatIfPresent(path)) {
      try {
        mkdirSync(path, { mode: 0o700 });
      } catch {
        if (!lstatIfPresent(path))
          throw new Error("STATE_DIRECTORY_UNAVAILABLE");
      }
    }
    const stats = lstatIfPresent(path);
    const leaf = index === atoms.length - 1;
    const stickyRoot = stats?.uid === 0 && (stats.mode & 0o1000) !== 0;
    if (
      !stats?.isDirectory() ||
      (stats.uid !== uid && stats.uid !== 0) ||
      (!stickyRoot && (stats.mode & 0o022) !== 0) ||
      (leaf && (stats.uid !== uid || (stats.mode & 0o077) !== 0))
    ) {
      throw new Error("STATE_DIRECTORY_UNSAFE");
    }
  }
  if (!localFs.has(statfsSync(directory).type))
    throw new Error("STATE_FILESYSTEM_UNSUPPORTED");
  const file = join(directory, filename);
  if (!lstatIfPresent(file)) {
    try {
      closeSync(
        openSync(
          file,
          constants.O_WRONLY |
            constants.O_CREAT |
            constants.O_EXCL |
            constants.O_NOFOLLOW,
          0o600,
        ),
      );
    } catch {
      if (!lstatIfPresent(file)) throw new Error("STATE_FILE_UNAVAILABLE");
    }
  }
  for (const path of [file, file + "-wal", file + "-shm"]) {
    const candidate = lstatIfPresent(path);
    if (!candidate && path !== file) continue;
    if (
      !candidate?.isFile() ||
      candidate.uid !== uid ||
      candidate.nlink !== 1 ||
      (candidate.mode & 0o077) !== 0
    )
      throw new Error("STATE_FILE_UNSAFE");
  }
  return file;
}
