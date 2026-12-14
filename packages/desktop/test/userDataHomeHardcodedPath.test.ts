import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolvePath } from "../../../apps/zcode-cli/packages/adapters/src/config/file-config.adapter.js";
import { resolveDefaultBrowserStatePath } from "../../../apps/zcode-cli/packages/adapters/src/browser/storage-state.js";
import { getDefaultSessionDbPath } from "../../../apps/zcode-cli/packages/adapters/src/storage/session-store/paths.js";

// 守卫 dev / fork 打包版的数据隔离契约（docs/development-mise-runtime.md
// 「用户级 `.zcode` 路径的统一解析规则」）：本机锚定用户主目录的 `.zcode` 路径必须经
// resolveUserDataHome 解析。直接 join(homedir(), ".zcode", ...) 会无视 ZCODE_USER_HOME，
// 把数据写进原版 ~/.zcode，这里从源码层面拦住回退。

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");
const SCAN_ROOTS = [
  "apps/zcode-cli/packages",
  "packages/services/src",
  "packages/desktop/src",
  "packages/server/src",
  "packages/shared/src",
  "packages/zcode-server-cli/src",
];
const EXCLUDED_DIR_NAMES = new Set(["node_modules", "dist", "out", "test", "tests", "__tests__"]);
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$|\.example\.ts$/;

/** 紧跟 homedir() 的字符串参数里出现 .zcode，或下一行紧接的字符串参数以 .zcode 开头。 */
const HARDCODED_USER_ZCODE_PATH =
  /homedir\(\)\s*,\s*(?:\r?\n\s*)?["'`][^"'`\n]*\.zcode(?=[/"'`])/;

/**
 * 有意指向真实系统家目录的位置，豁免时必须写明原因：
 * - restore-legacy-sessions：迁移工具，读取对象就是原版 ~/.zcode 里的旧会话；
 * - desktopDataBaseDirBootstrap：用原版根前缀识别并清洗继承的运行态变量，不读写该目录；
 * - zcode-server-cli：运行在远端主机上，`~/.zcode/server` 属于目标机器。
 */
const INTENTIONAL_REAL_HOME_PATHS = new Set([
  "apps/zcode-cli/packages/restore-legacy-sessions-plugin/skills/restore-legacy-sessions/scripts/restore-conversation.mjs",
  "apps/zcode-cli/packages/restore-legacy-sessions-plugin/skills/restore-legacy-sessions/scripts/scan-legacy-sessions.mjs",
  "packages/desktop/src/main/desktopDataBaseDirBootstrap.ts",
  "packages/zcode-server-cli/src/runtime/paths.ts",
]);

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (EXCLUDED_DIR_NAMES.has(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (SOURCE_FILE.test(entry) && !TEST_FILE.test(entry)) yield path;
  }
}

describe("user-level .zcode paths honor ZCODE_USER_HOME", () => {
  const previous = process.env.ZCODE_USER_HOME;

  afterEach(() => {
    if (previous === undefined) delete process.env.ZCODE_USER_HOME;
    else process.env.ZCODE_USER_HOME = previous;
  });

  it("no source file joins .zcode onto homedir() directly", () => {
    const offenders: string[] = [];
    for (const root of SCAN_ROOTS) {
      for (const file of walk(join(REPO_ROOT, root))) {
        const relativePath = relative(REPO_ROOT, file);
        if (INTENTIONAL_REAL_HOME_PATHS.has(relativePath)) continue;
        if (HARDCODED_USER_ZCODE_PATH.test(readFileSync(file, "utf-8"))) {
          offenders.push(relativePath);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  // 行为验证：设置 ZCODE_USER_HOME 后，原本硬编码系统家目录的入口都落在隔离根下。
  it("resolves CLI default paths under the isolated home", () => {
    const isolated = "/tmp/zcode-user-home-probe";
    process.env.ZCODE_USER_HOME = isolated;

    expect(getDefaultSessionDbPath()).toBe(`${isolated}/.zcode/cli/db/db.sqlite`);
    expect(resolveDefaultBrowserStatePath(process.env, "darwin")).toBe(
      `${isolated}/.zcode/cli/browser-state.json`,
    );
    expect(resolvePath("~/custom/state.json")).toBe(`${isolated}/custom/state.json`);
  });

  // 未设置隔离变量时保持历史语义：跟随 HOME，不改变原版行为。
  it("keeps the HOME-based default when ZCODE_USER_HOME is unset", () => {
    delete process.env.ZCODE_USER_HOME;
    const home = "/tmp/zcode-home-probe";
    const env = { HOME: home, USERPROFILE: home };

    expect(resolveDefaultBrowserStatePath(env, "darwin")).toBe(`${home}/.zcode/cli/browser-state.json`);
  });
});
