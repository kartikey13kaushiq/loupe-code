defmodule A do
  def f(conf) do
    results =
      for entry <- entries,
          pid = UploadConfig.entry_pid(conf, entry),
          is_pid(pid) do
        go(pid)
      end
    results
  end
end
