<#
.SYNOPSIS
  MT5 Platform Agent — automatic Windows installer.

.DESCRIPTION
  Installs the MT5 Platform Bridge Agent on a Windows VPS:
    1. Checks Windows and Administrator rights.
    2. Checks/installs Node.js if needed.
    3. Downloads the Agent release (exact version).
    4. Registers the VPS/agent with the platform (enrollment).
    5. Installs the Windows Service (sc.exe / WinSW).
    6. Sets up secure local IPC credential (random token + DPAPI protected agent token).
    7. Starts the service and verifies the connection.

.PARAMETER GatewayUrl
  Gateway WebSocket URL the agent should use, e.g. ws://127.0.0.1:4001.

.PARAMETER AppUrl
  Web app public URL used during enrollment, e.g. https://mt5.example.com.

.PARAMETER DataDir
  Agent data directory. Default: C:\ProgramData\MT5PlatformAgent

.PARAMETER LocalPort
  Local EA IPC port. Default: 47831

.PARAMETER EnrollmentToken
  One-time enrollment token issued by the web app (POST /api/v1/vps/{vpsId}/enrollment-token).

.PARAMETER AgentVersion
  Agent version to install. Default: 1.0.0

.PARAMETER ReleaseAssetUrl
  Direct download URL of the agent release asset. Defaults to the GitHub release
  for the given AgentVersion.

.PARAMETER InstallDir
  Agent install directory. Default: C:\Program Files\MT5Platform\agent

.EXAMPLE
  .\Install-MT5PlatformAgent.ps1 -GatewayUrl ws://10.0.0.5:4001 -AppUrl https://mt5.example.com -EnrollmentToken <token>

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
  [string]$InstallDir = "C:\Program Files\MT5Platform\agent",

  [Parameter(Mandatory = $false)]
  [switch]$SkipServiceInstall,

  [Parameter(Mandatory = $false)]
  [switch]$SkipStart
)

$ErrorActionPreference = "Stop"
$serviceName = "MT5PlatformAgent"

function Assert-Windows {
  if (-not [System.Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([System.Runtime.InteropServices.OSPlatform]::Windows)) {
    throw "This installer only supports Windows."
  }
}

function Assert-Administrator {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Administrator rights are required. Re-run PowerShell as Administrator."
  }
}

function Protect-Secret {
  param([string]$Plain)
  $secure = ConvertTo-SecureString -String $Plain -AsPlainText -Force
  return ConvertFrom-SecureString -SecureString $secure
}

function Get-CommandPath {
  param([string]$Name)
  $command = Get-Command $Name -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  return $null
}

function Get-NodeExecutable {
  $node = Get-CommandPath "node.exe"
  if (-not $node) {
    # Look in the default install location.
    $candidate = Join-Path $env:ProgramFiles "nodejs\node.exe"
    if (Test-Path $candidate) { return $candidate }
  }
  if ($node) { return $node }
  return $null
}

function Install-NodeRuntime {
  $node = Get-NodeExecutable
  if ($node) { return $node }
  Write-Host "Node.js not found. Downloading Node.js LTS..."
  $downloadUrl = "https://nodejs.org/dist/v20.18.1/node-v20.18.1-win-x64.zip"
  $tempZip = Join-Path ([System.IO.Path]::GetTempPath()) "mt5-agent-node.zip"
  Invoke-WebRequest -Uri $downloadUrl -OutFile $tempZip -UseBasicParsing
  $extractDir = Join-Path $env:ProgramData "MT5PlatformAgent\node"
  New-Item -ItemType Directory -Path $extractDir -Force | Out-Null
  Expand-Archive -Path $tempZip -DestinationPath $extractDir -Force
  return (Join-Path $extractDir "node.exe")
}

function Install-Agent {
  if (-not $ReleaseAssetUrl) {
    $ReleaseAssetUrl = "https://github.com/buihieufre/EAControler/releases/download/v$AgentVersion/mt5-agent-v$AgentVersion-win-x64.zip"
  }
  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  $tempZip = Join-Path ([System.IO.Path]::GetTempPath()) "mt5-agent-$AgentVersion.zip"
  if (Test-Path -LiteralPath $ReleaseAssetUrl) {
    # Local zip copied to the VPS beforehand (no GitHub Release needed).
    Write-Host "Using local agent package: $ReleaseAssetUrl"
    Copy-Item -LiteralPath $ReleaseAssetUrl -Destination $tempZip -Force
  } else {
    Write-Host "Downloading agent $AgentVersion from $ReleaseAssetUrl"
    Invoke-WebRequest -Uri $ReleaseAssetUrl -OutFile $tempZip -UseBasicParsing
  }
  Expand-Archive -Path $tempZip -DestinationPath $InstallDir -Force
  $scriptPath = Join-Path $InstallDir "dist\index.js"
  if (-not (Test-Path $scriptPath)) { throw "Agent script not found after extraction: $scriptPath" }
  return $scriptPath
}

function Invoke-Agent {
  param([string[]]$Arguments)
  $node = Install-NodeRuntime
  $scriptPath = Join-Path $InstallDir "dist\index.js"
  $argList = @($scriptPath) + $Arguments
  $output = & $node @argList 2>&1
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) { throw "Agent command failed ($exitCode): $($output -join ' ')" }
  return ($output -join " ")
}

