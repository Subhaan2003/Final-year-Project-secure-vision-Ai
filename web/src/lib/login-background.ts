import { existsSync } from "node:fs";
import path from "node:path";

/**
 * The login background picture. To change it, replace this ONE file
 * (web/public/images/login-background.jpg, same name); no code change.
 */
export const LOGIN_BACKGROUND = "/images/login-background.jpg";

/**
 * Server only: true when the picture file exists. If it is missing, the login
 * page uses the normal background (and the browser never requests the file).
 */
export function loginBackgroundExists(publicDir: string = path.join(process.cwd(), "public")): boolean {
  try {
    return existsSync(path.join(publicDir, LOGIN_BACKGROUND));
  } catch {
    return false;
  }
}
