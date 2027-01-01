param(
    [string]$Source = "frontend/public/logo.png"
)

$ErrorActionPreference = "Stop"

$workspace = (Resolve-Path ".").Path
$sourcePath = Join-Path $workspace $Source
if (-not (Test-Path $sourcePath)) {
    throw "No se encontró el logo de origen: $sourcePath"
}

Add-Type -AssemblyName System.Drawing

$src = [System.Drawing.Bitmap]::FromFile($sourcePath)

function New-SolidIcon {
    param(
        [string]$RelativePath,
        [int]$Size,
        [string]$BackgroundHex,
        [double]$LogoScale
    )

    $bitmap = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

    $background = [System.Drawing.ColorTranslator]::FromHtml($BackgroundHex)
    $graphics.Clear($background)

    $logoSize = [int]($Size * $LogoScale)
    $offset = [int](($Size - $logoSize) / 2)
    $destRect = New-Object System.Drawing.Rectangle($offset, $offset, $logoSize, $logoSize)
    $srcRect = New-Object System.Drawing.Rectangle(0, 0, $src.Width, $src.Height)
    $graphics.DrawImage($src, $destRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)

    $fullPath = Join-Path $workspace $RelativePath
    $directory = Split-Path $fullPath -Parent
    if ($directory -and -not (Test-Path $directory)) {
        New-Item -ItemType Directory -Path $directory -Force | Out-Null
    }
    $bitmap.Save($fullPath, [System.Drawing.Imaging.ImageFormat]::Png)

    $graphics.Dispose()
    $bitmap.Dispose()
}

function New-TransparentForeground {
    param(
        [string]$RelativePath,
        [int]$Size,
        [double]$LogoScale
    )

    $bitmap = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $graphics.Clear([System.Drawing.Color]::Transparent)

    $logoSize = [int]($Size * $LogoScale)
    $offset = [int](($Size - $logoSize) / 2)
    $destRect = New-Object System.Drawing.Rectangle($offset, $offset, $logoSize, $logoSize)
    $srcRect = New-Object System.Drawing.Rectangle(0, 0, $src.Width, $src.Height)
    $graphics.DrawImage($src, $destRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)

    $fullPath = Join-Path $workspace $RelativePath
    $directory = Split-Path $fullPath -Parent
    if ($directory -and -not (Test-Path $directory)) {
        New-Item -ItemType Directory -Path $directory -Force | Out-Null
    }
    $bitmap.Save($fullPath, [System.Drawing.Imaging.ImageFormat]::Png)

    $graphics.Dispose()
    $bitmap.Dispose()
}

$brandBackground = "#0b0f19"

# Iconos PWA
New-SolidIcon -RelativePath "frontend/public/icons/icon-192.png" -Size 192 -BackgroundHex $brandBackground -LogoScale 0.78
New-SolidIcon -RelativePath "frontend/public/icons/icon-512.png" -Size 512 -BackgroundHex $brandBackground -LogoScale 0.78
New-SolidIcon -RelativePath "frontend/public/icons/apple-touch-icon.png" -Size 180 -BackgroundHex $brandBackground -LogoScale 0.80

# Copias raíz que usa el HTML antiguo y algunos clientes
Copy-Item (Join-Path $workspace "frontend/public/icons/icon-192.png") (Join-Path $workspace "frontend/public/icon-192.png") -Force
Copy-Item (Join-Path $workspace "frontend/public/icons/icon-512.png") (Join-Path $workspace "frontend/public/icon-512.png") -Force
Copy-Item (Join-Path $workspace "frontend/public/icons/apple-touch-icon.png") (Join-Path $workspace "frontend/public/apple-touch-icon.png") -Force

# Iconos de Android (launcher legacy + adaptive foreground)
$androidDensities = @(
    @{ Name = "mdpi";    Launcher = 48;  Foreground = 108 },
    @{ Name = "hdpi";    Launcher = 72;  Foreground = 162 },
    @{ Name = "xhdpi";   Launcher = 96;  Foreground = 216 },
    @{ Name = "xxhdpi";  Launcher = 144; Foreground = 324 },
    @{ Name = "xxxhdpi"; Launcher = 192; Foreground = 432 }
)

foreach ($density in $androidDensities) {
    $base = "frontend/android/app/src/main/res/mipmap-$($density.Name)"
    New-SolidIcon -RelativePath "$base/ic_launcher.png" -Size $density.Launcher -BackgroundHex $brandBackground -LogoScale 0.72
    New-SolidIcon -RelativePath "$base/ic_launcher_round.png" -Size $density.Launcher -BackgroundHex $brandBackground -LogoScale 0.72
    New-TransparentForeground -RelativePath "$base/ic_launcher_foreground.png" -Size $density.Foreground -LogoScale 0.62
}

$src.Dispose()

Write-Output "Iconos generados correctamente desde $Source"
