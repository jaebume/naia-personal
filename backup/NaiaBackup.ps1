#requires -Version 7.4
using namespace System.IO
using namespace System.IO.Compression
using namespace System.Security.Cryptography
using namespace System.Text

[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Backup','Verify','Status','Restore','ExportKey')][string]$Action,
    [string]$Destination,
    [ValidateSet('Zip','Encrypted')][string]$Format='Zip',
    [string]$Archive,
    [string]$RestoreTo,
    [string]$RecoveryFile,
    [securestring]$RecoveryPassword,
    [string]$SourceRoot = "$HOME\naia-adk",
    [string]$StateDir = "$env:LOCALAPPDATA\NaiaBackup",
    [switch]$AllowLocal,
    [switch]$KeepMemoryOnFailure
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
$memoryOnly = $false
$lastFull = $null
$reason = 'snapshot'
$compat = [Collections.Generic.HashSet[string]]::new()
$memoryReview = $false
# Shape accepted by Naia LocalAdapter 0.1.4 (memory/adapters/local-model.js).
# Keep the schema inside the recovery tool so Verify also works on a clean PC.
# The adapter supplies status="active" for legacy facts that omit status.
$memorySchema = @'
{
 "$defs": {"finite": {"type":"number"}},
 "type": "object",
 "required": ["version", "episodes", "facts", "skills", "reflections", "associations"],
 "properties": {
  "version": {
   "const": 1
  },
  "episodes": {
   "type": "array",
   "items": {
    "type": "object",
    "required": ["id", "content", "summary", "timestamp", "importance", "encodingContext", "consolidated", "recallCount", "lastAccessed", "strength"],
    "properties": {
     "id": {"type": "string"},
     "content": {"type": "string"},
     "summary": {"type": "string"},
     "timestamp": {"$ref": "#/$defs/finite"},
     "importance": {
      "type": "object",
      "required": ["importance", "surprise", "emotion", "utility"],
      "properties": {
       "importance": {"$ref": "#/$defs/finite"},
       "surprise": {"$ref": "#/$defs/finite"},
       "emotion": {"$ref": "#/$defs/finite"},
       "utility": {"$ref": "#/$defs/finite"}
      }
     },
     "encodingContext": {
      "type": "object",
      "properties": {
       "project": {"type": "string"},
       "activeFile": {"type": "string"},
       "taskDescription": {"type": "string"},
       "sessionId": {"type": "string"},
       "category": {"type": "string"}
      }
     },
     "consolidated": {"type": "boolean"},
     "recallCount": {"$ref": "#/$defs/finite"},
     "lastAccessed": {"$ref": "#/$defs/finite"},
     "strength": {"$ref": "#/$defs/finite"},
     "role": {
      "enum": ["user", "assistant", "tool"]
     },
     "status": {
      "enum": ["active", "archived"]
     }
    }
   }
  },
  "facts": {
   "type": "array",
   "items": {
    "type": "object",
    "required": ["id", "content", "entities", "topics", "sourceEpisodes", "createdAt", "updatedAt", "importance", "recallCount", "lastAccessed", "strength"],
    "properties": {
     "id": {"type": "string"},
     "content": {"type": "string"},
     "entities": {
      "type": "array",
      "items": {"type": "string"}
     },
     "topics": {
      "type": "array",
      "items": {"type": "string"}
     },
     "sourceEpisodes": {
      "type": "array",
      "items": {"type": "string"}
     },
     "createdAt": {"$ref": "#/$defs/finite"},
     "updatedAt": {"$ref": "#/$defs/finite"},
     "importance": {"$ref": "#/$defs/finite"},
     "recallCount": {"$ref": "#/$defs/finite"},
     "lastAccessed": {"$ref": "#/$defs/finite"},
     "strength": {"$ref": "#/$defs/finite"},
     "status": {
      "enum": ["active", "superseded", "archived"]
     },
     "validTo": {
      "type": ["number", "null"]
     },
     "maxEmotion": {"$ref": "#/$defs/finite"},
     "validFrom": {"$ref": "#/$defs/finite"},
     "relevanceScore": {"$ref": "#/$defs/finite"},
     "supersedes": {
      "type": ["string", "null"]
     },
     "successorId": {
      "type": ["string", "null"]
     },
     "encodingContext": {
      "type": "object",
      "properties": {
       "project": {"type": "string"},
       "activeFile": {"type": "string"},
       "taskDescription": {"type": "string"},
       "sessionId": {"type": "string"},
       "category": {"type": "string"}
      }
     },
     "structured": {
      "type": "object",
      "required": ["subject", "property", "value", "polarity", "cardinality"],
      "properties": {
       "subject": {"type": "string"},
       "property": {"type": "string"},
       "value": {"type": "string"},
       "polarity": {
        "enum": ["affirmed", "negated"]
       },
       "cardinality": {
        "enum": ["single", "multi"]
       },
       "subjectId": {"type": "string"},
       "propertyId": {"type": "string"},
       "provenance": {
        "enum": ["extractor", "caller", "heuristic"]
       }
      }
     }
    }
   }
  },
  "skills": {
   "type": "array",
   "items": {
    "type": "object",
    "required": ["id", "name", "description", "learnedAt", "successCount", "failureCount", "confidence"],
    "properties": {
     "id": {"type": "string"},
     "name": {"type": "string"},
     "description": {"type": "string"},
     "learnedAt": {"$ref": "#/$defs/finite"},
     "successCount": {"$ref": "#/$defs/finite"},
     "failureCount": {"$ref": "#/$defs/finite"},
     "confidence": {"$ref": "#/$defs/finite"}
    }
   }
  },
  "reflections": {
   "type": "array",
   "items": {
    "type": "object",
    "required": ["task", "failure", "analysis", "correction", "timestamp"],
    "properties": {
     "task": {"type": "string"},
     "failure": {"type": "string"},
     "analysis": {"type": "string"},
     "correction": {"type": "string"},
     "timestamp": {"$ref": "#/$defs/finite"}
    }
   }
  },
  "associations": {
   "type": "object",
   "additionalProperties": {"$ref": "#/$defs/finite"}
  },
  "epochs": {
   "type": "array",
   "items": {
    "type": "object",
    "required": ["id", "name", "start", "end"],
    "properties": {
     "id": {"type": "string"},
     "name": {"type": "string"},
     "start": {"$ref": "#/$defs/finite"},
     "end": {
      "type": ["number", "null"]
     },
     "description": {"type": "string"},
     "sourceEpisodeId": {"type": "string"}
    }
   }
  },
  "knowledgeGraph": {
   "type": "object",
   "required": ["nodes", "edges"],
   "properties": {
    "nodes": {
     "type": "object",
     "additionalProperties": {
      "type": "object",
      "required": ["name", "frequency", "lastSeen"],
      "properties": {
       "name": {"type": "string"},
       "frequency": {"$ref": "#/$defs/finite"},
       "lastSeen": {"$ref": "#/$defs/finite"}
      }
     }
    },
    "edges": {
     "type": "object",
     "additionalProperties": {
      "type": "object",
      "required": ["from", "to", "weight", "coOccurrences"],
      "properties": {
       "from": {"type": "string"},
       "to": {"type": "string"},
       "weight": {"$ref": "#/$defs/finite"},
       "coOccurrences": {"$ref": "#/$defs/finite"}
      }
     }
    }
   }
  },
  "factEmbeddings": {
   "type": "object",
   "additionalProperties": {
    "type": "array",
    "items": {"$ref": "#/$defs/finite"},
    "minItems": 1
   }
  },
  "episodeEmbeddings": {
   "type": "object",
   "additionalProperties": {
    "type": "array",
    "items": {"$ref": "#/$defs/finite"},
    "minItems": 1
   }
  },
  "embeddingSpaceId": {"type": "string"}
 }
}
'@
$key = $null
$helpText = @'
나이아 기억과 대화 복원

이 ZIP 파일은 암호 없이 열립니다. 개인 폴더에 보관하세요.

1. ZIP 전체를 새 폴더에 풉니다. 기존 나이아 폴더 위에 바로 풀지 마세요.
2. 새 PC라면 나이아를 설치하고 초기 설정을 마칩니다. PC 나이아와 나이아 모바일을 완전히 종료합니다.
3. 현재 나이아 작업 폴더를 별도 복사해 둡니다. 기본 위치는 %USERPROFILE%\naia-adk 입니다.
   실제 위치는 %USERPROFILE%\.naia\adk-path 파일에서 확인할 수 있습니다.
4. 새 폴더의 naia-settings\memory 안에 있는 store.json과 workspace-id를 함께
   실제 작업 폴더의 naia-settings\memory로 옮겨 복사합니다. 다른 날짜의 두 파일을 섞지 마세요.
5. conversations 안의 대화 파일을 실제 conversations로 복사합니다.
   같은 이름의 기존 대화가 더 최근이라면 덮어쓰지 말고 두 버전을 비교하세요.
6. naia-settings\persona-only.json은 이름과 말투 등 일부 설정입니다.
   참고해 설정 화면에서 복원하세요. 기존 config.json을 이 파일로 교체하지 마세요.
7. 나이아를 열고 기억과 대화 목록을 확인합니다. 계정과 키는 필요하면 다시 등록하세요.

원본 첨부 파일, 모델, 계정 키와 앱 본체는 포함되지 않습니다.
manifest.json에는 손상 확인용 파일 목록과 SHA-256 값이 있습니다.
'@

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
        '(?i)https://(?:hooks\.slack(?:-gov)?\.com/services/|chat\.googleapis\.com/v1/spaces/[^\s"]+/messages\?[^\s"]*(?:key|token)=|(?:canary\.|ptb\.)?discord(?:app)?\.com/api/(?:v[0-9]+/)?webhooks/)[^\s"]+',
        '(?i)\b(?:sk-[\w-]{16,}|AKIA[A-Z0-9]{16}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{8,})',
        '(?i)-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[\w.~+/=-]{10,}|https?://[^/\s:@]+:[^/\s@]+@',
        '(?i)(?:password|passwd|pwd|passcode|비밀번호|비번|api[ _-]?key|secret|token|토큰|access[ _-]?key|인증키|api키|cookie)["'']?\s*[:=：]\s*["'']?(?!null\b|false\b|true\b)[^\s,;''"{}\[\]]{4,}'
    )
    $text = [regex]::Replace($text,'\\u([0-9a-fA-F]{4})',{param($m) [char][Convert]::ToInt32($m.Groups[1].Value,16)})
    $text = $text.Replace('\"','"').Replace('\/','/')
    # Only disambiguate explicitly qualified usage counts in the scan copy.
    # Bare tokens, PINs, passwords and every suffix are still inspected.
    $text = [regex]::Replace($text,'((?:답변의|사용한|소모한|사용량|출력|입력)\s+)토큰\s*[:：]\s*[0-9]{1,9}(?=개?(?:\s|[",.!?]|$))','$1사용량')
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
            # Recoverable bytes may be valuable even if the running engine
            # would refuse the store. Never advance LastFullUtc in this case.
            try {
                if (!(Test-Json -Json $text -Schema $memorySchema -ErrorAction Stop)) {
                    $script:memoryReview=$true
                }
            } catch { $script:memoryReview=$true }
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
        $waiting=$false
        $supported=$Bytes.Length -le 16MB
        foreach ($line in $text.Substring(0,$text.Length-1).Split([char]10)) {
            if ([string]::IsNullOrWhiteSpace($line)) { continue }
            $doc=[System.Text.Json.JsonDocument]::Parse($line)
            try {
                if ($doc.RootElement.GetProperty('role').ValueKind -ne 'String' -or
                    $doc.RootElement.GetProperty('content').ValueKind -ne 'String') { throw 'chat' }
                # Keep historical bytes intact even if mobile cannot open them.
                $row=$doc.RootElement
                $role=$row.GetProperty('role').GetString()
                $content=$row.GetProperty('content').GetString()
                $prop=[System.Text.Json.JsonElement]::new()
                $stamp=0L
                if (!$row.TryGetProperty('timestamp',[ref]$prop) -or $prop.ValueKind -ne 'Number' -or
                    !$prop.TryGetInt64([ref]$stamp) -or $stamp -le 0) { $supported=$false }
                $hasFlag=$row.TryGetProperty('proactive',[ref]$prop)
                if ($hasFlag -and $prop.ValueKind -notin @('True','False','Null')) { $supported=$false }
                if ($hasFlag -and $prop.ValueKind -eq 'True') {
                    if ($waiting -or $role -cne 'assistant' -or !$content.Trim() -or $utf.GetByteCount($content) -gt 2048) { $supported=$false }
                } elseif (!$waiting -and $role -ceq 'user') { $waiting=$true }
                elseif ($waiting -and $role -ceq 'assistant') { $waiting=$false }
                else { $supported=$false }
                $messages++
            } finally { $doc.Dispose() }
        }
        if (!$messages) { throw 'empty chat' }
        if ($waiting -or !$supported) { [void]$compat.Add($Name) }
    } else { throw 'unknown entry' }
}
function Get-ChatFiles([string]$Dir) {
    foreach ($file in [Directory]::GetFiles($Dir,'*.jsonl')) {
        $name = [Path]::GetFileName($file)
        if ($name -cnotmatch $chatPattern) { throw 'unexpected transcript' }
        'conversations/'+$name
    }
}
function Read-Snapshot([switch]$OnlyMemory) {
    $root = Get-LocalPath $SourceRoot
    if ($root -eq "$HOME\naia-adk" -and [File]::ReadAllText("$HOME\.naia\adk-path").Trim() -ne $root) { throw 'adk-path' }
    $dir = Get-LocalPath (Join-Path $root 'conversations')
    $storeDir = Get-LocalPath (Join-Path $root 'naia-settings\memory')
    foreach ($d in @($dir,$storeDir)) {
        if ([Directory]::GetFiles($d) -match '\.(sqlite3?|db)(-wal|-shm)?$') { throw 'unexpected database' }
    }
    $chats = @(if (!$OnlyMemory) { Get-ChatFiles $dir | Sort-Object })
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
        if (!$OnlyMemory -and (@(Get-ChatFiles $dir | Sort-Object) -join '|') -cne ($chats -join '|')) { throw 'session list changed' }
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
        @{name=$name;sha256=(Get-Digest $data);data=$data}
    }
}
function Add-ZipItem([ZipArchive]$Zip,[string]$Name,[byte[]]$Data) {
    $stream=$Zip.CreateEntry($Name,[CompressionLevel]::Optimal).Open()
    try { $stream.Write($Data,0,$Data.Length) } finally { $stream.Dispose() }
}
function New-PortableZip($Files,[string]$Created) {
    $buffer=[MemoryStream]::new()
    try {
        $zip=[ZipArchive]::new($buffer,[ZipArchiveMode]::Create,$true,$utf)
        try {
            $items=foreach ($item in $Files) {
                Add-ZipItem $zip $item.name $item.data
                [ordered]@{name=$item.name;size=$item.data.Length;sha256=$item.sha256}
            }
            $note=if($memoryOnly){"부분 백업입니다. 기억과 기본 프로필만 포함합니다. 대화 복원 단계는 건너뛰세요."}
                  elseif($compat.Count){"대화 $($compat.Count)개는 모바일 형식과 맞지 않아 별도 확인이 필요합니다. 원본은 보존했습니다."}
                  else{''}
            $instructions=$utf.GetBytes(([string][char]0xfeff)+$note+[Environment]::NewLine+$helpText)
            Add-ZipItem $zip 'RESTORE.txt' $instructions
            $index=[ordered]@{format='Naia-ZIP-1';created=$Created;files=@($items);instructions=(Get-Digest $instructions);memoryOnly=$memoryOnly}
            Add-ZipItem $zip 'manifest.json' $utf.GetBytes((ConvertTo-Json -InputObject $index -Depth 5))
        } finally { $zip.Dispose() }
        return ,$buffer.ToArray()
    } finally { $buffer.Dispose() }
}
function Read-ZipItem([ZipArchiveEntry]$Entry,[long]$Limit) {
    if(!$Entry -or $Entry.Length -le 0 -or $Entry.Length -gt $Limit){throw 'invalid ZIP entry size'}
    $bytes=[byte[]]::new($Entry.Length)
    $stream=$Entry.Open()
    try {
        $stream.ReadExactly($bytes,0,$bytes.Length)
        if($stream.ReadByte() -ne -1){throw 'size mismatch'}
        return ,$bytes
    } finally { $stream.Dispose() }
}
function Read-PortableZip([byte[]]$Blob) {
    $buffer=[MemoryStream]::new($Blob,$false)
    try {
        $zip=[ZipArchive]::new($buffer,[ZipArchiveMode]::Read,$true,$utf)
        try {
            $manifest=Read-ZipItem $zip.GetEntry('manifest.json') 8MB
            $index=ConvertFrom-Json -AsHashtable -InputObject $utf.GetString($manifest) -Depth 6
            if($index.format -cne 'Naia-ZIP-1' -or $zip.Entries.Count -ne $index.files.Count+2){throw 'invalid ZIP index'}
            $instructions=Read-ZipItem $zip.GetEntry('RESTORE.txt') 64KB
            if((Get-Digest $instructions) -cne $index.instructions){throw 'invalid instructions'}
            $decoded=@{}
            $size=0L
            foreach($item in $index.files){
                $name=$item.name
                if($name -isnot [string] -or $decoded.ContainsKey($name)){throw 'duplicate ZIP entry'}
                if($name -cnotmatch '\A(?:naia-settings/(?:memory/(?:store\.json|workspace-id)|persona-only\.json)|conversations/chat-[0-9]{13}-[a-z0-9]{5}\.jsonl)\z'){throw 'unexpected ZIP path'}
                $bytes=Read-ZipItem $zip.GetEntry($name) (128MB-$size)
                if($bytes.Length -ne $item.size -or (Get-Digest $bytes) -cne $item.sha256){throw 'ZIP checksum'}
                Assert-Entry $name $bytes
                $decoded[$name]=$bytes
                $size+=$bytes.Length
            }
            foreach($required in @($memory,$identity,$persona)){if(!$decoded.ContainsKey($required)){throw 'missing entry'}}
            return @{Files=$decoded;Created=$index.created;TotalBytes=$size;Sha256=(Get-Digest $Blob);MemoryOnly=($index['memoryOnly'] -eq $true)}
        } finally { $zip.Dispose() }
    } finally { $buffer.Dispose() }
}
function Read-Verified([string]$Path) {
    $blob = Read-BytesBounded $Path 192MB
    if($Path -match '\.zip(?:\.partial)?\z'){return Read-PortableZip $blob}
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
        if ([File]::Exists($statusFile)) {
            try {
                $prev=ConvertFrom-Json -AsHashtable -InputObject $utf.GetString((Read-BytesBounded $statusFile 16384))
                $lastFull=if ($prev['LastFullUtc']) { $prev['LastFullUtc'] } elseif ($prev['Result'] -eq 'Verified') { $prev['CreatedUtc'] }
                if ($lastFull -is [datetime]) { $lastFull=$lastFull.ToUniversalTime().ToString('o') }
            } catch { $lastFull=$null }
        }
        $stage='snapshot'
        try { $files = @(Read-Snapshot) }
        catch {
            $reason=switch ($_.Exception.Message) {
                'possible secret' {'sensitive-content'}
                'snapshot size' {'size-or-empty'}
                'incomplete chat' {'incomplete-transcript'}
                default {'snapshot'}
            }
            if (!$KeepMemoryOnFailure -or $Format -ne 'Zip') { throw }
            $compat.Clear()
            $files = @(Read-Snapshot -OnlyMemory)
            $memoryOnly=$true
        }
        $stage='destination'
        if (![Directory]::Exists($Destination)) { throw 'missing directory' }
        $created=[datetime]::UtcNow
        if($Format -eq 'Zip'){
            $stage='zip'
            $blob=New-PortableZip $files $created.ToString('o')
            $name='Naia-'+$created.ToLocalTime().ToString('yyyy-MM-dd_HHmmss')+'-'+[guid]::NewGuid().ToString('N').Substring(0,8)+'.zip'
            if ($memoryOnly) { $name='MemoryOnly-'+$name }
        } else {
            $stage='local-key'
            $key=Get-LocalKey $true
            $marker=Join-Path $StateDir 'initialized'
            if (![Path]::Exists($marker)) { Write-NewFile $marker $utf.GetBytes('1') }
            $stage='encryption'
            foreach($item in $files){$item.data=[Convert]::ToBase64String($item.data)}
            $contents=@{created=$created.ToString('o');files=$files}
            $payload=$utf.GetBytes((ConvertTo-Json -Compress -Depth 6 -InputObject $contents))
            try { $blob=Protect-Payload $payload $key $magic } finally { [Array]::Clear($payload) }
            $name='Naia-'+$created.ToString('yyyyMMdd-HHmmss')+'Z-'+[guid]::NewGuid().ToString('N')+'.naia'
        }
        $stage='write'
        $Archive=[Path]::Combine($Destination,$name)
        $tmp=$Archive+'.partial'
        Write-NewFile $tmp $blob
        $stage='readback'
        $verified=Read-Verified $tmp
        if ($verified.Sha256 -cne (Get-Digest $blob)) { throw 'read-back changed' }
        [File]::Move($tmp,$Archive)
        $stage='status'
        $status=[pscustomobject]@{Result='Verified';Format=$Format;CreatedUtc=$created.ToString('o');File=$name;Conversations=$verified.Files.Count-3;Bytes=$verified.TotalBytes;Sha256=$verified.Sha256}
        if ($memoryReview) {
            $status.Result='ReviewRequired'
            $status | Add-Member NoteProperty Reason 'memory-format'
            $status | Add-Member NoteProperty MemoryOnly $memoryOnly
            Write-Warning '기억 파일의 형식을 확인하세요. 원본은 보관했지만 전체 백업 성공으로 기록하지 않았습니다.'
        } elseif ($memoryOnly) {
            $status.Result='Partial'
            $status | Add-Member NoteProperty Reason $reason
        } else { $lastFull=$status.CreatedUtc }
        $status | Add-Member NoteProperty LastFullUtc $lastFull
        $status | Add-Member NoteProperty MobileReviewCount $compat.Count
        Write-Status $status
        if ($memoryOnly) { Write-Warning '기억만 백업되었습니다. 대화 백업 상태를 확인하세요.' }
        if ($compat.Count) { Write-Warning '보관된 대화 중 모바일에서 열 수 없는 기록이 있습니다.' }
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
    if($Archive -notmatch '\.zip\z'){
        $stage='unlock'
        if ($RecoveryFile) { $key=Read-RecoveryKey $RecoveryFile } else { $key=Get-LocalKey $false }
    }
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
    if ($memoryReview) { Write-Warning '기억 파일은 나이아에서 열리지 않을 수 있습니다. 기존 기억을 교체하지 마세요.' }
    return [pscustomobject]@{Result=($memoryReview ? 'ReviewRequired' : ($Action -eq 'Restore' ? 'Restored' : 'Verified'));CreatedUtc=$verified.Created;Conversations=$verified.Files.Count-3;Bytes=$verified.TotalBytes;Sha256=$verified.Sha256;MobileReviewCount=$compat.Count;MemoryOnly=[bool]$verified['MemoryOnly']}
} catch {
    # Never include a failing JSON line, path, or credentials in console or status.
    if ($Action -eq 'Backup' -and $stage -notin @('input','state','status')) {
        try { Write-Status @{Result='Failed';FailedUtc=[datetime]::UtcNow.ToString('o');Stage=$stage;LastFullUtc=$lastFull;Reason=($stage -eq 'snapshot' ? $reason : $stage)} } catch {}
    }
    throw "Naia backup failed ($stage)."
} finally {
    if ($key) { [Array]::Clear($key) }
}
