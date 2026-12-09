# Generates a ~1.2 MB Markdown document for performance checks.
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "sample\stress.md"

$sb = [System.Text.StringBuilder]::new()
[void]$sb.AppendLine("# Stress document")
[void]$sb.AppendLine()
for ($i = 1; $i -le 1200; $i++) {
    [void]$sb.AppendLine("## Section $i")
    [void]$sb.AppendLine()
    [void]$sb.AppendLine("Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. **Bold $i**, *italic*, ``code$i``, [link](https://example.com/$i). Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.")
    [void]$sb.AppendLine()
    if ($i % 3 -eq 0) {
        [void]$sb.AppendLine("| id | name | description | value |")
        [void]$sb.AppendLine("|---|---|---|---|")
        for ($r = 1; $r -le 12; $r++) {
            [void]$sb.AppendLine("| $r | item-$i-$r | Description text for row $r in section $i | $($r * 42) |")
        }
        [void]$sb.AppendLine()
    }
    if ($i % 7 -eq 0) {
        [void]$sb.AppendLine("``````kotlin")
        [void]$sb.AppendLine("fun section$i() {")
        [void]$sb.AppendLine("    val value = `"long line $i `" + `"x`.PadLeft(120, 'y')")
        [void]$sb.AppendLine("    println(value)")
        [void]$sb.AppendLine("}")
        [void]$sb.AppendLine("``````")
        [void]$sb.AppendLine()
    }
    if ($i % 25 -eq 0) {
        [void]$sb.AppendLine("``````mermaid")
        [void]$sb.AppendLine("flowchart TD")
        [void]$sb.AppendLine("    A$i[Start $i] --> B$i{Check}")
        [void]$sb.AppendLine("    B$i -->|yes| C$i[Do work]")
        [void]$sb.AppendLine("    B$i -->|no| D$i[Skip]")
        [void]$sb.AppendLine("``````")
        [void]$sb.AppendLine()
    }
    [void]$sb.AppendLine("- bullet one $i")
    [void]$sb.AppendLine("- bullet two $i")
    [void]$sb.AppendLine()
}

[System.IO.File]::WriteAllText($out, $sb.ToString(), [System.Text.UTF8Encoding]::new($false))
Write-Host ("stress.md: {0:N0} bytes" -f (Get-Item $out).Length)
