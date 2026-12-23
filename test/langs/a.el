(defun add (a b)
  "Adds up."
  (if (> a b)
      a
    (step b)))

(defun main ()
  (let ((x (add 1 2)))
    (message "%s" x)))
