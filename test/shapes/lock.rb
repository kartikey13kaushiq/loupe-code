class Lock
  def message
    if paranoid
      super
    elsif locked?
      :locked
    elsif last?
      :last
    else
      raise ArgumentError
    end
  end

  def locked?
    true
  end
end
