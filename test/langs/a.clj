(ns calc)

(defn add [a b]
  (if (> a b)
    a
    (step b)))

(defn main []
  (let [x (add 1 2)]
    (println x)))
