# Puts the released copies of this app on a real Windows machine, lets the new installer run over them the way the
# app's own updater does, and looks at what is left: one program, one name, one entry in "Installed apps", and
# shortcuts and start with Windows that open the new version.
# Copies up to 1.0.2 were called "Pulse" and lived in another folder (src-tauri/windows/installer-hooks.nsh).
# It installs, removes and stops programs of this name, so it runs only on a build machine that is thrown away.
param([Parameter(Mandatory)][string]$Installer, [string]$Receipt = 'screens/install-over.json')
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'This check installs and removes programs: only on a build machine.' }
$version = (Get-Content (Join-Path $PSScriptRoot '../src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json).version
$exe = 'pulse-desktop.exe'
$names = 'Pulse', 'Vitals OS'
$old = Join-Path $env:LOCALAPPDATA 'Pulse'
$new = Join-Path $env:LOCALAPPDATA 'Vitals OS'
$data = Join-Path $env:LOCALAPPDATA 'com.pulse.work'
$journal = Join-Path $data 'update-journal.json'
$menu = [Environment]::GetFolderPath('Programs')
$desk = [Environment]::GetFolderPath('Desktop')
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$approvedKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'
$appsKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
$makerKey = 'HKCU:\Software\Estate Autopilots'
$released = @{
  '1.0.2' = @{ tag = 'companion-v1.0.2-c2613e5'; file = 'Pulse-1.0.2-windows-setup.exe'; sha = 'bf8069e5ad3766ff9ba4e0691bc53ce5bd921b6e7b4f4cab3957737c64288eef' }
  '1.2.0' = @{ tag = 'companion-v1.2.0-067e35b'; file = 'Pulse-1.2.0-windows-setup.exe'; sha = 'cef603cfb669276eb56ea0e0a460aa9888483686481bbba56328b12ef9b91c23' }
}
$links = New-Object -ComObject WScript.Shell
$roads = New-Object System.Collections.ArrayList

function Get-Released([string]$number) {
  $one = $released[$number]
  $folder = Join-Path $env:RUNNER_TEMP "released-$number"
  $file = Join-Path $folder $one.file
  if (-not (Test-Path $file)) {
    New-Item -ItemType Directory -Force $folder | Out-Null
    gh release download $one.tag -R Estate-Autopilots/pulse-companion -p $one.file -D $folder --clobber | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not fetch $($one.file)" }
  }
  $sha = (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($sha -ne $one.sha) { throw "$($one.file) is not the released file ($sha)" }
  return $file
}
function Invoke-Program([string]$file, [string]$options, [int]$seconds) {
  $process = Start-Process -FilePath $file -ArgumentList $options -PassThru
  $null = $process.Handle # without it the exit code is not kept
  if (-not $process.WaitForExit($seconds * 1000)) {
    $process.Kill()
    throw "$(Split-Path $file -Leaf) $options did not end in $seconds seconds"
  }
  return $process.ExitCode
}
function Install-App([string]$file, [string]$options) {
  $code = Invoke-Program $file $options 180
  if ($code -ne 0) { throw "$(Split-Path $file -Leaf) $options ended with $code" }
}
function Stop-App {
  Get-Process pulse-desktop -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
}
function Get-Value([string]$key, [string]$name) {
  if (Test-Path $key) { return (Get-Item $key).GetValue($name) }
}
# The version a program says it is; nothing when there is no program.
function Get-Answer([string]$folder) {
  $program = Join-Path $folder $exe
  if (-not (Test-Path $program)) { return $null }
  $file = Join-Path $env:RUNNER_TEMP "version-$([guid]::NewGuid()).txt"
  $null = Invoke-Program $program "--pulse-version-file `"$file`"" 20
  if (Test-Path $file) { return (Get-Content $file -Raw).Trim() }
  return 'no answer'
}
function Get-Target([string]$folder, [string]$name) {
  $link = Join-Path $folder "$name.lnk"
  if (Test-Path $link) { return $links.CreateShortcut($link).TargetPath }
}
function Get-State {
  $entries = @(Get-ChildItem $appsKey -ErrorAction SilentlyContinue | Where-Object { $_.GetValue('DisplayName') -in $names } | ForEach-Object {
    [ordered]@{ name = $_.GetValue('DisplayName'); version = $_.GetValue('DisplayVersion'); folder = "$($_.GetValue('InstallLocation'))".Trim('"') }
  })
  $state = [ordered]@{ entries = $entries; programs = [ordered]@{}; menu = [ordered]@{}; desktop = [ordered]@{}; start = [ordered]@{}; newFolder = (Test-Path $new) }
  foreach ($name in $names) {
    $state.programs[$name] = Get-Answer (Join-Path $env:LOCALAPPDATA $name)
    $state.menu[$name] = Get-Target $menu $name
    $state.desktop[$name] = Get-Target $desk $name
    $state.start[$name] = Get-Value $runKey $name
  }
  return $state
}
function Clear-Machine {
  Stop-App
  foreach ($folder in $old, $new) {
    $remove = Join-Path $folder 'uninstall.exe'
    if (Test-Path $remove) { $null = Invoke-Program $remove "/S _?=$folder" 120 }
    for ($try = 1; Test-Path $folder; $try++) { # a program that was just stopped holds its file for a moment
      try { Remove-Item $folder -Recurse -Force } catch { if ($try -ge 20) { throw }; Start-Sleep -Milliseconds 500 }
    }
  }
  foreach ($name in $names) {
    Remove-Item "$appsKey\$name", "$makerKey\$name" -Recurse -Force -ErrorAction SilentlyContinue
    foreach ($key in $runKey, $approvedKey) { if (Test-Path $key) { Remove-ItemProperty $key -Name $name -ErrorAction SilentlyContinue } }
    foreach ($place in $menu, $desk) { Remove-Item (Join-Path $place "$name.lnk") -Force -ErrorAction SilentlyContinue }
  }
  Remove-Item (Join-Path $data 'previous-builds') -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item (Join-Path $data 'update-journal.*') -Force -ErrorAction SilentlyContinue
}
# Start with Windows as the app sets it. The first byte says what the Task Manager shows: 2 on, 3 switched off there.
function Set-Start([string]$name, [string]$folder, [byte]$first) {
  foreach ($key in $runKey, $approvedKey) { if (-not (Test-Path $key)) { New-Item $key -Force | Out-Null } }
  Set-ItemProperty $runKey -Name $name -Value "`"$(Join-Path $folder $exe)`" --autostart"
  Set-ItemProperty $approvedKey -Name $name -Type Binary -Value ([byte[]](@($first) + @(0) * 11))
}
# What the old app does before it starts the installer: a copy of itself that waits for the new version and starts it,
# or puts the old one back.
function Start-Guard([string]$from, [string]$folder) {
  $copy = Join-Path $data "previous-builds\$from-$([DateTimeOffset]::Now.ToUnixTimeMilliseconds())\$(Split-Path $folder -Leaf)"
  New-Item -ItemType Directory -Force (Split-Path $copy) | Out-Null
  Copy-Item $folder $copy -Recurse
  [ordered]@{ previous = $from; target = $version; install = $folder; backup = $copy; relative_exe = $exe; stage = 'installing'; attempts = 0 } |
    ConvertTo-Json | Set-Content $journal
  Start-Process -FilePath (Join-Path $copy $exe) -ArgumentList "--pulse-update-watchdog `"$journal`""
}
function Wait-Healthy {
  $stage = 'nothing'
  $end = (Get-Date).AddSeconds(200)
  while ((Get-Date) -lt $end) {
    try { $stage = (Get-Content $journal -Raw | ConvertFrom-Json).stage } catch { $stage = 'not readable' }
    if ($stage -eq 'healthy') { return }
    Start-Sleep -Seconds 2
  }
  throw "The old copy's guard did not see the new version start (last stage: $stage)"
}
function Want($found, $wanted, [string]$what) {
  if ("$found" -ne "$wanted") { return "$what is '$found' instead of '$wanted'" }
}
function Test-Road([string]$name, [scriptblock]$steps, [scriptblock]$look) {
  $begin = Get-Date
  $state = $null
  try {
    Clear-Machine
    & $steps
    Stop-App
    $state = Get-State
    $problems = @(& $look $state)
  } catch {
    $problems = @("$($_.Exception.Message) (line $($_.InvocationInfo.ScriptLineNumber))")
  }
  $seconds = [int]((Get-Date) - $begin).TotalSeconds
  $null = $roads.Add([ordered]@{ road = $name; right = ($problems.Count -eq 0); problems = $problems; seconds = $seconds; state = $state })
  if ($problems.Count) { Write-Host "NOT RIGHT  $name ($seconds s): $($problems -join '; ')" } else { Write-Host "right      $name ($seconds s)" }
}

$first = Get-Released '1.0.2'
$second = Get-Released '1.2.0'
$oldExe = Join-Path $old $exe
$newExe = Join-Path $new $exe
$started = "`"$oldExe`" --autostart"

# One program in one folder, under the new name.
function Test-OneCopy($state, [string]$folder) {
  Want $state.entries.Count 1 'The number of entries in "Installed apps"'
  Want $state.entries[0].name 'Vitals OS' 'The name in "Installed apps"'
  Want $state.entries[0].version $version 'The version in "Installed apps"'
  Want $state.entries[0].folder $folder 'The folder in "Installed apps"'
  $here = Split-Path $folder -Leaf
  Want $state.programs[$here] $version "The program in $here"
  foreach ($other in $names) { if ($other -ne $here) { Want $state.programs[$other] $null "A second program in $other" } }
  foreach ($place in 'menu', 'desktop') {
    Want $state[$place]['Vitals OS'] (Join-Path $folder $exe) "The shortcut ($place)"
    Want $state[$place]['Pulse'] $null "A shortcut with the old name ($place)"
  }
}

Test-Road '1.2.0, updated' {
  Install-App $second '/S'
  Install-App $Installer '/P /UPDATE'
} { param($state)
  Test-OneCopy $state $new
}
Test-Road '1.0.2 with start with Windows, updated by its own updater' {
  Install-App $first '/S'
  Set-Start 'Pulse' $old 2
  Start-Guard '1.0.2' $old
  Install-App $Installer '/P /UPDATE'
  Wait-Healthy
} { param($state)
  Test-OneCopy $state $old
  Want $state.newFolder $false 'A second folder'
  Want $state.start['Vitals OS'] $started 'Start with Windows'
  Want $state.start['Pulse'] $null 'Start with Windows under the old name'
}
Test-Road '1.0.2 that once tried 1.2.0, updated by its own updater' {
  Install-App $first '/S'
  Set-Start 'Pulse' $old 2
  Install-App $second '/P /UPDATE'
  Start-Guard '1.0.2' $old
  Install-App $Installer '/P /UPDATE'
  Wait-Healthy
} { param($state)
  Test-OneCopy $state $old
  Want $state.newFolder $false 'A second folder'
  Want $state.start['Vitals OS'] $started 'Start with Windows'
  Want $state.start['Pulse'] $null 'Start with Windows under the old name'
}
Test-Road '1.0.2, start with Windows switched off in the Task Manager' {
  Install-App $first '/S'
  Set-Start 'Pulse' $old 3
  Install-App $Installer '/P /UPDATE'
} { param($state)
  Test-OneCopy $state $old
  Want $state.start['Vitals OS'] $null 'Start with Windows'
  Want $state.start['Pulse'] $null 'Start with Windows under the old name'
}
Test-Road '1.0.2 and 1.2.0 both installed by hand' {
  Install-App $first '/S'
  Install-App $second '/S'
  Install-App $Installer '/P /UPDATE'
} { param($state)
  Want $state.programs['Pulse'] $version 'The program in Pulse'
  Want $state.programs['Vitals OS'] $version 'The program in Vitals OS'
  Want $state.menu['Pulse'] $oldExe 'The shortcut Pulse'
  Want $state.menu['Vitals OS'] $newExe 'The shortcut Vitals OS'
}
Test-Road 'No copy before, then the same version once more' {
  Install-App $Installer '/S'
  Install-App $Installer '/S'
} { param($state)
  Test-OneCopy $state $new
  Want $state.start['Vitals OS'] $null 'Start with Windows, which nobody asked for'
}
Clear-Machine

New-Item -ItemType Directory -Force (Split-Path $Receipt) | Out-Null
[ordered]@{ version = $version; windows = [Environment]::OSVersion.VersionString; roads = $roads } | ConvertTo-Json -Depth 8 | Set-Content $Receipt
$wrong = @($roads | Where-Object { -not $_.right })
if ($wrong.Count) { throw "$($wrong.Count) of $($roads.Count) ways to this version leave something behind that is not right" }
Write-Host "All $($roads.Count) ways to $version leave one program that works."
