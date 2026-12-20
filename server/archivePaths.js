import { lstat, realpath, readdir, rename, mkdir } from "node:fs/promises";
import path from "node:path";

export const pathLimit = 240;
const forbidden = /[<>:"/\\|?*\p{Cc}]/u;
const reserved = /^(?:CON|PRN|AUX|NUL|CLOCK\$|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³])$/i;
export const fold = name => name.normalize("NFC").toUpperCase();
export const validName = name => typeof name === "string" && name.length > 0 && !name.startsWith(".") &&
  !forbidden.test(name) && !/[. ]$/.test(name) && !reserved.test(name.split(".")[0].trimEnd());

export function archiveName(title, limit) {
  const clean = title.normalize("NFC").replace(/[<>:"/\\|?*#%\p{Cc}]/gu, "-").trim().replace(/^\.+|[. ]+$/g, "");
  let shortened = "", bytes = 0;
  for (const char of clean) {
    bytes += Buffer.byteLength(char);
    if (shortened.length + char.length > limit || bytes > 240) break;
    shortened += char;
  }
  let name = shortened.replace(/[. ]+$/, "") || "Export";
  if (!validName(name)) name = "_" + name.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "").replace(/[. ]+$/, "");
  return name;
}

export async function inspect(filename) {
  try { return await lstat(filename); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}

const samePath = (a, b) => process.platform === "win32" ? a.toUpperCase() === b.toUpperCase() : a === b;

export async function checkDirectory(dir) {
  const up = path.dirname(dir);
  if (up !== dir) await checkDirectory(up);
  const info = await inspect(dir);
  if (!info?.isDirectory() || info.isSymbolicLink() || !samePath(await realpath(dir), dir)) {
    throw new Error("Archive directories must exist and cannot use symbolic links, junctions or path aliases.");
  }
}

export async function checkedFile(filename) {
  await checkDirectory(path.dirname(filename));
  const info = await inspect(filename);
  if (!info?.isFile() || info.isSymbolicLink() || info.nlink !== 1 || !samePath(await realpath(filename), filename)) {
    throw new Error("Archive files must be regular files without links.");
  }
  return info;
}

export function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep));
}

export function checkLength(filename) {
  if (filename.length > pathLimit) throw new Error("Archive path is too long. Choose an archive folder with a shorter path.");
}

async function ensureFree(target) {
  checkLength(target);
  await checkDirectory(path.dirname(target));
  const names = await readdir(path.dirname(target));
  if (names.some(name => fold(name) === fold(path.basename(target)))) throw new Error("An archive destination is already occupied.");
}

export async function createDirectory(target) {
  await ensureFree(target);
  await mkdir(target, { mode: 0o700 });
}

export async function moveEntry(from, to) {
  await ensureFree(to);
  await checkDirectory(path.dirname(from));
  const info = await inspect(from);
  if (info?.isDirectory()) await checkDirectory(from);
  else await checkedFile(from);
  await rename(from, to);
}

export async function availableName(parent, title, limit, own) {
  const taken = new Set(parent ? (await readdir(parent)).filter(name => name !== own).map(fold) : []);
  for (let n = 1; n <= 999; n++) {
    const suffix = n === 1 ? "" : " (" + n + ")";
    const name = archiveName(title, limit - suffix.length) + suffix;
    if (!taken.has(fold(name))) return name;
  }
  throw new Error("No free archive name.");
}
