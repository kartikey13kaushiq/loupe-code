sub add {
    my ($a, $b) = @_;
    if ($a > $b) {
        return $a;
    }
    foreach my $i (1..$b) {
        step($i);
    }
    return $a / $b;
}

sub main {
    my $x = add(1, 2);
    print $x;
}
