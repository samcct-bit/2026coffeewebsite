# Register as the current user, without storing a Windows password or elevating privileges.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$name = 'CoffeeWebsite-DailyBackup'
$node = (Get-Command node.exe).Source
$identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$folder = Join-Path $env:USERPROFILE 'CoffeeBackups'
if (!(Test-Path -LiteralPath $folder -PathType Container)) { throw 'Missing private CoffeeBackups directory' }
$action = New-ScheduledTaskAction -Execute $node -WorkingDirectory $root -Argument 'tests/coffee-backup.cjs --daily'
$triggers = @((New-ScheduledTaskTrigger -Daily -At '22:00'),(New-ScheduledTaskTrigger -AtLogOn -User $identity))
$principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 30) -ExecutionTimeLimit (New-TimeSpan -Hours 1)
$old=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if ($old -and ($old.Actions.WorkingDirectory -ne $root -or $old.Actions.Arguments -ne $action.Arguments)) {throw 'Task name already used by a different job'}
Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Principal $principal -Settings $settings -Force | Select-Object TaskName,State
Start-ScheduledTask -TaskName $name
Get-ScheduledTaskInfo -TaskName $name | Select-Object LastRunTime,NextRunTime,LastTaskResult
