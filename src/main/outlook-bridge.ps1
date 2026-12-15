# Pont entre le logiciel et Outlook classique installé sur le poste (automatisation COM).
#
# Le logiciel lance ce script une fois, dans un PowerShell caché, puis lui écrit une
# demande par ligne et lit une réponse par ligne. Chaque ligne est du JSON encodé en
# base64 (UTF-8), pour que les accents passent quelle que soit la page de code de la console.
#   demande : { "id": 1, "cmd": "send", "args": { ... } }
#   réponse : { "id": 1, "ok": true, "value": ... }  ou  { "id": 1, "ok": false, "error": "..." }
#
# Aucun réglage Microsoft n'est nécessaire : Outlook envoie avec le compte déjà configuré
# sur le poste, exactement comme si l'utilisateur cliquait sur « Envoyer ».

$ErrorActionPreference = 'Stop'

# Propriétés MAPI utilisées.
$PS_INTERNET_HEADERS = 'http://schemas.microsoft.com/mapi/string/{00020386-0000-0000-C000-000000000046}/'
$PROP_REF = 'http://schemas.microsoft.com/mapi/string/{00020329-0000-0000-C000-000000000046}/EmailingEtablissementRef'

$olMailItem = 0
$olFolderInbox = 6
$olFolderOutbox = 4
$olFolderSentMail = 5

$script:ol = $null

function Fail([string]$code, [string]$message) {
  throw ('[' + $code + '] ' + $message)
}

