# qqnt_decrypt.ps1 -- decrypt a QQ NT database container into a readable SQLite file.
#
# READ ONLY with respect to the source: the source file is opened for reading only and the
# result is written to a NEW file. Never modifies QQ's own data.
#
# On-disk layout (verified on QQ NT 9.9.35-52892, 21 databases):
#   [0, 1024)          QQ container header (plaintext, decoy "SQLite header 3" magic)
#   [1024, +16)        per-database SQLCipher salt (plaintext)
#   then N x 4096-byte SQLCipher pages. Page 1's ciphertext starts after the salt.
#   Per page: [ciphertext][16-byte IV][HMAC][padding] -- here the crypto reserve is 48 bytes
#   (16 IV + 20 HMAC-SHA1 + 12 padding), so:
#       page 1 : ciphertext = 4096 - 48 - 16 = 4032 bytes
#       page n : ciphertext = 4096 - 48      = 4048 bytes
#   Reconstructed page 1 = "SQLite format 3\0" + decrypted(4032)  (the salt replaced the magic).
#
# IMPORTANT: keep this file ASCII-only. Windows PowerShell 5.1 reads .ps1 as ANSI unless the
# file has a UTF-8 BOM, so non-ASCII characters here can corrupt parsing.
param(
    [Parameter(Mandatory = $true)][string]$DbPath,
    [Parameter(Mandatory = $true)][string]$KeyHex,
    [Parameter(Mandatory = $true)][string]$OutPath,
    [int]$PageSize = 4096,
    [int]$HeaderSize = 1024,
    [int]$Reserve = 48,
    [int]$HmacSize = 20,
    [int]$FastIter = 2,
    [int]$MaxPages = 0,
    [switch]$BigEndianPgno,
    [switch]$FixReservedByte,
    [switch]$SkipVerify
)
$ErrorActionPreference = 'Stop'

function ConvertFrom-Hex([string]$hex) {
    $out = New-Object byte[] ($hex.Length / 2)
    for ($i = 0; $i -lt $out.Length; $i++) { $out[$i] = [Convert]::ToByte($hex.Substring($i * 2, 2), 16) }
    return $out
}

$bytes = [System.IO.File]::ReadAllBytes($DbPath)
if ($bytes.Length -lt ($HeaderSize + $PageSize)) { throw "file too short to be a QQ container" }
$payloadSize = $bytes.Length - $HeaderSize
if (($payloadSize % $PageSize) -ne 0) { throw "payload $payloadSize is not a multiple of page size $PageSize" }

$pageCount = [int]($payloadSize / $PageSize)
$processCount = $pageCount
if ($MaxPages -gt 0 -and $MaxPages -lt $pageCount) { $processCount = $MaxPages }

$salt = New-Object byte[] 16
[Array]::Copy($bytes, $HeaderSize, $salt, 0, 16)

$encKey = ConvertFrom-Hex $KeyHex
if ($encKey.Length -ne 32) { throw "raw key must be 32 bytes (64 hex chars), got $($encKey.Length)" }

# mac_key = PBKDF2-HMAC-SHA512(enc_key, salt XOR 0x3a, 2, 32)
$maskedSalt = New-Object byte[] 16
for ($i = 0; $i -lt 16; $i++) { $maskedSalt[$i] = $salt[$i] -bxor 0x3a }
$kdf = New-Object System.Security.Cryptography.Rfc2898DeriveBytes($encKey, $maskedSalt, $FastIter, [System.Security.Cryptography.HashAlgorithmName]::SHA512)
$macKey = $kdf.GetBytes(32)
$hmacAlg = New-Object System.Security.Cryptography.HMACSHA1
$hmacAlg.Key = $macKey

$aes = [System.Security.Cryptography.Aes]::Create()
$aes.Mode = [System.Security.Cryptography.CipherMode]::CBC
$aes.Padding = [System.Security.Cryptography.PaddingMode]::None
$aes.Key = $encKey

$out = New-Object byte[] $bytes.Length
$verified = 0
$failed = 0
$sqliteMagic = [System.Text.Encoding]::ASCII.GetBytes("SQLite format 3`0")
$tailPad = New-Object byte[] $Reserve

