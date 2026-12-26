#requires -Version 7.4
$ErrorActionPreference='Stop'
$tool=Join-Path $PSScriptRoot 'NaiaBackup.ps1'
$base=Join-Path $PSScriptRoot ('fixture-'+[guid]::NewGuid().ToString('N'))
$root=Join-Path $base 'adk'
$nas=Join-Path $base 'backups'
$state=Join-Path $base 'dpapi'
$dest=Join-Path $base '새 폴더'
$session="$root\conversations\chat-1234567890123-xyz12.jsonl"
$store="$root\naia-settings\memory\store.json"
$keyfile="$base\offline.key"
function Assert-True($Value,$Reason) { if (!$Value) { throw $Reason } }
function Assert-Blocked([scriptblock]$Block,[string]$Stage) {
    try { & $Block | Out-Null } catch {
        if ($_.Exception.Message -eq "Naia backup failed ($Stage).") { return }
        throw
    }
    throw "Unexpected success ($Stage)"
}
try {
    foreach ($d in @($nas,"$root\conversations","$root\naia-settings\memory","$root\naia-settings\.keys")) {
        [void][IO.Directory]::CreateDirectory($d)
    }
    $validStore='{"version":1,"facts":[{"id":"f1","content":"한국어 가상 기억","entities":[],"topics":[],"sourceEpisodes":[],"createdAt":123,"updatedAt":124,"importance":1,"recallCount":0,"lastAccessed":123,"strength":1}],"episodes":[],"skills":[],"reflections":[],"associations":{}}'
    [IO.File]::WriteAllText($store,$validStore)
    [IO.File]::WriteAllText("$root\naia-settings\memory\workspace-id",[guid]::NewGuid().ToString())
    [IO.File]::WriteAllText("$root\naia-settings\config.json",'{"agentName":"가상","persona":"반갑습니다","speechStyle":"polite","apiKey":"EXCLUDED_API","other":{"token":"EXCLUDED_TOKEN"}}')
    [IO.File]::WriteAllText("$root\naia-settings\.keys\secret.txt",'EXCLUDED')
    [IO.File]::WriteAllText("$root\.env",'EXCLUDED')
    [IO.File]::WriteAllText("$root\naia-settings\credentials",'EXCLUDED')
    $chat='{"role":"user","content":"합성 대화","timestamp":123}'+[char]10+'{"role":"assistant","content":"합성 응답","timestamp":124}'+[char]10
    [IO.File]::WriteAllText($session,$chat)
    $args1=@{Action='Backup';SourceRoot=$root;StateDir=$state;Destination=$nas}
    Assert-Blocked { & $tool @args1 } input
    $args1.AllowLocal=$true
    [IO.File]::WriteAllText($session,'{"partial"')
    Assert-Blocked { & $tool @args1 } snapshot
    [IO.File]::WriteAllText($session,$chat)
    $zipState="$base\zip-state"
    $zipStatus=& $tool -Action Backup -SourceRoot $root -StateDir $zipState -Destination $nas -AllowLocal
    $zipPath=Join-Path $nas $zipStatus.File
    Assert-True ($zipStatus.Format -eq 'Zip' -and $zipPath.EndsWith('.zip') -and !(Test-Path "$zipState\key.dpapi")) 'zip without key'
    $isolated=@{Archive=$zipPath;StateDir="$base\fresh"}
    Assert-True ((& $tool -Action Verify @isolated).Sha256 -eq $zipStatus.Sha256) 'zip verify without key'
    Assert-True ((& $tool -Action Restore @isolated -RestoreTo "$base\zip-restored").Result -eq 'Restored') 'portable restore'
    [IO.Compression.ZipFile]::ExtractToDirectory($zipPath,"$base\ordinary")
    foreach($d in @("$base\zip-restored","$base\ordinary")){
        foreach($source in @($store,$session,"$root\naia-settings\memory\workspace-id")){
            Assert-True ((Get-FileHash $source).Hash -eq (Get-FileHash ($d+$source.Substring($root.Length))).Hash) 'zip roundtrip'
        }
        Assert-True ([IO.File]::ReadAllText("$d\naia-settings\persona-only.json") -notmatch 'EXCLUDED|apiKey|token') 'no keys'
    }
    Assert-True ((Get-ChildItem -LiteralPath "$base\ordinary" -File -Recurse).Count -eq 6 -and (Test-Path "$base\ordinary\RESTORE.txt")) 'zip allowlist'
    Assert-Blocked { & $tool -Action Restore @isolated -RestoreTo "$base\zip-restored" } restore
    [IO.File]::WriteAllText("$base\ordinary\naia-settings\memory\workspace-id",[guid]::NewGuid().ToString())
    [IO.Compression.ZipFile]::CreateFromDirectory("$base\ordinary","$base\changed.zip")
    Assert-Blocked { & $tool -Action Verify -Archive "$base\changed.zip" } verify
    $args1.Format='Encrypted'
    $status=& $tool @args1
    Assert-True ($status.Result -eq 'Verified' -and $status.Conversations -eq 1) 'snapshot'
    $archive=Join-Path $nas $status.File
    Assert-True ((& $tool -Action Status -StateDir $state).Sha256 -eq (Get-FileHash -LiteralPath $archive).Hash) 'status'
    $args2=@{Archive=$archive;StateDir=$state}
    Assert-True ((& $tool -Action Verify @args2).Result -eq 'Verified') 'verify'
    $enc=[IO.File]::ReadAllBytes($archive)
    Assert-True ([Text.Encoding]::UTF8.GetString($enc) -notmatch 'EXCLUDED|한국어|store\.json|chat-123') 'plaintext'
    $enc[-1]=$enc[-1] -bxor 1
    [IO.File]::WriteAllBytes("$base\broken.naia",$enc)
    Assert-Blocked { & $tool -Action Restore -StateDir $state -Archive "$base\broken.naia" -RestoreTo $dest } verify
    Assert-True (![IO.Directory]::Exists($dest)) 'tampering'
    Assert-Blocked { & $tool -Action Restore @args2 -RestoreTo $root } restore
    $password=ConvertTo-SecureString ([guid]::NewGuid().ToString()) -AsPlainText -Force
    $rec=@{RecoveryFile=$keyfile;RecoveryPassword=$password}
    Assert-True ((& $tool -Action ExportKey -StateDir $state @rec).Result -eq 'KeyExportVerified') 'export'
    Assert-Blocked { & $tool -Action ExportKey -StateDir $state @rec } key-export
    $args2.StateDir="$base\empty-state"
    $wrong=ConvertTo-SecureString ([guid]::NewGuid().ToString()) -AsPlainText -Force
    Assert-Blocked { & $tool -Action Verify @args2 -RecoveryFile $keyfile -RecoveryPassword $wrong } unlock
    Assert-Blocked { & $tool -Action Verify @args2 } unlock
    Assert-True ((& $tool -Action Restore @args2 @rec -RestoreTo $dest).Result -eq 'Restored') 'offline restore'
    Assert-True ((Get-ChildItem -LiteralPath $dest -Recurse -Force -File).Count -eq 4) 'allowlist'
    foreach ($source in @($store,$session,"$root\naia-settings\memory\workspace-id")) {
        Assert-True ((Get-FileHash $source).Hash -eq (Get-FileHash ($dest+$source.Substring($root.Length))).Hash) 'roundtrip'
    }
    $profileText=[IO.File]::ReadAllText("$dest\naia-settings\persona-only.json")
    Assert-True ($profileText -match '반갑습니다' -and $profileText -notmatch 'EXCLUDED|apiKey|token') 'persona'
    [IO.File]::WriteAllText("$root\naia-settings\config.json",'{"persona":{"systemPromptPrefix":"새 역할","apiKey":"EXCLUDED_API"},"honorific":"님","NAIA_LOCALE":"ko"}')
    $status2=& $tool @args1
    Assert-True ($status.Sha256 -ne $status2.Sha256 -and [IO.File]::Exists($archive)) 'freshness'
    $restored=& $tool -Action Restore -StateDir $state -Archive (Join-Path $nas $status2.File) -RestoreTo "$base\second"
    $second=[IO.File]::ReadAllText("$base\second\naia-settings\persona-only.json")
    Assert-True ($restored.Result -eq 'Restored' -and $second -match '새 역할' -and $second -notmatch 'EXCLUDED|apiKey') 'object persona'
    $key=Join-Path $state 'key.dpapi'
    Move-Item -LiteralPath $key -Destination "$base\held-key"
    Assert-Blocked { & $tool @args1 } local-key
    Move-Item -LiteralPath "$base\held-key" -Destination $key
    $lock=[IO.File]::Open($store,'Open','ReadWrite','None')
    try { Assert-Blocked { & $tool @args1 } snapshot } finally { $lock.Dispose() }
    foreach ($bad in @('{"partial":',('{"role":"user","content":"sk-synthetic_1234567890_dummy"}'+[char]10),[char]10)) {
        [IO.File]::WriteAllText($session,$bad)
        Assert-Blocked { & $tool @args1 } snapshot
    }
    [IO.File]::WriteAllText($session,$chat)
    [IO.File]::WriteAllText("$root\naia-settings\memory\future.db",'test')
    Assert-Blocked { & $tool @args1 } snapshot
    Assert-True ((& $tool -Action Status -StateDir $state).Result -eq 'Failed') 'failed status'
    Assert-True ((Get-ChildItem -LiteralPath $nas -Force).Count -eq 3) 'no bad archive'
    [IO.File]::Delete("$root\naia-settings\memory\future.db")
    $args1.Format='Zip'
    $args1.KeepMemoryOnFailure=$true
    [IO.File]::WriteAllText($session,$chat.Replace('합성 대화','이번 답변의 토큰: 12345'))
    $complete=& $tool @args1
    Assert-True ($complete.Result -eq 'Verified' -and !$complete.MobileReviewCount) 'usage count'
    [IO.File]::WriteAllText($session,$chat.Replace('합성 대화','token: 12345'))
    $partial=& $tool @args1
    Assert-True ($partial.Result -eq 'Partial' -and $partial.Conversations -eq 0 -and $partial.Reason -eq 'sensitive-content' -and $partial.LastFullUtc -eq $complete.CreatedUtc) 'partial status'
    $only=& $tool -Action Restore -Archive (Join-Path $nas $partial.File) -RestoreTo "$base\only" -StateDir $state
    Assert-True ($only.MemoryOnly -and !(Test-Path "$base\only\conversations") -and (Get-FileHash "$base\only\naia-settings\memory\store.json").Hash -eq (Get-FileHash $store).Hash) 'memory-only restore'
    [IO.File]::WriteAllText($session,$chat.Split([char]10)[0]+[char]10)
    $incomplete=& $tool @args1
    Assert-True ($incomplete.MobileReviewCount -eq 1 -and $incomplete.Result -eq 'Verified') 'mobile warning'
    $checked=& $tool -Action Verify -Archive (Join-Path $nas $incomplete.File) -StateDir $state
    Assert-True ($checked.MobileReviewCount -eq 1) 'verify compatibility'
    foreach ($raw in @('{"version":1,"facts":[{"content":"missing fields"}],"episodes":[]}', $validStore.Replace('"strength":1','"strength":"bad"'), $validStore.Replace('"associations":{}','"associations":{},"factEmbeddings":{"f1":[] }'))) {
        [IO.File]::WriteAllText($store,$raw)
        $review=& $tool @args1
        Assert-True ($review.Result -eq 'ReviewRequired' -and $review.LastFullUtc -eq $incomplete.CreatedUtc) 'never certify an unreadable store'
        Assert-True ((& $tool -Action Verify -Archive (Join-Path $nas $review.File) -StateDir $state).Result -eq 'ReviewRequired') 'verify warns on incompatible memory'
    }
    [IO.File]::WriteAllText($store,$validStore.Replace('한국어 가상 기억','https://hooks.slack.com/services/synthetic/fixture/only'))
    Assert-Blocked { & $tool @args1 } snapshot
    [IO.File]::WriteAllText($store,'{"version":1,"facts":[{"content":"password: 12345"}],"episodes":[]}')
    Assert-Blocked { & $tool @args1 } snapshot
    Assert-True (([datetimeoffset](& $tool -Action Status -StateDir $state).LastFullUtc).UtcDateTime -eq ([datetimeoffset]$incomplete.CreatedUtc).UtcDateTime) 'last full retained'
    'PASS portable ZIP, keyless recovery, ordinary unzip, encrypted compatibility, UTF-8, allowlist, locking, tamper, malformed input, DB and overwrite refusal.'
} finally {
    $resolved=[IO.Path]::GetFullPath($base)
    if ([IO.Path]::GetDirectoryName($resolved) -eq $PSScriptRoot -and [IO.Path]::GetFileName($resolved) -cmatch '^fixture-[0-9a-f]{32}$' -and [IO.Directory]::Exists($resolved)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
