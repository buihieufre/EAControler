# Windows Agent Deployment (VPS)

Reference for installing the MT5 Platform Bridge Agent as a Windows service.

## Automatic installer

PowerShell-based automatic installer (requires elevated PowerShell):

```powershell
.\deploy\windows\Install-MT5PlatformAgent.ps1 `
  -GatewayUrl "ws://103.180.135.138:4001" `
  -AppUrl "https://mt5.example.com" `
  -EnrollmentToken "<token-from-web-ui>" `
  -AgentVersion "1.0.0"
```

Installer steps:

1. Checks Windows and Administrator rights.
2. Checks/installs Node.js if needed.
3. Downloads the Agent release (exact version).
4. Registers the VPS/agent with the platform (enrollment).
5. Installs the Windows Service (sc.exe).
6. Sets up secure local IPC credential (random local token; agent token DPAPI protected).
7. Starts the service and verifies local IPC health (`http://127.0.0.1:47831/health`).

Update / rollback:

```powershell
.\deploy\windows\Update-MT5PlatformAgent.ps1 -EnrollmentToken <token> -AgentVersion 1.1.0
.\deploy\windows\Uninstall-MT5PlatformAgent.ps1 -KeepData
```

Manual steps (see `docs/AGENT.md` and `docs/VPS_SETUP.md`): WinSW service, `mt5-agent init`,
`mt5-agent enroll`, EA input configuration.

## Prerequisites

- Windows Server 2022 (or Windows 10/11) with MetaTrader 5 terminal installed.
- Network access from VPS to the gateway (`GATEWAY_URL`).
- MT5 terminal path accessible (default scan: Program Files / user data dir).

## Steps

1. Build agent binaries:

   ```bash
   pnpm --filter @mt5/agent build
   ```

2. Copy `apps/agent/dist` to the VPS, e.g. `C:\Program Files\MT5Platform\agent`.

3. Install WinSW service (see `winsw.conf`) using WinSW (`.exe` wrapper) or
   sc.exe. Service command: `run`.

4. Initialize agent config:

   ```bash
   mt5-agent init --gateway http://<gateway-host>:4001 \
     --app https://<web-host> \
     --data-dir C:\ProgramData\MT5PlatformAgent \
     --local-port 47831
   ```

5. Enroll:

   ```bash
   mt5-agent enroll --token <enrollment-token> --app https://<web-host> \
     --data-dir C:\ProgramData\MT5PlatformAgent
   ```

6. Set EA init-only inputs on the MT5 terminal:

   - `AgentBaseUrl` = `http://127.0.0.1:47831`
   - `LocalToken` = agent local token
   - `BotKey` = bot key from web UI
   - `TerminalKey` = terminal key
   - `MagicNumber` = bot magic
   - `EaInstanceSuffix`, `SymbolOverride`, `HeartbeatSeconds`, `DebugLogging` as needed.

7. Start service and verify:

   ```bash
   sc query mt5platform.agent
   mt5-agent status
   ```

## Security notes

- Local IPC binds `127.0.0.1` only; token required.
- Credentials stored via Windows DPAPI.
- Service runs under a dedicated low-privilege Windows account.
