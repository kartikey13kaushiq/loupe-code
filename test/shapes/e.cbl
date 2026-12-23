       IDENTIFICATION DIVISION.
       PROGRAM-ID. T.
       PROCEDURE DIVISION.
       MAIN-PARA.
           EVALUATE WS-X
           WHEN 1
              PERFORM ONE-PARA
           WHEN OTHER
              DISPLAY "X"
           END-EVALUATE.
           PERFORM ONE-PARA UNTIL WS-X > 3.
           STOP RUN.
       ONE-PARA.
           ADD 1 TO WS-X.
