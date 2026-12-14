import { cp, mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { constants } from "node:fs";
import ignore from "ignore";

const build = "dist";
const output = ".cloudflare/zfb-public";
const staging = output + ".next";

const manifestFile = ".zfb-cloudflare-modules.json";
const { modules } = JSON.parse(await readFile(join(build, manifestFile), "utf8"));
if (!modules || !Object.hasOwn(modules, "_worker.js")) {
  throw new Error("Expected a ZFB Cloudflare module manifest");
}
const privateFiles = new Set([manifestFile, ".assetsignore", ...Object.keys(modules)]);
const exclusions = ignore().add(await readFile(join(build, ".assetsignore"), "utf8"));
const excluded = (name, dirent) => privateFiles.has(name)
  || exclusions.ignores(dirent.isDirectory() ? name + "/" : name);

async function copyDirectory(path = "") {
  for (const entry of await readdir(join(build, path), { withFileTypes: true })) {
    const relative = path ? path + "/" + entry.name : entry.name;
    if (excluded(relative, entry)) continue;
    const target = join(staging, relative);
    if (entry.isDirectory()) {
      await mkdir(target);
      await copyDirectory(relative);
    } else if (entry.isFile()) {
      await cp(join(build, relative), target, { mode: constants.COPYFILE_EXCL });
    } else {
      throw new Error("Unexpected entry in the built site: " + relative);
    }
  }
}

await mkdir(".cloudflare", { recursive: true });
await mkdir(staging);
try {
  await copyDirectory();
  await rm(output, { recursive: true, force: true });
  await rename(staging, output);
} finally {
  await rm(staging, { recursive: true, force: true });
}
