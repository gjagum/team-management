# Stops and removes the Team Management dev autostart (task or Startup launcher).
$ErrorActionPreference = 'Continue'

$taskName = 'TeamManagement-Dev'
$startup = [Environment]::GetFolderPath('Startup')
$vbsPath = Join-Path $startup "$taskName.vbs"

# Stop a running scheduled task instance, if one exists.
Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue

# Remove the Startup-folder launcher, if one exists.
if (Test-Path $vbsPath) {
    Remove-Item $vbsPath -Force -ErrorAction SilentlyContinue
    Write-Host "Removed Startup launcher: $vbsPath"
}

# Stop any dev-stack processes still running out of this repo.
Get-CimInstance Win32_Process |
    Where-Object { $_.CommandLine -and $_.CommandLine -match 'team-management' -and $_.Name -match '^(bun|bunx)\.exe$' } |
    ForEach-Object {
        Write-Host "Stopping $($_.Name) PID $($_.ProcessId)"
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    }

Write-Host "Team Management dev autostart removed."
