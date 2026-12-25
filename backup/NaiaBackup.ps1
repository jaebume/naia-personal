#requires -Version 7.4
using namespace System.IO
using namespace System.Security.Cryptography
using namespace System.Text

[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Backup','Verify','Status','Restore','ExportKey')][string]$Action,
    [string]$Destination,
    [string]$Archive,
    [string]$RestoreTo,
    [string]$RecoveryFile,
    [securestring]$RecoveryPassword,
    [string]$SourceRoot = "$HOME\naia-adk",
    [string]$StateDir = "$env:LOCALAPPDATA\NaiaBackup",
    [switch]$AllowLocal
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$utf = [UTF8Encoding]::new($false,$true)
$chatPattern = '\Achat-[0-9]{13}-[a-z0-9]{5}\.jsonl\z'
$memory = 'naia-settings/memory/store.json'
$identity = 'naia-settings/memory/workspace-id'
$persona = 'naia-settings/persona-only.json'
$fields = @('agentName','persona','speechStyle','honorific','NAIA_LOCALE')
$stage = 'input'
$key = $null

function Get-LocalPath([string]$Path) {
    if ($Path -notmatch '^[a-z]:\\' -or $Path.Substring(2) -match '[:*?"<>|]' -or
        $Path -match '(?:^|[\\/])[^\\/]*[. ](?:[\\/]|$)') { throw 'absolute local path required' }
    $full = [Path]::GetFullPath($Path)
    if ([DriveInfo]::new([Path]::GetPathRoot($full)).DriveType -notin @('Fixed','Removable')) { throw 'local disk required' }
    for ($p=$full; $p; $p=[Path]::GetDirectoryName($p)) {
        if ([Path]::Exists($p) -and ([File]::GetAttributes($p) -band [FileAttributes]::ReparsePoint)) { throw 'link' }
    }
    return $full
}
function Read-BytesBounded([string]$Path, [int]$Limit) {
    $file = [File]::Open($Path,'Open','Read','Read')
    try {
        if ($file.Length -le 0 -or $file.Length -gt $Limit) { throw 'size' }
        $buf = [byte[]]::new($file.Length)
        $file.ReadExactly($buf,0,$buf.Length)
        return ,$buf
    } finally { $file.Dispose() }
}
function Write-NewFile([string]$Path, [byte[]]$Bytes) {
    $file = [File]::Open($Path,'CreateNew','Write','None')
    try { $file.Write($Bytes,0,$Bytes.Length); $file.Flush($true) } finally { $file.Dispose() }
}
function Get-Digest([byte[]]$Bytes) {
    [Convert]::ToHexString([SHA256]::HashData($Bytes))
}
function Protect-Payload([byte[]]$Bytes,[byte[]]$Secret,[byte[]]$Header) {
    $cipher = [AesGcm]::new($Secret,16)
    $nonce = [RandomNumberGenerator]::GetBytes(12)
    $tag = [byte[]]::new(16)
    $output = [byte[]]::new($Bytes.Length)
    try {
        $cipher.Encrypt($nonce,$Bytes,$output,$tag,$Header)
        $stream = [MemoryStream]::new()
        try {
            foreach ($part in @($Header,$nonce,$tag,$output)) { $stream.Write($part,0,$part.Length) }
            return ,$stream.ToArray()
        } finally { $stream.Dispose() }
    } finally { $cipher.Dispose() }
}
function Unprotect-Payload([byte[]]$Bytes,[byte[]]$Secret,[byte[]]$Header) {
    $n = $Header.Length
    if ($Bytes.Length -le ($n+28) -or (Compare-Object $Header $Bytes[0..($n-1)] -SyncWindow 0)) { throw 'header' }
    $nonce = [byte[]]$Bytes[$n..($n+11)]
    $tag = [byte[]]$Bytes[($n+12)..($n+27)]
    $plain = [byte[]]::new($Bytes.Length-$n-28)
    $enc = [byte[]]::new($plain.Length)
    [Buffer]::BlockCopy($Bytes,($n+28),$enc,0,$enc.Length)
    $cipher = [AesGcm]::new($Secret,16)
    try { $cipher.Decrypt($nonce,$enc,$tag,$plain,$Header); return ,$plain } finally { $cipher.Dispose() }
}
function Get-LocalKey([bool]$Create) {
    $file = Get-LocalPath (Join-Path $StateDir 'key.dpapi')
    if (![File]::Exists($file)) {
        if (!$Create -or [Path]::Exists((Join-Path $StateDir 'initialized'))) { throw 'missing key' }
        $newKey = [RandomNumberGenerator]::GetBytes(32)
        try {
            $wrapped = [ProtectedData]::Protect($newKey,$null,[DataProtectionScope]::CurrentUser)
            Write-NewFile $file $wrapped
        } finally { [Array]::Clear($newKey) }
    }
    $oldKey = [ProtectedData]::Unprotect((Read-BytesBounded $file 16384),$null,[DataProtectionScope]::CurrentUser)
    if ($oldKey.Length -ne 32) { throw 'key' }
    return ,$oldKey
}
function Get-RecoverySecret([byte[]]$Salt) {
    if (!$RecoveryPassword -or $RecoveryPassword.Length -lt 14) { throw 'password' }
    $pw = [Net.NetworkCredential]::new('', $RecoveryPassword).Password
    try { return ,([Rfc2898DeriveBytes]::Pbkdf2($pw,$Salt,600000,[HashAlgorithmName]::SHA256,32)) }
    finally { $pw=$null }
}
function Read-RecoveryKey([string]$Path) {
    $blob = Read-BytesBounded (Get-LocalPath $Path) 128
    if ($blob.Length -ne 84) { throw 'recovery key' }
    $salt = [byte[]]$blob[8..23]
    $wrap = Get-RecoverySecret $salt
    try { return ,(Unprotect-Payload $blob $wrap ($utf.GetBytes('NAIAKEY1')+$salt)) }
    finally { [Array]::Clear($wrap) }
}
function Assert-SafeText([string]$Text) {
    # Fail closed on recognizable secrets. Do not print matches or alter original memory.
    $patterns = @(
        '(?i)\b(?:sk-[\w-]{16,}|AKIA[A-Z0-9]{16}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{8,})',
        '(?i)-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[\w.~+/=-]{10,}|https?://[^/\s:@]+:[^/\s@]+@',
        '(?i)(?:password|passwd|pwd|passcode|비밀번호|비번|api[ _-]?key|secret|token|토큰|access[ _-]?key|인증키|api키|cookie)["'']?\s*[:=：]\s*["'']?(?!null\b|false\b|true\b)[^\s,;''"{}\[\]]{4,}'
    )
    $text = [regex]::Replace($text,'\\u([0-9a-fA-F]{4})',{param($m) [char][Convert]::ToInt32($m.Groups[1].Value,16)})
    $text = $text.Replace('\"','"')
    foreach ($pattern in $patterns) {
        if ([regex]::IsMatch($text,$pattern,'CultureInvariant',[timespan]::FromSeconds(3))) { throw 'possible secret' }
    }
}
function Get-ProfileBytes([byte[]]$Bytes) {
    $cfg=ConvertFrom-Json -AsHashtable -InputObject $utf.GetString($Bytes).TrimStart([char]0xfeff)
    $profile=[ordered]@{}
    foreach ($f in $fields) { if ($cfg[$f] -is [string]) { $profile[$f]=$cfg[$f] } }
    # Naia also accepts a persona object. Only the recognized prompt field is needed.
    $p=$cfg['persona']
    if ($p -is [string] -and $p.TrimStart().StartsWith('{')) {
        try { $p=ConvertFrom-Json -AsHashtable -InputObject $p } catch { $p=$null }
    }
    if ($p -is [System.Collections.IDictionary] -and $p['systemPromptPrefix'] -is [string]) {
        $profile['persona']=ConvertTo-Json -Compress -InputObject @{systemPromptPrefix=$p['systemPromptPrefix']}
    }
    return ,$utf.GetBytes((ConvertTo-Json -Compress -InputObject $profile))
}
function Assert-Entry([string]$Name,[byte[]]$Bytes) {
    $text = $utf.GetString($Bytes).TrimStart([char]0xfeff)
    Assert-SafeText $text
    if ($Name -ceq $identity) {
        if ($text.Trim() -notmatch '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') { throw 'workspace-id' }
    } elseif ($Name -ceq $memory) {
        $doc=[System.Text.Json.JsonDocument]::Parse($text)
        try {
            $root=$doc.RootElement
            if ($root.GetProperty('version').GetInt32() -ne 1 -or $root.GetProperty('facts').ValueKind -ne 'Array' -or
                $root.GetProperty('episodes').ValueKind -ne 'Array') { throw 'store' }
        } finally { $doc.Dispose() }
    } elseif ($Name -ceq $persona) {
        $info = ConvertFrom-Json -InputObject $text -AsHashtable
        if (!$info.Count) { throw 'profile' }
        foreach ($k in $info.psbase.Keys) {
            if ($k -cnotin $fields -or $info[$k] -isnot [string]) { throw 'profile' }
        }
    } elseif ($Name.StartsWith('conversations/') -and $Name.Substring(14) -cmatch $chatPattern) {
        if (!$text.EndsWith([char]10)) { throw 'incomplete chat' }
        $messages=0
        foreach ($line in $text.Substring(0,$text.Length-1).Split([char]10)) {
            if ([string]::IsNullOrWhiteSpace($line)) { continue }
            $doc=[System.Text.Json.JsonDocument]::Parse($line)
            try {
                if ($doc.RootElement.GetProperty('role').ValueKind -ne 'String' -or
                    $doc.RootElement.GetProperty('content').ValueKind -ne 'String') { throw 'chat' }
                $messages++
            } finally { $doc.Dispose() }
        }
        if (!$messages) { throw 'empty chat' }
    } else { throw 'unknown entry' }
}
function Get-ChatFiles([string]$Dir) {
    foreach ($file in [Directory]::GetFiles($Dir,'*.jsonl')) {
        $name = [Path]::GetFileName($file)
        if ($name -cnotmatch $chatPattern) { throw 'unexpected transcript' }
        'conversations/'+$name
    }
}
function Read-Snapshot {
    $root = Get-LocalPath $SourceRoot
    if ($root -eq "$HOME\naia-adk" -and [File]::ReadAllText("$HOME\.naia\adk-path").Trim() -ne $root) { throw 'adk-path' }
    $dir = Get-LocalPath (Join-Path $root 'conversations')
    $storeDir = Get-LocalPath (Join-Path $root 'naia-settings\memory')
    foreach ($d in @($dir,$storeDir)) {
        if ([Directory]::GetFiles($d) -match '\.(sqlite3?|db)(-wal|-shm)?$') { throw 'unexpected database' }
    }
    $chats = @(Get-ChatFiles $dir | Sort-Object)
    $sources = @($memory,$identity,'naia-settings/config.json')+$chats
    $files = [ordered]@{}
    $total = 0L
    try {
        # Hold shared read handles together so writers cannot change an earlier file mid-snapshot.
        foreach ($name in $sources) {
            $path = Get-LocalPath (Join-Path $root $name)
            if ((Get-Item -LiteralPath $path -Force).LinkType) { throw 'linked file' }
            $files[$name] = [File]::Open($path,'Open','Read','Read')
            $total += $files[$name].Length
            if ($files[$name].Length -le 0 -or $total -gt 128MB) { throw 'snapshot size' }
        }
        if ((@(Get-ChatFiles $dir | Sort-Object) -join '|') -cne ($chats -join '|')) { throw 'session list changed' }
        $selected = [ordered]@{}
        foreach ($name in $sources) {
            $stream = $files[$name]
            $data = [byte[]]::new($stream.Length)
            $stream.ReadExactly($data,0,$data.Length)
            if ($name -eq 'naia-settings/config.json') {
                $selected[$persona] = Get-ProfileBytes $data
                [Array]::Clear($data)
            } else { $selected[$name] = $data }
        }
    } finally { foreach ($file in $files.Values) { $file.Dispose() } }
    foreach ($name in $selected.Keys) {
        $data = $selected[$name]
        Assert-Entry $name $data
        @{name=$name;sha256=(Get-Digest $data);data=[Convert]::ToBase64String($data)}
    }
}
function Read-Verified([string]$Path) {
    $blob = Read-BytesBounded $Path 192MB
    $plain = Unprotect-Payload $blob $key $magic
    try {
        $bundle = ConvertFrom-Json -InputObject $utf.GetString($plain) -AsHashtable -Depth 8
        $decoded = @{}
        $size = 0L
        foreach ($entry in $bundle.files) {
            $name = $entry.name
            if ($name -isnot [string] -or $decoded.ContainsKey($name)) { throw 'duplicate' }
            $bytes = [Convert]::FromBase64String($entry.data)
            $size += $bytes.Length
            if ($size -gt 128MB -or (Get-Digest $bytes) -cne $entry.sha256) { throw 'checksum' }
            Assert-Entry $name $bytes
            $decoded[$name] = $bytes
        }
        foreach ($required in @($memory,$identity,$persona)) { if (!$decoded.ContainsKey($required)) { throw 'missing entry' } }
        return @{Files=$decoded;Created=$bundle.created;TotalBytes=$size;Sha256=(Get-Digest $blob)}
    } finally { [Array]::Clear($plain) }
}
function Write-Status($Info) {
    $tmp = $statusFile+'.'+[guid]::NewGuid().ToString('N')
    Write-NewFile $tmp $utf.GetBytes((ConvertTo-Json -InputObject $Info -Compress))
    [File]::Move($tmp,$statusFile,$true)
}
try {
    if (!$IsWindows) { throw 'Windows required' }
    $magic = $utf.GetBytes('NAIABAK1')
    $StateDir = Get-LocalPath $StateDir
    $statusFile = Get-LocalPath (Join-Path $StateDir 'last-backup.json')
    if ($Action -eq 'Status') {
        if (![File]::Exists($statusFile)) { return [pscustomobject]@{Result='NoBackup'} }
        return (ConvertFrom-Json -InputObject $utf.GetString((Read-BytesBounded $statusFile 16384)))
    }
    if ($Action -eq 'Backup') {
        if ($RecoveryFile -or $RecoveryPassword) { throw 'use ExportKey' }
        if ($Destination -notmatch '^\\\\[a-zA-Z0-9][a-zA-Z0-9.-]*\\[^\\/:*?"<>|]+(?:\\[^\\/:*?"<>|]+)*\\?$' -or
            $Destination -match '(^|\\)\.{1,2}(\\|$)') {
            if (!$AllowLocal) { throw 'UNC destination required' }
            $Destination = Get-LocalPath $Destination
        }
        $stage='state'
        [void][Directory]::CreateDirectory($StateDir)
        $stage='snapshot'
        $files = @(Read-Snapshot)
        $stage='destination'
        if (![Directory]::Exists($Destination)) { throw 'missing directory' }
        $stage='local-key'
        $key=Get-LocalKey $true
        $marker=Join-Path $StateDir 'initialized'
        if (![Path]::Exists($marker)) { Write-NewFile $marker $utf.GetBytes('1') }
        $stage='encryption'
        $created=[datetime]::UtcNow
        $contents=@{created=$created.ToString('o');files=$files}
        $payload=$utf.GetBytes((ConvertTo-Json -Compress -Depth 6 -InputObject $contents))
        try { $blob=Protect-Payload $payload $key $magic } finally { [Array]::Clear($payload) }
        $stage='write'
        $name='Naia-'+$created.ToString('yyyyMMdd-HHmmss')+'Z-'+[guid]::NewGuid().ToString('N')+'.naia'
        $Archive=[Path]::Combine($Destination,$name)
        $tmp=$Archive+'.partial'
        Write-NewFile $tmp $blob
        $stage='readback'
        $verified=Read-Verified $tmp
        if ($verified.Sha256 -cne (Get-Digest $blob)) { throw 'read-back changed' }
        [File]::Move($tmp,$Archive)
        $stage='status'
        $status=[pscustomobject]@{Result='Verified';CreatedUtc=$contents.created;File=$name;Conversations=$verified.Files.Count-3;Bytes=$verified.TotalBytes;Sha256=$verified.Sha256}
        Write-Status $status
        return $status
    }
    if ($Action -eq 'ExportKey') {
        $stage='key-export'
        $path=Get-LocalPath $RecoveryFile
        $key=Get-LocalKey $false
        $salt=[RandomNumberGenerator]::GetBytes(16)
        $wrap=Get-RecoverySecret $salt
        try { Write-NewFile $path (Protect-Payload $key $wrap ($utf.GetBytes('NAIAKEY1')+$salt)) }
        finally { [Array]::Clear($wrap) }
        $check=Read-RecoveryKey $path
        try { if ((Get-Digest $key) -cne (Get-Digest $check)) { throw 'key export' } }
        finally { [Array]::Clear($check) }
        return [pscustomobject]@{Result='KeyExportVerified'}
    }
    $stage='unlock'
    if ($RecoveryFile) { $key=Read-RecoveryKey $RecoveryFile } else { $key=Get-LocalKey $false }
    $stage='verify'
    $verified=Read-Verified $Archive
    if ($Action -eq 'Restore') {
        $stage='restore'
        $target=Get-LocalPath $RestoreTo
        $parent=[Path]::GetDirectoryName($target)
        if ([Path]::Exists($target) -or ![Directory]::Exists($parent)) { throw 'new local directory only' }
        $tmp=[Path]::Combine($parent,('.naia-recovery-'+[guid]::NewGuid().ToString('N')))
        if ([Path]::Exists($tmp)) { throw 'staging collision' }
        foreach ($name in $verified.Files.Keys) {
            $path=[Path]::Combine($tmp,$name)
            [void][Directory]::CreateDirectory([Path]::GetDirectoryName($path))
            Write-NewFile $path $verified.Files[$name]
            if ((Get-Digest (Read-BytesBounded $path 128MB)) -cne (Get-Digest $verified.Files[$name])) { throw 'restore checksum' }
        }
        [Directory]::Move($tmp,$target)
    }
    return [pscustomobject]@{Result=($Action -eq 'Restore' ? 'Restored' : 'Verified');CreatedUtc=$verified.Created;Conversations=$verified.Files.Count-3;Bytes=$verified.TotalBytes;Sha256=$verified.Sha256}
} catch {
    # Never include a failing JSON line, path, or credentials in console or status.
    if ($Action -eq 'Backup' -and $stage -notin @('input','state','status')) {
        try { Write-Status @{Result='Failed';FailedUtc=[datetime]::UtcNow.ToString('o');Stage=$stage} } catch {}
    }
    throw "Naia backup failed ($stage)."
} finally {
    if ($key) { [Array]::Clear($key) }
}
