#requires -Version 7.4
# Exercise the actual build helper in a disposable shell. Do not start Naia.
[CmdletBinding()]
param([string]$ScriptPath = "$PSScriptRoot/changes/shell/packages/shell/src-tauri/src/house_build.ps1")
$ErrorActionPreference = 'Stop'
$tokens = $null
$errorsFound = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile(
    (Resolve-Path -LiteralPath $ScriptPath).Path, [ref]$tokens, [ref]$errorsFound)
if ($errorsFound.Count) { throw 'Invalid build script' }
$restore = @($ast.FindAll({
    param($n)
    $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $n.Name -eq 'Restore-HouseEnvironment'
}, $false))
if ($restore.Count -ne 1) { throw 'Missing environment restore helper' }
$apply = $restore[0].Body.GetScriptBlock()
$names = 'NAIA_AGENT_SCRIPT','NAIA_AGENT_PROTO_DIR','NAIA_SHELL_ROOT','NAIA_TEST_MISSING','NAIA_TEST_PRESERVED'
$original = @{}
foreach ($name in $names) { $original[$name] = [Environment]::GetEnvironmentVariable($name) }
try {
    foreach ($prior in @('missing','empty','build-only')) {
        foreach ($name in $names) { Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue }
        if ($prior -eq 'empty') { $env:NAIA_AGENT_SCRIPT = '' }
        if ($prior -eq 'build-only') { $env:NAIA_AGENT_SCRIPT = 'previous-source-tree' }
        $env:NAIA_TEST_PRESERVED = 'keep'
        $saved = @{}
        foreach ($name in $names) {
            $saved[$name] = [Environment]::GetEnvironmentVariable($name)
            [Environment]::SetEnvironmentVariable($name,'build-value')
        }
        & $apply $saved
        & (Get-Process -Id $PID).Path -NoProfile -NonInteractive -Command {
            foreach ($name in 'NAIA_AGENT_SCRIPT','NAIA_AGENT_PROTO_DIR','NAIA_SHELL_ROOT','NAIA_TEST_MISSING') {
                if (Test-Path -LiteralPath "Env:$name") { exit 11 }
            }
            if ($env:NAIA_TEST_PRESERVED -cne 'keep') { exit 12 }
            exit 0
        }
        if ($LASTEXITCODE) { throw "Bad child environment after $prior" }
        Write-Output "PASS child launch with $prior override"
    }
} finally {
    foreach ($name in $names) {
        if ($null -eq $original[$name]) {
            Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
        } else {
            [Environment]::SetEnvironmentVariable($name,$original[$name])
        }
    }
}
