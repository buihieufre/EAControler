import { spawn } from "node:child_process";

const PROTECT_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  "$plain=[Console]::In.ReadToEnd()",
  "$secure=ConvertTo-SecureString -String $plain -AsPlainText -Force",
  "ConvertFrom-SecureString -SecureString $secure",
].join("; ");

const UNPROTECT_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  "$cipher=[Console]::In.ReadToEnd().Trim()",
  "$secure=ConvertTo-SecureString -String $cipher",
  "$bstr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)",
  "try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }",
].join("; ");

function assertWindows(): void {
  if (process.platform !== "win32") {
    throw new Error(
      "DPAPI is only available on Windows. Run the agent on the Windows VPS or use AGENT_ALLOW_PLAINTEXT_TOKEN=1 for local development only.",
    );
  }
}

async function runPowerShell(script: string, input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
    );

    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("DPAPI operation timed out"));
    }, 20_000);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`DPAPI operation failed: ${error.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(
          new Error(`DPAPI operation failed (exit ${code ?? "unknown"}): ${stderr.trim()}`),
        );
      }
    });

    child.stdin.end(input, "utf8");
  });
}

/**
 * Encrypts a secret with Windows DPAPI under the current user profile.
 * The enrollment command must be run under the same account that runs the
 * Windows service (see docs/AGENT.md).
 */
export async function protectSecret(plaintext: string): Promise<string> {
  assertWindows();
  const cipher = await runPowerShell(PROTECT_SCRIPT, plaintext);
  if (!cipher) throw new Error("DPAPI returned an empty protected value");
  return cipher;
}

export async function unprotectSecret(ciphertext: string): Promise<string> {
  assertWindows();
  const plaintext = await runPowerShell(UNPROTECT_SCRIPT, ciphertext);
  if (!plaintext) throw new Error("DPAPI returned an empty plaintext value");
  return plaintext;
}