for ($p = 1; $p -le $processCount; $p++) {
    $srcOff = $HeaderSize + ($p - 1) * $PageSize
    $dstOff = ($p - 1) * $PageSize

    $saltLen = 0
    if ($p -eq 1) { $saltLen = 16 }

    $cipherLen = $PageSize - $Reserve - $saltLen
    $ivOff = $srcOff + $saltLen + $cipherLen

    $cipher = New-Object byte[] $cipherLen
    [Array]::Copy($bytes, $srcOff + $saltLen, $cipher, 0, $cipherLen)
    $iv = New-Object byte[] 16
    [Array]::Copy($bytes, $ivOff, $iv, 0, 16)

    if (-not $SkipVerify) {
        $stored = New-Object byte[] $HmacSize
        [Array]::Copy($bytes, ($srcOff + $PageSize - $HmacSize), $stored, 0, $HmacSize)
        $pgno = New-Object byte[] 4
        if ($BigEndianPgno) {
            $pgno[0] = ($p -shr 24) -band 0xFF; $pgno[1] = ($p -shr 16) -band 0xFF
            $pgno[2] = ($p -shr 8) -band 0xFF;  $pgno[3] = $p -band 0xFF
        } else {
            $pgno[3] = ($p -shr 24) -band 0xFF; $pgno[2] = ($p -shr 16) -band 0xFF
            $pgno[1] = ($p -shr 8) -band 0xFF;  $pgno[0] = $p -band 0xFF
        }
        $buf = New-Object byte[] ($cipherLen + 16 + 4)
        [Array]::Copy($cipher, 0, $buf, 0, $cipherLen)
        [Array]::Copy($iv, 0, $buf, $cipherLen, 16)
        [Array]::Copy($pgno, 0, $buf, $cipherLen + 16, 4)
        $calc = $hmacAlg.ComputeHash($buf)
        $same = $true
        for ($i = 0; $i -lt $HmacSize; $i++) { if ($calc[$i] -ne $stored[$i]) { $same = $false; break } }
        if ($same) { $verified++ } else { $failed++ }
    }

    $aes.IV = $iv
    $dec = $aes.CreateDecryptor()
    $plain = $dec.TransformFinalBlock($cipher, 0, $cipherLen)
    $dec.Dispose()

    if ($p -eq 1) {
        [Array]::Copy($sqliteMagic, 0, $out, $dstOff, 16)
        [Array]::Copy($plain, 0, $out, $dstOff + 16, $plain.Length)
    } else {
        [Array]::Copy($plain, 0, $out, $dstOff, $plain.Length)
    }
    [Array]::Copy($tailPad, 0, $out, ($dstOff + $PageSize - $Reserve), $Reserve)
}
$aes.Dispose()

# The decrypted SQLite header declares 80 reserved bytes per page, while the crypto reserve
# here is 48. SQLite would ignore the last 32 bytes of every page if we left it at 80, so when
# asked we patch the header's reserved-space byte to match the real usable size.
if ($FixReservedByte) { $out[20] = [byte]$Reserve }

# Self-validation of the reconstructed page 1: if the key or any layout parameter were wrong,
# these fields would not line up. This is the machine-checkable "the key is right" judgement.
$headerOk = $false
$headerPageSize = 0
$headerDbPages = 0
$headerSchemaFormat = 0
$headerReserved = 0
if ($out.Length -ge 100) {
    $headerPageSize = ([int]$out[16] * 256) + [int]$out[17]
    $headerReserved = [int]$out[20]
    $headerDbPages = ([int64]$out[28] * 16777216) + ([int64]$out[29] * 65536) + ([int64]$out[30] * 256) + [int64]$out[31]
    $headerSchemaFormat = ([int64]$out[44] * 16777216) + ([int64]$out[45] * 65536) + ([int64]$out[46] * 256) + [int64]$out[47]
    $headerOk = (
        $headerPageSize -eq $PageSize -and
        [int]$out[21] -eq 64 -and [int]$out[22] -eq 32 -and [int]$out[23] -eq 32 -and
        $headerSchemaFormat -eq 4 -and
        $headerDbPages -gt 0
    )
}

if ($processCount -eq $pageCount) {
    [System.IO.File]::WriteAllBytes($OutPath, $out)
} else {
    $partial = New-Object byte[] ($HeaderSize + $processCount * $PageSize)
    [Array]::Copy($out, 0, $partial, 0, $partial.Length)
    [System.IO.File]::WriteAllBytes($OutPath, $partial)
}

$summary = [ordered]@{
    pages       = $pageCount
    processed   = $processCount
    hmacOk      = $verified
    hmacFailed  = $failed
    reserved    = $Reserve
    fixedByte   = [bool]$FixReservedByte
    outBytes    = (Get-Item $OutPath).Length
    headerOk    = $headerOk
    headerPageSize     = $headerPageSize
    headerDbPages      = $headerDbPages
    headerSchemaFormat = $headerSchemaFormat
    headerReserved     = $headerReserved
}
$summary | ConvertTo-Json -Compress
