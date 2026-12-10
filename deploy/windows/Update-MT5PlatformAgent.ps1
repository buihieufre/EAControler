<#
.SYNOPSIS
  MT5 Platform Agent — update / rollback helper.

.DESCRIPTION
  Stop the agent service, back up the data directory, install a new agent
  release, then start and verify. Existing enrollment and local IPC token are
  preserved: init/enroll only run when the data directory has no credentials
  yet (first install or recovery after -KeepData uninstall).

.PARAMETER GatewayUrl
  Gateway WebSocket URL. Default: ws://127.0.0.1:4001

.PARAMETER AppUrl
  Web app public URL. Default: http://localhost:3000

.PARAMETER DataDir
  Agent data directory. Default: C:\ProgramData\MT5PlatformAgent

.PARAMETER LocalPort
  Local EA IPC port. Default: 47831

.PARAMETER EnrollmentToken
  One-time enrollment token, only needed when the agent has no stored credentials yet.

.PARAMETER AgentVersion
  Target agent version.

.PARAMETER ReleaseAssetUrl
  Release asset URL (or a local zip path already copied to the VPS).

.PARAMETER BackupDir
  Backup directory. Default: $env:ProgramData\MT5PlatformAgent\backup

.EXAMPLE
  .\Update-MT5PlatformAgent.ps1 -AgentVersion 1.0.1 -ReleaseAssetUrl C:\Temp\mt5-agent-v1.0.1-win-x64.zip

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

  [Parameter(Mandatory = $false)]
  [string]$EnrollmentToken,

  [Parameter(Mandatory = $false)]
  [string]$AgentVersion = "1.0.1",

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
$configFile = Join-Path $DataDir "agent.config.json"
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
if (Test-Path -LiteralPath $configFile) {
  Copy-Item -Path $configFile -Destination (Join-Path $BackupDir "agent.config.$timestamp.json") -Force
}

Write-Host "Installing Agent version $AgentVersion..."
if (-not $ReleaseAssetUrl) { $ReleaseAssetUrl = "https://github.com/buihieufre/EAControler/releases/download/v$AgentVersion/mt5-agent-v$AgentVersion-win-x64.zip" }
$tempZip = Join-Path ([System.IO.Path]::GetTempPath()) "mt5-agent-update-$AgentVersion.zip"
if (Test-Path -LiteralPath $ReleaseAssetUrl) {
  Write-Host "Using local agent package: $ReleaseAssetUrl"
  Copy-Item -LiteralPath $ReleaseAssetUrl -Destination $tempZip -Force
} else {
  Invoke-WebRequest -Uri $ReleaseAssetUrl -OutFile $tempZip -UseBasicParsing
}
New-Item -ItemType Directory -Path "C:\Program Files\MT5Platform\agent" -Force | Out-Null
Expand-Archive -Path $tempZip -DestinationPath "C:\Program Files\MT5Platform\agent" -Force

$enrolled = $false
if (Test-Path -LiteralPath $configFile) {
  try {
    $existing = Get-Content -Raw -LiteralPath $configFile | ConvertFrom-Json
    $enrolled = [bool]$existing.agentId -and [bool]$existing.agentTokenProtected
  } catch { $enrolled = $false }
}
if ($enrolled) {
  Write-Host "Keeping existing enrollment and local IPC token."
} else {
  if (-not $EnrollmentToken) { throw "This agent has no stored credentials. Pass -EnrollmentToken from the web UI." }
  Invoke-Agent @("init", "--gateway", $GatewayUrl, "--app", $AppUrl, "--data-dir", $DataDir) | Out-Null
  Invoke-Agent @("enroll", "--token", $EnrollmentToken, "--app", $AppUrl, "--data-dir", $DataDir) | Out-Null
}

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
