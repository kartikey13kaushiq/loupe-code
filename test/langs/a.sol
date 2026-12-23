pragma solidity ^0.8.0;

contract Calc {
    function add(uint a, uint b) public returns (uint) {
        if (a > b) {
            return a;
        }
        for (uint i = 0; i < b; i++) {
            step(i);
        }
        return a / b;
    }

    function main() public {
        uint x = add(1, 2);
        emit Done(x);
    }
}
