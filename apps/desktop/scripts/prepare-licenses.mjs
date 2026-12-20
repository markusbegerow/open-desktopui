import {
  mkdirSync,
  copyFileSync,
  existsSync,
  writeFileSync
} from "node:fs";

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDir, "../../..");
const licenseDir = resolve(
  root,
  "apps/desktop/src-tauri/licenses"
);

mkdirSync(licenseDir, { recursive: true });

// Project license
copyFileSync(
  resolve(root, "LICENSE"),
  resolve(licenseDir, "MBSL-1.0.txt")
);

// Third-party notices
copyFileSync(
  resolve(root, "THIRD_PARTY_NOTICES"),
  resolve(licenseDir, "THIRD_PARTY_NOTICES.txt")
);

// Optional local oikb checkout
const oikbDir = resolve(root, "oikb-main");
const oikbLicense = resolve(oikbDir, "LICENSE");

if (existsSync(oikbDir)) {
  copyFileSync(
    oikbLicense,
    resolve(licenseDir, "oikb-MIT.txt")
  );

  if (existsSync(resolve(oikbDir, ".git"))) {
    const revision = execFileSync(
      "git",
      ["-C", oikbDir, "rev-parse", "HEAD"],
      { encoding: "utf8" }
    ).trim();

    writeFileSync(
      resolve(licenseDir, "oikb-source-revision.txt"),
      revision + "\n"
    );
  }
}

console.log("Distribution license files prepared.");
