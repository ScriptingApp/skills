/**
 * backend.ts — thin bridge to the vendored tg-hub Python backend.
 *
 * `Python` and `Script` are globals in the Scripting runtime (see the
 * "global APIs must not be imported" note); access them off `globalThis`
 * so this module also stays safe in a plain preview where they are absent.
 */

export type TgResult = {
  ok: boolean
  error?: string
  etype?: string
  raw?: string
  [key: string]: any
}

const SENTINEL = "@@TG@@"

declare const __dirname: string | undefined

function backendRoot(): string {
  // Prefer node `__dirname`: backend.ts lives in <skill>/scripts/, the Python
  // backend in <skill>/scripts/backend/, so `${__dirname}/backend` is exact and
  // robust regardless of where the skill is installed.
  if (typeof __dirname === "string" && __dirname) {
    return `${__dirname}/backend`
  }
  // Fallback: skills live under iCloud Documents (not the app-sandbox
  // documentsDirectory, and Script.directory is empty inside a card).
  const fm = (globalThis as any).FileManager
  let docs = ""
  try {
    docs = fm?.iCloudDocumentsDirectory ?? ""
  } catch {
    docs = ""
  }
  if (!docs) docs = fm?.documentsDirectory ?? ""
  const base = docs.endsWith("/") ? docs : docs + "/"
  return `${base}scripting-skills/tg-hub/scripts/backend`
}

export function pythonAvailable(): boolean {
  const P = (globalThis as any).Python
  return !!(P && typeof P.run === "function")
}

async function runPython(code: string): Promise<any> {
  const P = (globalThis as any).Python
  if (!P || typeof P.run !== "function") {
    throw new Error("Python runtime unavailable")
  }
  return P.run(code)
}

/** Execute one tg-hub command and return its sentinel JSON result. */
export async function dispatch(cmd: string, args: Record<string, any> = {}): Promise<TgResult> {
  const root = backendRoot()
  const code = [
    "import sys, os, traceback",
    `root = ${JSON.stringify(root)}`,
    "for _p in (root, os.path.join(root, 'vendor')):",
    "    if _p not in sys.path:",
    "        sys.path.insert(0, _p)",
    "try:",
    "    import vendor_bootstrap",
    "    import tg_api",
    `    tg_api.dispatch(${JSON.stringify(cmd)}, ${JSON.stringify(JSON.stringify(args))})`,
    "except BaseException:",
    "    traceback.print_exc()",
  ].join("\n")

  const r = await runPython(code)
  const output: string = r?.output ?? ""
  const lines = output.split("\n")
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    const idx = line.indexOf(SENTINEL)
    if (idx >= 0) {
      const raw = line.slice(idx + SENTINEL.length).trim()
      try {
        return JSON.parse(raw) as TgResult
      } catch {
        return { ok: false, error: "unparseable response", raw }
      }
    }
  }
  return { ok: false, error: "no response", raw: output, root }
}

// Login-flow commands
export const tgStatus = () => dispatch("status", { local: true })
export const tgSetApi = (apiId: string, apiHash: string) =>
  dispatch("set_api", { api_id: apiId, api_hash: apiHash })
export const tgSendCode = (phone: string) => dispatch("send_code", { phone })
export const tgSignIn = (code: string) => dispatch("sign_in", { code })
export const tgPassword = (password: string) => dispatch("password", { password })
