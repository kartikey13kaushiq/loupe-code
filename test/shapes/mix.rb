module Loud
  def shout(x)
    x.upcase
  end
end
class Person
  include Loud
  def initialize(name)
    @name = name
  end
  def self.make(n)
    new(n)
  end
  def greet
    shout(@name)
    send(:wave, 1)
  rescue ArgumentError => e
    raise unless e.message
    retry
  ensure
    wave(2)
  end
  def wave(n)
    n
  end
end
