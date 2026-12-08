# VagaPilot - registers the 07:00 Daily Radar in Windows Task Scheduler (current user, no admin, no stored password).
# Runs `npm.cmd run harvest:daily -- --hours=48 --source=automation` in the repo and appends output to data/daily-radar.log.
# The task runs only while you are logged on (LogonType Interactive), like the old Antigravity automation.
#
# Usage (Windows PowerShell 5.1):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\register-daily-radar-task.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\register-daily-radar-task.ps1 -At 07:30
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\register-daily-radar-task.ps1 -Unregister
param(
  [string]$At = '07:00',
  [switch]$NoPosts,
  [switch]$Unregister
)

$ErrorActionPreference = 'Stop'
$TaskName = 'VagaPilot Daily Radar'
$RepoDir = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

if ($Unregister) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Output "Tarefa '$TaskName' removida."
  } else {
    Write-Output "Tarefa '$TaskName' nao existe."
  }
  exit 0
}

$crawlerArgs = '--hours=48 --source=automation'
if ($NoPosts) { $crawlerArgs = "$crawlerArgs --no-posts" }

# Single-quoted paths inside the -Command string; the repo path has no single quotes.
$command = "Set-Location -LiteralPath '$RepoDir'; " +
  "New-Item -ItemType Directory -Force -Path 'data' | Out-Null; " +
  "('=== ' + (Get-Date -Format o) + ' ===') | Out-File -Append -Encoding utf8 'data\daily-radar.log'; " +
  "npm.cmd run harvest:daily -- $crawlerArgs *>> 'data\daily-radar.log'; " +
  "exit `$LASTEXITCODE"

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$command`"" `
  -WorkingDirectory $RepoDir
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 20) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
  -Description 'VagaPilot: Vagas do Dia (0 tokens no ranking; posts do LinkedIn via busca publica se houver GEMINI_API_KEY). Log em data\daily-radar.log.' `
  -Force | Out-Null

$task = Get-ScheduledTask -TaskName $TaskName
$info = Get-ScheduledTaskInfo -TaskName $TaskName
Write-Output "Tarefa '$TaskName' registrada: todo dia as $At (estado: $($task.State); proxima execucao: $($info.NextRunTime))."
Write-Output "Rodar agora para testar: Start-ScheduledTask -TaskName '$TaskName'"
