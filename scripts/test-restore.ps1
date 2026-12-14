# Disposable PostgreSQL 18 only. No remote connection string, credentials or data.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$parent = Join-Path $root 'outputs'
$null = New-Item -ItemType Directory -Path $parent -Force
if ((Get-Item -LiteralPath $parent).LinkType) { throw 'Expected a local outputs directory' }
$run = Join-Path $parent ('restore-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $run
$oldPassword = $env:PGPASSWORD
$oldOptions = $env:PGOPTIONS
$oldService = $env:PGSERVICE
$oldHost = $env:PGHOSTADDR
$env:PGHOSTADDR = '127.0.0.1'
$env:PGSERVICE = $null
$env:PGOPTIONS = '-c plpgsql.check_asserts=on'
$checks = [ordered]@{
    payroll = "assert jsonb_array_length(payroll_review_inputs('2026-12'))=2; assert (select count(*) from released_payslips where month_year='2026-12')>0;"
    documents = "assert (select count(*) from employee_documents)=0;"
    performance = "assert (select count(*) from performance_goals)=0;"
    recruitment = "assert (select count(*) from jobs)=0; assert recruitment_scope() is null;"
    assistant = "assert my_assistant_summary('annual') @> '{`"approved`":0,`"pending`":15}';"
}
# Stable logical signature of every synthetic table and its rows.
$fingerprint = @'
select format('select %L, count(*), md5(coalesce(string_agg(to_jsonb(r)::text, '','' order by to_jsonb(r)::text),'''')) from %I.%I r;',
    schemaname||'.'||tablename,schemaname,tablename)
from pg_tables where schemaname in ('public','auth') order by schemaname,tablename
\gexec
'@
function Get-FixtureSignature([string]$database) {
    $schema = pg_dump @connection --schema-only --dbname $database |
        Where-Object { $_ -notmatch '^\\(un)?restrict ' } |
        ForEach-Object {
            # PostgreSQL can move a varchar[] -> text[] cast to the individual
            # literals on restore. Normalize only these constant string arrays.
            $_ -creplace "\(ARRAY\[((?:'[A-Z_]+'::character varying(?:, )?)+)\]\)::text\[\]", {
                'ARRAY[' + ($_.Groups[1].Value -creplace "('[A-Z_]+'::character varying)", '($1)::text') + ']'
            }
        }
    $rows = $fingerprint | psql @connection -X -qAt -v ON_ERROR_STOP=1 -d $database
    if (!$rows -or !$schema) { throw 'Empty restore signature' }
    return (($schema + $rows) -join "`n")
}
try {
    foreach ($name in $checks.Keys) {
        $cluster = Join-Path $run $name
        $pass = Join-Path $run 'bootstrap.txt'
        $env:PGPASSWORD = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
        [IO.File]::WriteAllText($pass,$env:PGPASSWORD)
        try {
            initdb -D $cluster -U "$($name)_fixture" -A scram-sha-256 --pwfile=$pass --encoding=UTF8 --locale=C --no-sync | Out-Null
        } finally { [IO.File]::WriteAllText($pass,'') }
        $port = Get-Random -Minimum 57400 -Maximum 57500
        $connection = @('-h','127.0.0.1','-p',"$port",'-U',"$($name)_fixture",'-w')
        $dump = Join-Path $run "$name.dump"
        $log = Join-Path $cluster 'server.log'
        # Avoid a PowerShell pipeline. On Windows the server can inherit its write handle.
        try { pg_ctl -D $cluster -l $log -o "-h 127.0.0.1 -p $port" -s -w start }
        catch { Get-Content -LiteralPath $log -Tail 8; throw }
        try {
            psql @connection -X -q -v ON_ERROR_STOP=1 -d postgres -f (Join-Path $root "tests/$name-database.sql") | Out-Null
            $source = Get-FixtureSignature 'postgres'
            pg_dump @connection -Fc -d postgres -f $dump
            createdb @connection --template=template0 restored
            pg_restore @connection --exit-on-error --single-transaction -d restored $dump
            $copy = Get-FixtureSignature 'restored'
            if ($source -cne $copy) {
                Compare-Object ($source -split "`n") ($copy -split "`n") -CaseSensitive | Select-Object -First 8 | Format-List | Out-Host
                throw "Schema, privileges or data mismatch for $name"
            }
            $actor = switch ($name) { 'performance' {3} 'assistant' {2} default {1} }
            $sql = "set role authenticated; set test.actor='00000000-0000-0000-0000-00000000000$actor'; do `$`$ begin $($checks[$name]) end `$`$;"
            psql @connection -X -q -v ON_ERROR_STOP=1 -d restored -c $sql
            Write-Output "PASS $name fixture, backup, schema, grants, data and restored access checks"
        } finally { pg_ctl -D $cluster -m fast -w stop | Out-Null }
    }
} finally {
    $env:PGPASSWORD = $oldPassword
    $env:PGOPTIONS = $oldOptions
    $env:PGSERVICE = $oldService
    $env:PGHOSTADDR = $oldHost
    $target = (Resolve-Path -LiteralPath $run).Path
    if ($target -ne $run -or (Split-Path $target -Parent) -ne $parent -or
        (Split-Path $target -Leaf) -notmatch '^restore-[a-f0-9]{32}$' -or (Get-Item -LiteralPath $target).LinkType -or
        (Get-ChildItem -LiteralPath $target -Filter postmaster.pid -Recurse)) { throw 'Stopped cleanup of unexpected or running cluster' }
    Remove-Item -LiteralPath $target -Recurse -Force
}
