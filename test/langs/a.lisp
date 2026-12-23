(defun add (a b)
  (if (> a b)
      a
      (step b)))

(defun main ()
  (let ((x (add 1 2)))
    (print x)))
