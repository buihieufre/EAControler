import { spawn } from "node:child_process";

// Machine-scope DPAPI (ProtectedData + LocalMachine), NOT CurrentUser:
// enrollment runs as the interactive Administrator, but the agent runs as a
// Windows service under LocalSystem, which cannot decrypt blobs protected
// for another user's profile. Machine scope still binds the secret to this
// VPS while allowing any local service account to unprotect it.
const PROTECT_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  "Add-Type -AssemblyName System.Security",
  "$plain=[Console]::In.ReadToEnd()",
  "$bytes=[Text.Encoding]::UTF8.GetBytes($plain)",
  "$prot=[System.Security.Cryptography.ProtectedData]::Protect($bytes,$null,[System.Security.Cryptography.DataProtectionScope]::LocalMachine)",
  "[Convert]::ToBase64String($prot)",
].join("; ");

const UNPROTECT_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  "Add-Type -AssemblyName System.Security",
  "$cipher=[Console]::In.ReadToEnd().Trim()",
  "$raw=[Convert]::FromBase64String($cipher)",
  "$bytes=[System.Security.Cryptography.ProtectedData]::Unprotect($raw,$null,[System.Security.Cryptography.DataProtectionScope]::LocalMachine)",
  "[Text.Encoding]::UTF8.GetString($bytes)",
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
 * Encrypts a secret with Windows DPAPI at machine scope, so the Windows
 * service (LocalSystem) can unprotect a token that enrollment (running as
 * the interactive Administrator) protected.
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
