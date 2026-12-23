fn a(k: Kind) -> i32 {
    match k {
        #[cfg(unix)]
        Kind::A => 1,
        Kind::B(x) if x > 2 => { go(x); 2 }
        _ => 3,
    }
}
fn go(x: i32) {}
