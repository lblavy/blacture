param(
  [ValidateRange(1, [long]::MaxValue)]
  [long]$AfterRecordId
)

$ErrorActionPreference = 'Stop'
try {
  $head = Get-WinEvent -LogName Security -MaxEvents 1
} catch [UnauthorizedAccessException] {
  throw 'Lecture du journal Sécurité refusée. Ouvrir PowerShell en administrateur pour la lecture seule du journal.'
}

if (-not $PSBoundParameters.ContainsKey('AfterRecordId')) {
  [pscustomobject]@{ RecordId = $head.RecordId } | ConvertTo-Json -Compress
  return
}

if ($head.RecordId -lt $AfterRecordId) {
  throw 'Le journal Sécurité a été réinitialisé depuis le relevé initial.'
}

$window = "*[System[(EventID=4625 or EventID=4740) and EventRecordID > $AfterRecordId and EventRecordID <= $($head.RecordId)]]"
$events = @()
try {
  $events = @(Get-WinEvent -LogName Security -FilterXPath $window)
} catch {
  if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound,*') { throw }
}

$chromeFailures = 0
$chromeWrongPassword = 0
$lockouts = 0
foreach ($event in $events) {
  if ($event.Id -eq 4740) {
    $lockouts += 1
    continue
  }
  $data = ([xml]$event.ToXml()).Event.EventData.Data
  $processName = ($data | Where-Object Name -eq 'ProcessName').'#text'
  if ($processName -notmatch '(?i)(^|[\\/])chrome\.exe$') { continue }
  $chromeFailures += 1
  $subStatus = ($data | Where-Object Name -eq 'SubStatus').'#text'
  if ($subStatus -eq '0xC000006A') { $chromeWrongPassword += 1 }
}

[pscustomobject]@{
  AfterRecordId = $AfterRecordId
  ThroughRecordId = $head.RecordId
  Chrome4625 = $chromeFailures
  ChromeWrongPassword4625 = $chromeWrongPassword
  Lockouts4740 = $lockouts
} | ConvertTo-Json -Compress
