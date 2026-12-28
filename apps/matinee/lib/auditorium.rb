module Auditorium
  SEATS = ("A".."D").flat_map { |row| (1..6).map { |number| "#{row}#{number}" } }.freeze
end
