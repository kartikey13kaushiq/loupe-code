(defun a (x)
  (with-foo-incremented (*acceptor*)
     (process-request (b x) :k 1)))
(defmethod p ((acceptor acceptor) socket)
  (unwind-protect
    (loop
      (let ((q 1))
       (when q (process-request q))))
   (finish)))
