param([string]$OutputPath)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if ([string]::IsNullOrWhiteSpace($OutputPath)) {
    $archive = Join-Path $root 'dist\Pesquisa-de-Atas-Windows.zip'
} else {
    $archive = [System.IO.Path]::GetFullPath($OutputPath)
}
$output = Split-Path -Parent $archive
if (Test-Path -LiteralPath $archive) {
    throw "O arquivo $archive já existe. Mova-o antes de gerar outro pacote."
}
if (-not (Test-Path -LiteralPath (Join-Path $root 'node_modules\next'))) {
    throw 'As dependências de desenvolvimento precisam estar instaladas antes de gerar o pacote.'
}
$node = (Get-Command node.exe -ErrorAction Stop).Source
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'Compilador do .NET Framework não encontrado.' }

$work = Join-Path $env:TEMP ("atas-build-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
$build = Join-Path $work 'build'
$package = Join-Path $work 'Pesquisa de Atas'
New-Item -ItemType Directory -Path $build, $package | Out-Null
try {
    foreach ($entry in @('src', 'public', 'package.json', 'next.config.ts', 'postcss.config.mjs', 'tsconfig.json')) {
        Copy-Item -LiteralPath (Join-Path $root $entry) -Destination $build -Recurse
    }
    & robocopy.exe (Join-Path $root 'node_modules') (Join-Path $build 'node_modules') /E /MT:8 /NFL /NDL /NJH /NJS /NP
    if ($LASTEXITCODE -ge 8) { throw 'Não foi possível copiar as dependências para a compilação.' }
    $oldBuild = $env:ATAS_DESKTOP_BUILD
    $oldTls = $env:NODE_TLS_REJECT_UNAUTHORIZED
    try {
        $env:ATAS_DESKTOP_BUILD = '1'
        Remove-Item Env:NODE_TLS_REJECT_UNAUTHORIZED -ErrorAction SilentlyContinue
        Push-Location $build
        try {
            & npm.cmd run build -- --webpack
            if ($LASTEXITCODE -ne 0) { throw 'A compilação do aplicativo falhou.' }
        } finally { Pop-Location }
    } finally {
        $env:ATAS_DESKTOP_BUILD = $oldBuild
        $env:NODE_TLS_REJECT_UNAUTHORIZED = $oldTls
    }
    $standalone = Join-Path $build '.next\standalone'
    if (-not (Test-Path -LiteralPath (Join-Path $standalone 'server.js'))) { throw 'A versão portátil não foi gerada.' }
    if (Get-ChildItem -LiteralPath $standalone -Recurse -Force -Attributes ReparsePoint) {
        throw 'A compilação contém links locais e não pode ser distribuída com segurança.'
    }
    $app = Join-Path $package 'aplicativo'
    Copy-Item -LiteralPath $standalone -Destination $app -Recurse
    Copy-Item -LiteralPath (Join-Path $build '.next\static') -Destination (Join-Path $app '.next\static') -Recurse
    Copy-Item -LiteralPath (Join-Path $build 'public') -Destination (Join-Path $app 'public') -Recurse
    New-Item -ItemType Directory -Path (Join-Path $package 'runtime') | Out-Null
    Copy-Item -LiteralPath $node -Destination (Join-Path $package 'runtime\node.exe')
    Copy-Item -LiteralPath (Join-Path $root 'desktop\LEIA-ME.txt') -Destination $package
    & $compiler /nologo /target:winexe "/out:$package\Abrir Pesquisa de Atas.exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll (Join-Path $root 'desktop\Iniciar.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível criar o iniciador do Windows.' }
    $check = Start-Process -FilePath (Join-Path $package 'Abrir Pesquisa de Atas.exe') -ArgumentList '--verificar' -PassThru -Wait
    if ($check.ExitCode -ne 0) {
        $diagnostics = Join-Path $package 'verificacao.log'
        if (Test-Path -LiteralPath $diagnostics) { Get-Content -LiteralPath $diagnostics | Write-Output }
        throw 'A verificação do pacote portátil falhou.'
    }
    New-Item -ItemType Directory -Path $output -Force | Out-Null
    Compress-Archive -LiteralPath $package -DestinationPath $archive -CompressionLevel Optimal
    Write-Output "Pacote criado e verificado: $archive"
} finally {
    if (Test-Path -LiteralPath $work) {
        $resolvedWork = (Resolve-Path -LiteralPath $work).Path
        Remove-Item -LiteralPath $resolvedWork -Recurse -Force -ErrorAction Continue
    }
}
