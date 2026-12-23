fn peek_or_eof(r: i32) -> i32 { r }
fn go(k: Option<i32>) -> bool {
    let Some(x) = k else { return false; };
    tri!(peek_or_eof(x));
    true
}
