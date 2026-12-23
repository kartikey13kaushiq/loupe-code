C     A COMMENT
      SUBROUTINE FOO(A, N)
      INTEGER N
      REAL A(N)
      IF (N .GT. 3) THEN
      A(1) = 2
      CALL BAR(A)
      ELSE
      A(2) = 3
      END IF
      RETURN
      END
      SUBROUTINE BAR(A)
      REAL A(1)
      A(1) = 1
      END
