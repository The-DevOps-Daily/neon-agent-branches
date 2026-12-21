import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

// .state/state.json holds the project id and connection strings (with passwords).
// It is gitignored and never copied into results.
const P = ".state/state.json";
export const readState = () => (existsSync(P) ? JSON.parse(readFileSync(P, "utf8")) : {});
export function writeState(s) {
  mkdirSync(".state", { recursive: true });
  writeFileSync(P, JSON.stringify(s, null, 2), { mode: 0o600 });
}
