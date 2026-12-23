<?php
function go($id, $db) {
  system("ls " . $_GET['d']);
  $r = $db->query("SELECT * FROM users WHERE id=$id");
  echo $_GET['name'];
  return $r;
}
