<?php
class Retry {
  function __invoke($r) { if (!$r) { throw new E("x"); } return $r; }
  function again($r) { return $this($r); }
}
