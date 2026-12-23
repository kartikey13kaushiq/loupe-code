module calc
contains
  function add(a, b) result(r)
    integer :: a, b, r
    if (a > b) then
      r = a
      return
    end if
    do i = 1, b
      call step(i)
    end do
    r = a / b
  end function add

  subroutine main()
    integer :: x
    x = add(1, 2)
    print *, x
  end subroutine main
end module calc
