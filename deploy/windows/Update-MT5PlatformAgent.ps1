<#
.SYNOPSIS
  MT5 Platform Agent — update / rollback helper.

.DESCRIPTION
  Stop the agent service, back up the data directory, install a new agent
  release, re-initialize + re-enroll, then start and verify.

.PARAMETER GatewayUrl
  Gateway WebSocket URL. Default: ws://127.0.0.1:4001

.PARAMETER AppUrl
  Web app public URL. Default: http://localhost:3000

.PARAMETER DataDir
  Agent data directory. Default: C:\ProgramData\MT5PlatformAgent

.PARAMETER LocalPort
  Local EA IPC port. Default: 47831

.PARAMETER EnrollmentToken
  Fresh one-time enrollment token (issued from the web app).

.PARAMETER AgentVersion
  Target agent version.

.PARAMETER ReleaseAssetUrl
  Release asset URL for the target version.

.PARAMETER BackupDir
  Backup directory. Default: $env:ProgramData\MT5PlatformAgent\backup

.EXAMPLE
  .\Update-MT5PlatformAgent.ps1 -EnrollmentToken <token> -AgentVersion 1.1.0

.NOTES
  Requires an elevated PowerShell session (Administrator).
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $false)]
  [string]$GatewayUrl = "ws://127.0.0.1:4001",

  [Parameter(Mandatory = $false)]
  [string]$AppUrl = "http://localhost:3000",

  [Parameter(Mandatory = $false)]
  [string]$DataDir = "C:\ProgramData\MT5PlatformAgent",

  [Parameter(Mandatory = $false)]
  [int]$LocalPort = 47831,

  [Parameter(Mandatory = $true)]
  [string]$EnrollmentToken,

  [Parameter(Mandatory = $false)]
  [string]$AgentVersion = "1.0.0",

  [Parameter(Mandatory = $false)]
  [string]$ReleaseAssetUrl,

  [Parameter(Mandatory = $false)]
  [string]$BackupDir
)

$ErrorActionPreference = "Stop"
$serviceName = "MT5PlatformAgent"

function Assert-Windows {
  if (-not [System.Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([System.Runtime.InteropServices.OSPlatform]::Windows)) {
    throw "This script only supports Windows."
  }
}

function Assert-Administrator {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Administrator rights are required. Re-run PowerShell as Administrator."
  }
}

function Stop-ServiceState {
  sc.exe stop $serviceName | Out-Null
}

function Start-ServiceState {
  sc.exe start $serviceName | Out-Null
}

function Test-HttpOk {
  param([string]$Url)
  try {
    $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 10
    return ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300)
  } catch {
    return $false
  }
}

function Invoke-Agent {
  param([string[]]$Arguments)
  $node = "C:\Program Files\nodejs\node.exe"
  $scriptPath = "C:\Program Files\MT5Platform\agent\dist\index.js"
  $argList = @($scriptPath) + $Arguments
  $output = & $node @argList 2>&1
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) { throw "Agent command failed ($exitCode): $($output -join ' ')" }
  return ($output -join " ")
}

Write-Host "=== MT5 Platform Agent Updater ==="
Assert-Windows
Assert-Administrator

if (-not $BackupDir) { $BackupDir = Join-Path $DataDir "backup" }
Stop-ServiceState

if (-not (Test-Path $BackupDir)) { New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null }
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
Copy-Item -Path (Join-Path $DataDir "agent.config.json") -Destination (Join-Path $BackupDir "agent.config.$timestamp.json") -Force

Write-Host "Installing Agent version $AgentVersion..."
# Reuse the install logic pieces: download release and extract.
if (-not $ReleaseAssetUrl) { $ReleaseAssetUrl = "https://github.com/mt5-platform/mt5-bot-platform/releases/download/v$AgentVersion/mt5-agent-v$AgentVersion-win-x64.zip" }
$tempZip = Join-Path ([System.IO.Path]::GetTempPath()) "mt5-agent-update-$AgentVersion.zip"
Invoke-WebRequest -Uri $ReleaseAssetUrl -OutFile $tempZip -UseBasicParsing
New-Item -ItemType Directory -Path "C:\Program Files\MT5Platform\agent" -Force | Out-Null
Expand-Archive -Path $tempZip -DestinationPath "C:\Program Files\MT5Platform\agent" -Force

Invoke-Agent @("init", "--gateway", $GatewayUrl, "--app", $AppUrl, "--data-dir", $DataDir) | Out-Null
Invoke-Agent @("enroll", "--token", $EnrollmentToken, "--app", $AppUrl, "--data-dir", $DataDir) | Out-Null

Start-ServiceState

Write-Host "Waiting for agent local IPC on 127.0.0.1:$LocalPort..."
$healthy = $false
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 2
  if (Test-HttpOk "http://127.0.0.1:$LocalPort/health") { $healthy = $true; break }
}
if (-not $healthy) { throw "Agent local IPC did not become healthy at http://127.0.0.1:$LocalPort/health" }

Write-Host "=== Update completed successfully ==="
Write-Host "Backup: $BackupDir"
Write-Host "Rollback: .\Uninstall-MT5PlatformAgent.ps1 -KeepData"
