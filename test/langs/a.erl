-module(a).
-export([add/2, main/0]).

add(A, B) when A > B ->
    A;
add(A, B) ->
    case A of
        0 -> B;
        _ -> step(A)
    end.

main() ->
    X = add(1, 2),
    io:format("~p", [X]).
