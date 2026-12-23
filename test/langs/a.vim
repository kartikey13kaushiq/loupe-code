function! Add(a, b)
  if a:a > a:b
    return a:a
  endif
  for i in range(a:b)
    call Step(i)
  endfor
  return a:a / a:b
endfunction

function! Main()
  let x = Add(1, 2)
  echo x
endfunction
