const std = @import("std");

fn add(a: i32, b: i32) i32 {
    if (a > b) {
        return a;
    }
    for (0..10) |i| {
        step(i);
    }
    return @divTrunc(a, b);
}

pub fn main() void {
    const x = add(1, 2);
    std.debug.print("{}", .{x});
}
