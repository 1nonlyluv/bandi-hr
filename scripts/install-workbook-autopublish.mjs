import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const runtime = path.join(os.homedir(), "Library", "Application Support", "BandiHR", "AutoPublish");
const label = "com.bandi.hr.autopublish";
const domain = `gui/${process.getuid()}`;
const plist = path.join(os.homedir(), "Library", "LaunchAgents", `${label}.plist`);
const log = path.join(runtime, "sync.log");
const run = (...args) => execFileSync("/bin/launchctl", args, { cwd: os.homedir(), stdio: "inherit" });
const mode = process.argv[2] ?? "status";

if (mode === "status") {
  try { run("print", `${domain}/${label}`); } catch {}
  try { console.log(await fs.readFile(path.join(runtime, "status.json"), "utf8")); }
  catch { console.log("No sync status recorded yet."); }
  console.log(`Log: ${log}`);
} else if (mode === "uninstall") {
  try { run("bootout", `${domain}/${label}`); } catch {}
  await fs.rm(plist, { force: true });
} else {
  console.error("Cloud workbook publishing has ended. Upload new workbooks in the web app.");
  console.error("Use status or uninstall to manage an existing LaunchAgent.");
  process.exitCode = 1;
}
