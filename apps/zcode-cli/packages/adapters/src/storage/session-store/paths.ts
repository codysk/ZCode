import { resolveUserDataHome } from "@zcode/shared/user-data-home";
import { join } from "node:path";

export function getDefaultSessionDbPath(): string {
  // 修复原因：原实现硬编码系统家目录，无视 ZCODE_USER_HOME 隔离契约（dev 与本 fork 打包版的数据根），
  // 会读写原版 ~/.zcode。经统一入口 resolveUserDataHome 解析，与 App 侧同源。
  return join(resolveUserDataHome(), ".zcode", "cli", "db", "db.sqlite");
}