function New-LocalToken {
  $bytes = New-Object byte[] 32
  for ($i = 0; $i -lt 32; $i++) { $bytes[$i] = [byte](Get-Random -Maximum 256) }
  return [Convert]::ToBase64String($bytes)
}

function Set-ServiceState {
  param([string]$Action)
  $scAction = $(sc.exe $Action "MT5PlatformAgent" 2>&1)
  if ($LASTEXITCODE -ne 0) { throw "sc.exe $Action failed: $($scAction -join ' ')" }
}

function Get-ServiceStatus {
  $output = sc.exe qstate MT5PlatformAgent 2>&1
  $text = ($output -join " ").Trim()
  return $text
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

function Write-AgentConfig {
  param([string]$GatewayUrlParam, [string]$AppUrlParam, [string]$DataDirParam, [int]$LocalPortParam, [string]$LocalTokenParam, [string]$AgentIdParam, [string]$AgentTokenProtectedParam)

  $config = @{
    gatewayUrl = $GatewayUrlParam
    appUrl = $AppUrlParam
    dataDir = $DataDirParam
    local = @{ port = $LocalPortParam; token = $LocalTokenParam }
    heartbeatIntervalSeconds = 10
    terminalDiscoveryIntervalSeconds = 30
  }
  $configJson = $config | ConvertTo-Json -Depth 5
  $configFile = Join-Path $DataDir "agent.config.json"
  # Write UTF-8 WITHOUT BOM: Windows PowerShell 5.1's `-Encoding UTF8` emits
  # a BOM, and the Node agent's JSON.parse rejects the BOM char outright.
  [System.IO.File]::WriteAllText($configFile, $configJson, (New-Object System.Text.UTF8Encoding($false)))
  return $configFile
}

Write-Host "=== MT5 Platform Agent Installer ==="
Assert-Windows
Assert-Administrator
Write-Host "Windows + Administrator: OK"

Write-Host "Installing Node.js runtime (if needed)..."
$nodeExe = Install-NodeRuntime
Write-Host "Node.js: $nodeExe"

Write-Host "Downloading/installing Agent $AgentVersion..."
$scriptPath = Install-Agent

Write-Host "Initializing agent config at $DataDir..."
Invoke-Agent @("init", "--gateway", $GatewayUrl, "--app", $AppUrl, "--data-dir", $DataDir) | Out-Null

Write-Host "Registering VPS via enrollment token..."
$enrollOutput = Invoke-Agent @("enroll", "--token", $EnrollmentToken, "--app", $AppUrl, "--data-dir", $DataDir)
Write-Host $enrollOutput

Write-Host "Writing runtime config..."
$localToken = New-LocalToken
$agentConfig = Get-Content -Raw (Join-Path $DataDir "agent.config.json") | ConvertFrom-Json
$agentId = $agentConfig.agentId
# enroll already DPAPI-protects the agent token (machine scope); preserve it
# as-is. Protecting it again here would nest the blob, and the agent (which
# unprotects exactly once) would end up with the inner blob instead of the
# token and fail gateway authentication forever.
$agentTokenProtected = $agentConfig.agentTokenProtected
# Re-write runtime config with the protected token preserved.
$runtime = @{
  gatewayUrl = $GatewayUrl
  appUrl = $AppUrl
  dataDir = $DataDir
  local = @{ port = $LocalPort; token = $localToken }
  agentId = $agentId
  agentTokenProtected = $agentTokenProtected
  heartbeatIntervalSeconds = 10
  terminalDiscoveryIntervalSeconds = 30
}
$runtimeJson = $runtime | ConvertTo-Json -Depth 5
# UTF-8 without BOM (see Write-AgentConfig): a BOM makes the agent's
# JSON.parse fail on startup, so the service would never become healthy.
$runtimePath = Join-Path $DataDir "agent.config.json"
[System.IO.File]::WriteAllText($runtimePath, $runtimeJson, (New-Object System.Text.UTF8Encoding($false)))

if (-not $SkipServiceInstall) {
  Write-Host "Installing Windows Service ($serviceName)..."
  $nodeQuote = $nodeExe.Replace('"', '\"')
  $scriptQuote = $scriptPath.Replace('"', '\"')
  sc.exe create $serviceName binPath= "`"$nodeQuote`" `"$scriptQuote`" run" start= auto | Out-Null
  sc.exe description $serviceName "MT5 Platform Bridge Agent" | Out-Null
  sc.exe start $serviceName | Out-Null
}

if (-not $SkipStart) {
  Write-Host "Waiting for agent local IPC on 127.0.0.1:$LocalPort..."
  $healthy = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 2
    if (Test-HttpOk "http://127.0.0.1:$LocalPort/health") { $healthy = $true; break }
  }
  if (-not $healthy) { throw "Agent local IPC did not become healthy at http://127.0.0.1:$LocalPort/health" }
}

Write-Host "=== Installer completed successfully ==="
Write-Host "Service: $serviceName"
Write-Host "Local IPC: http://127.0.0.1:$LocalPort/health"
Write-Host "DataDir: $DataDir"
# The runtime config above generated a NEW local token (the one enroll
# printed belongs to the pre-rewrite config). Print the effective one.
Write-Host "Local token (paste into the EA inputs): $localToken"
Write-Host "Next: attach the EA (inputs: AgentBaseUrl=http://127.0.0.1:$LocalPort, LocalToken=<token above>, BotKey, TerminalKey, MagicNumber)."
