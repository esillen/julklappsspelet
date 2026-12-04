Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies ([System.Drawing.Bitmap].Assembly.Location) -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;

public static class SpriteCleaner
{
    public static void Clean(string input, string output, bool removeWhite)
    {
        using (var source = new Bitmap(input))
        using (var result = new Bitmap(source.Width, source.Height, PixelFormat.Format32bppArgb))
        {
            for (var y = 0; y < source.Height; y++)
            for (var x = 0; x < source.Width; x++)
            {
                var color = source.GetPixel(x, y);
                var max = Math.Max(color.R, Math.Max(color.G, color.B));
                var min = Math.Min(color.R, Math.Min(color.G, color.B));
                var ghostPixel = color.A < 10;
                var paleBackground = removeWhite && color.A < 235 && min > 210 && max - min < 32;
                result.SetPixel(x, y, ghostPixel || paleBackground ? Color.Transparent : color);
            }
            result.Save(output, ImageFormat.Png);
        }
    }
}
'@

$assetDirectory = Join-Path $PSScriptRoot '..\assets'
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'elf-sheet.png'), (Join-Path $assetDirectory 'elf-sheet-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'children-sheet.png'), (Join-Path $assetDirectory 'children-sheet-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'winter-props.png'), (Join-Path $assetDirectory 'winter-props-clean.png'), $true)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'santa-sleigh-sheet.png'), (Join-Path $assetDirectory 'santa-sleigh-sheet-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-run-orange.png'), (Join-Path $assetDirectory 'child-run-orange-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-run-blue.png'), (Join-Path $assetDirectory 'child-run-blue-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-run-purple.png'), (Join-Path $assetDirectory 'child-run-purple-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-run-green.png'), (Join-Path $assetDirectory 'child-run-green-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'winter-environment.png'), (Join-Path $assetDirectory 'winter-environment-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'snow-ground-details.png'), (Join-Path $assetDirectory 'snow-ground-details-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'raid-warning-atlas.png'), (Join-Path $assetDirectory 'raid-warning-atlas-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-throw-away.png'), (Join-Path $assetDirectory 'child-throw-away-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-prep-sw.png'), (Join-Path $assetDirectory 'child-prep-sw-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-prep-se.png'), (Join-Path $assetDirectory 'child-prep-se-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-prep-ne.png'), (Join-Path $assetDirectory 'child-prep-ne-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-prep-nw.png'), (Join-Path $assetDirectory 'child-prep-nw-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-cover-throw-sw.png'), (Join-Path $assetDirectory 'child-cover-throw-sw-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-cover-throw-se.png'), (Join-Path $assetDirectory 'child-cover-throw-se-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-cover-throw-ne.png'), (Join-Path $assetDirectory 'child-cover-throw-ne-clean.png'), $false)
[SpriteCleaner]::Clean((Join-Path $assetDirectory 'child-cover-throw-nw.png'), (Join-Path $assetDirectory 'child-cover-throw-nw-clean.png'), $false)