function Get-Outlook {
  if ($script:ol) {
    try { $null = $script:ol.Session.CurrentUser.Name; return $script:ol } catch { $script:ol = $null }
  }
  try { $script:ol = [Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application') } catch { $script:ol = $null }
  if (-not $script:ol) {
    try {
      $script:ol = New-Object -ComObject Outlook.Application
    } catch {
      $m = $_.Exception.Message
      if ($m -match '80040154|REGDB_E_CLASSNOTREG|Classe non inscrite|Class not registered') {
        Fail 'OUTLOOK_ABSENT' "Outlook classique n'est pas installé sur cet ordinateur (le « nouvel Outlook » et Outlook sur le web ne permettent pas l'envoi automatique)."
      }
      if ($m -match '80080005|CO_E_SERVER_EXEC_FAILURE') {
        Fail 'OUTLOOK_DROITS' "Outlook est ouvert « en tant qu'administrateur » ou avec un autre compte Windows : fermez Outlook, rouvrez-le normalement, puis réessayez."
      }
      Fail 'OUTLOOK_ABSENT' ("Impossible d'ouvrir Outlook : " + $m)
    }
  }
  $ns = $script:ol.GetNamespace('MAPI')
  try { $ns.Logon() } catch { }
  return $script:ol
}

function Get-SmtpOfAddressEntry($ae) {
  if (-not $ae) { return '' }
  try {
    if ($ae.Type -eq 'EX') {
      $u = $ae.GetExchangeUser()
      if ($u) { return [string]$u.PrimarySmtpAddress }
    }
  } catch { }
  return [string]$ae.Address
}

function Get-CurrentSmtp($ns) {
  return (Get-SmtpOfAddressEntry $ns.CurrentUser.AddressEntry)
}

function Find-Account($ns, [string]$mailbox) {
  foreach ($a in $ns.Accounts) {
    if ([string]$a.SmtpAddress -ieq $mailbox) { return $a }
  }
  return $null
}

function Set-ComProperty($obj, [string]$name, $value) {
  # Certaines propriétés (SendUsingAccount) ne se règlent pas avec « = » depuis PowerShell.
  [void]$obj.GetType().InvokeMember($name, [Reflection.BindingFlags]::SetProperty, $null, $obj, @($value))
}

function Get-MailboxFolder($ns, [string]$mailbox, [int]$folderType) {
  $acct = Find-Account $ns $mailbox
  if ($acct) { return $acct.DeliveryStore.GetDefaultFolder($folderType) }
  if ((Get-CurrentSmtp $ns) -ieq $mailbox) { return $ns.GetDefaultFolder($folderType) }
  $r = $ns.CreateRecipient($mailbox)
  [void]$r.Resolve()
  if (-not $r.Resolved) {
    Fail 'BOITE_INCONNUE' "Adresse inconnue de Microsoft 365 : $mailbox. Vérifiez l'adresse de l'entité."
  }
  try {
    return $ns.GetSharedDefaultFolder($r, $folderType)
  } catch {
    Fail 'BOITE_DROITS' "Outlook n'a pas accès à la boîte $mailbox. Ajoutez-la dans Outlook (elle doit apparaître dans la liste des dossiers à gauche) ou utilisez votre propre adresse."
  }
}

# ---------------------------------------------------------------------------
# Commandes

function Cmd-Status($a) {
  $ol = Get-Outlook
  $ns = $ol.Session
  $accounts = @()
  foreach ($acc in $ns.Accounts) {
    if ($acc.SmtpAddress) { $accounts += [string]$acc.SmtpAddress }
  }
  return @{
    version  = [string]$ol.Version
    name     = [string]$ns.CurrentUser.Name
    smtp     = (Get-CurrentSmtp $ns)
    accounts = $accounts
  }
}

function Cmd-Send($a) {
  $ol = Get-Outlook
  $ns = $ol.Session
  $m = $ol.CreateItem($olMailItem)
  try {
    $m.Subject = [string]$a.subject
    $m.HTMLBody = [string]$a.html
    $to = [string]$a.to
    $name = ([string]$a.toName) -replace '[;,<>"]', ' '
    $name = $name.Trim()
    if ($name) { $to = "$name <$to>" }
    $r = $m.Recipients.Add($to)
    $r.Type = 1
    if (-not $m.Recipients.ResolveAll()) {
      Fail 'ADRESSE' ("Adresse refusée par Outlook : " + [string]$a.to)
    }

    $mailbox = [string]$a.mailbox
    $acct = Find-Account $ns $mailbox
    if ($acct) {
      Set-ComProperty $m 'SendUsingAccount' $acct
    } elseif ($mailbox -and ((Get-CurrentSmtp $ns) -ine $mailbox)) {
      # Boîte partagée : envoi « en tant que » (ou « de la part de ») si les droits existent.
      $m.SentOnBehalfOfName = $mailbox
    }

    $pa = $m.PropertyAccessor
    if ($a.ref) { $pa.SetProperty($PROP_REF, [string]$a.ref) }
    foreach ($h in @($a.headers)) {
      if ($h -and $h.name) {
        try { $pa.SetProperty($PS_INTERNET_HEADERS + [string]$h.name, [string]$h.value) } catch { }
      }
    }

    $m.Send()
  } catch {
    try { $m.Delete() } catch { }
    throw
  }
  return $true
}

function Search-Ref($folder, [string]$ref) {
  if (-not $folder) { return $false }
  $safe = $ref -replace "'", "''"
  $filter = '@SQL="' + $PROP_REF + '" = ''' + $safe + ''''
  try {
    $found = $folder.Items.Restrict($filter)
    return ($found.Count -gt 0)
  } catch {
    return $false
  }
}

function Cmd-Find($a) {
  # Cherche un e-mail déjà remis à Outlook (boîte d'envoi ou éléments envoyés) par sa référence.
  $ol = Get-Outlook
  $ns = $ol.Session
  $ref = [string]$a.ref
  $folders = @($ns.GetDefaultFolder($olFolderOutbox), $ns.GetDefaultFolder($olFolderSentMail))
  $acct = Find-Account $ns ([string]$a.mailbox)
  if ($acct) {
    try { $folders += $acct.DeliveryStore.GetDefaultFolder($olFolderOutbox) } catch { }
    try { $folders += $acct.DeliveryStore.GetDefaultFolder($olFolderSentMail) } catch { }
  }
  foreach ($f in $folders) {
    if (Search-Ref $f $ref) { return $true }
  }
  return $false
}

function Cmd-Outbox($a) {
  # Nombre d'e-mails encore dans la boîte d'envoi (pas encore partis vers Microsoft 365).
  $ol = Get-Outlook
  $ns = $ol.Session
  $n = $ns.GetDefaultFolder($olFolderOutbox).Items.Count
  foreach ($acc in $ns.Accounts) {
    try {
      $o = $acc.DeliveryStore.GetDefaultFolder($olFolderOutbox)
      if ($o.EntryID -ne $ns.GetDefaultFolder($olFolderOutbox).EntryID) { $n += $o.Items.Count }
    } catch { }
  }
  return $n
}

function Get-SenderSmtp($item) {
  try {
    if ($item.SenderEmailType -eq 'EX') {
      $s = Get-SmtpOfAddressEntry $item.Sender
      if ($s) { return $s }
    }
    return [string]$item.SenderEmailAddress
  } catch { return '' }
}

function Cmd-Inbox($a) {
  # Liste les messages non lus de la boîte de réception (50 au plus).
  $ol = Get-Outlook
  $ns = $ol.Session
  $inbox = Get-MailboxFolder $ns ([string]$a.mailbox) $olFolderInbox
  $items = $inbox.Items.Restrict('[UnRead] = True')
  $out = @()
  $it = $items.GetFirst()
  while ($it -and $out.Count -lt 50) {
    $received = ''
    try { $received = $it.ReceivedTime.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') } catch {
      try { $received = $it.CreationTime.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') } catch { }
    }
    $body = ''
    try { $body = [string]$it.Body } catch { }
    if ($body.Length -gt 20000) { $body = $body.Substring(0, 20000) }
    $out += @{
      id       = [string]$it.EntryID
      store    = [string]$inbox.StoreID
      subject  = [string]$it.Subject
      from     = (Get-SenderSmtp $it)
      received = $received
      body     = $body
    }
    $it = $items.GetNext()
  }
  return ,$out
}

function Cmd-Done($a) {
  # Marque lus et range dans « Traité par le logiciel » (sous-dossier de la boîte de réception).
  $ol = Get-Outlook
  $ns = $ol.Session
  $inbox = Get-MailboxFolder $ns ([string]$a.mailbox) $olFolderInbox
  $name = [string]$a.folder
  $target = $null
  foreach ($f in $inbox.Folders) { if ($f.Name -eq $name) { $target = $f } }
  if (-not $target) { $target = $inbox.Folders.Add($name) }
  $n = 0
  foreach ($id in @($a.ids)) {
    try {
      $it = $ns.GetItemFromID([string]$id, [string]$inbox.StoreID)
      $it.UnRead = $false
      $it.Save()
      [void]$it.Move($target)
      $n++
    } catch { }
  }
  return $n
}

# ---------------------------------------------------------------------------
# Boucle principale

function Write-Reply($obj) {
  $json = ConvertTo-Json -InputObject $obj -Depth 6 -Compress
  [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
  [Console]::Out.Flush()
}

Write-Reply @{ id = 0; ok = $true; value = 'pret' }

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if (-not $line) { continue }
  $id = 0
  try {
    $req = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)) | ConvertFrom-Json
    $id = $req.id
    $value = switch ([string]$req.cmd) {
      'status' { Cmd-Status $req.args }
      'send'   { Cmd-Send $req.args }
      'find'   { Cmd-Find $req.args }
      'outbox' { Cmd-Outbox $req.args }
      'inbox'  { ,(Cmd-Inbox $req.args) }
      'done'   { Cmd-Done $req.args }
      'quit'   { exit 0 }
      default  { Fail 'COMMANDE' ("Commande inconnue : " + [string]$req.cmd) }
    }
    Write-Reply @{ id = $id; ok = $true; value = $value }
  } catch {
    $msg = $_.Exception.Message
    if ($_.Exception.InnerException) { $msg = $_.Exception.InnerException.Message }
    Write-Reply @{ id = $id; ok = $false; error = [string]$msg }
  }
}
