(define (add a b)
  (if (> a b)
      a
      (step b)))

(define (main)
  (let ((x (add 1 2)))
    (display x)))
