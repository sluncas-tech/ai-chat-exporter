# Sync the worktree containing this script after a commit made directly on GitHub.
# Usage: .\sync-github.ps1
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
# Git uses nonzero exit codes for expected outcomes (e.g. differing files).
$PSNativeCommandUseErrorActionPreference = $false
$repo = $PSScriptRoot

function Invoke-Git {
    & git -C $repo @args
    if ($LASTEXITCODE -ne 0) {
        throw "Git selhal (exit $LASTEXITCODE): $args"
    }
}

try {
    if (-not (Test-Path -LiteralPath (Join-Path $repo '.git'))) {
        throw "Worktree nebyl nalezen: $repo"
    }
    $branch = Invoke-Git symbolic-ref --quiet --short HEAD
    $remote = Invoke-Git remote get-url origin
    if ($remote -notin @('https://github.com/sluncas-tech/ai-chat-exporter.git', 'https://github.com/sluncas-tech/ai-chat-exporter', 'git@github.com:sluncas-tech/ai-chat-exporter.git')) {
        throw "Neocekavany origin: $remote"
    }

    Write-Host "Worktree: $repo | vetev: $branch"
    Invoke-Git fetch origin
    $target = Invoke-Git rev-parse --verify "refs/remotes/origin/$branch"
    $current = Invoke-Git rev-parse HEAD
    Write-Host "Lokalni commit: $current"
    Write-Host "GitHub commit:  $target"

    if ($current -eq $target) {
        Write-Host 'Commit je jiz synchronizovany.'
        Invoke-Git status
        return
    }

    # Never discard local commits or follow a rewritten remote history.
    & git -C $repo merge-base --is-ancestor $current $target
    if ($LASTEXITCODE -ne 0) {
        throw 'Historie se rozchazi nebo je lokalni vetev napred. Synchronizace zastavena.'
    }
    foreach ($marker in @('MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer')) {
        $markerPath = Invoke-Git rev-parse --path-format=absolute --git-path $marker
        if (Test-Path -LiteralPath $markerPath) {
            throw "Probiha jina operace Gitu ($marker). Synchronizace zastavena."
        }
    }

    $status = @(Invoke-Git status --porcelain --untracked-files=normal)
    if ($status.Count -eq 0) {
        # Clean checkout: actually download and apply any new file contents.
        Invoke-Git merge --ff-only $target
    }
    else {
        & git -C $repo diff --cached --quiet --
        if ($LASTEXITCODE -ne 0) {
            throw 'V indexu jsou pripravene zmeny (staged). Synchronizace zastavena.'
        }

        # A file deleted on GitHub must not remain locally as an untracked file.
        $deleted = @(Invoke-Git -c core.quotepath=false diff --no-renames --name-only --diff-filter=D $current $target --)
        foreach ($file in $deleted) {
            if (Test-Path -LiteralPath (Join-Path $repo $file)) {
                throw "Soubor smazany na GitHubu stale existuje lokalne: $file"
            }
        }

        # Check the files against the target tree without changing the real index.
        # This allows new files from a remote commit that already exist locally.
        $tempIndex = Join-Path ([System.IO.Path]::GetTempPath()) ("ai-chat-exporter-sync-" + [guid]::NewGuid().ToString('N') + ".idx")
        $oldIndex = $env:GIT_INDEX_FILE
        try {
            $env:GIT_INDEX_FILE = $tempIndex
            Invoke-Git read-tree $target
            & git -C $repo diff --quiet --
            $match = ($LASTEXITCODE -eq 0)
        }
        finally {
            $env:GIT_INDEX_FILE = $oldIndex
            if (Test-Path -LiteralPath $tempIndex) {
                Remove-Item -LiteralPath $tempIndex
            }
        }
        if (-not $match) {
            Invoke-Git status
            throw 'Lokalni soubory neodpovidaji GitHub commitu. Synchronizace zastavena, soubory zustaly beze zmeny.'
        }

        # The target content already exists locally: just align HEAD and the index.
        Invoke-Git reset --mixed $target
    }
    Invoke-Git status
    Write-Host 'Synchronizace dokoncena.' -ForegroundColor Green
}
catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
