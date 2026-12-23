function Add-Num {
    param($a, $b)
    if ($a -gt $b) {
        return $a
    }
    foreach ($i in 1..$b) {
        Step $i
    }
    return $a / $b
}

function Main {
    $x = Add-Num 1 2
    Write-Output $x
}
