<?php
class Boot {
  private int $n;
  public function __construct(int $n) { $this->n = $n; }
  public static function make(): self { return new self(3); }
}
