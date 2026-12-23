proc ::csv::Split {alternate line {delChar \"}} {
    if {$alternate} {
	# don't "quote
	return 1
    }
    set x [foo $line]
}
proc b {} { return 2 }
