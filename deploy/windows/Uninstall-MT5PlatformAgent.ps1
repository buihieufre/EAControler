<#
.SYNOPSIS
  MT5 Platform Agent — uninstall / rollback.

.DESCRIPTION
  Stops and removes the MT5 Platform Agent Windows service and cleans up
  install/data directories.

.PARAMETER KeepData
  Keep the agent data directory (config/credentials) instead of removing it.

.EXAMPLE
  .\Uninstall-MT5PlatformAgent.ps1 -KeepData

.NOTES
  Requires an elevated PowerShell session (Administrator).
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $false)]
  [switch]$KeepData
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
  $output = sc.exe stop $serviceName 2>&1
  if ($LASTEXITCODE -ne 0 -and $output -notmatch "stopped") { Write-Warning "sc.exe stop returned non-zero: $($output -join ' ')" }
}

function Remove-ServiceState {
  $output = sc.exe delete $serviceName 2>&1
  if ($LASTEXITCODE -ne 0) { Write-Warning "sc.exe delete returned non-zero: $($output -join ' ') - it may not exist." }
}

Write-Host "=== MT5 Platform Agent Uninstaller ==="
Assert-Windows
Assert-Administrator
Stop-ServiceState
Remove-ServiceState

$installDir = "C:\Program Files\MT5Platform\agent"
$dataDir = "C:\ProgramData\MT5PlatformAgent"

if (-not $KeepData) {
  if (Test-Path $dataDir) { Remove-Item -Path $dataDir -Recurse -Force }
}
if (Test-Path $installDir) { Remove-Item -Path $installDir -Recurse -Force }

Write-Host "=== Uninstall completed ==="
if ($KeepData) { Write-Host "Data directory kept at $dataDir" }
Write-Host "Install directory removed: $installDir"
