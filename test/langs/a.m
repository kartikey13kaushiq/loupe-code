#import <Foundation/Foundation.h>

@implementation Calc
- (int)add:(int)a to:(int)b {
    if (a > b) {
        return a;
    }
    for (int i = 0; i < b; i++) {
        [self step:i];
    }
    return a / b;
}

- (void)main {
    int x = [self add:1 to:2];
    NSLog(@"%d", x);
}
@end
