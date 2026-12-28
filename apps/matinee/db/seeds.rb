# Four days, one screen. Rotate the running order on each calendar day.
tomorrow = Date.tomorrow
4.times do |offset|
  day = tomorrow + offset
  films = Screening::FILMS.keys.rotate(day.jd % 3)
  [10, 12, 14, 16, 18, 20].each_with_index do |hour, slot|
    show = Screening.find_or_create_by!(starts_at: day.in_time_zone.change(hour: hour, min: 30)) do |s|
      s.film = films[slot % films.size]
      s.price = hour < 17 ? 8 : 12
    end
    next if show.bookings.exists?

    seats = [%w[B3 B4], %w[C1 C2 C3], %w[B6 D2 D3 D4]][slot % 3]
    show.bookings.create!(name: "Ren Lake", email: "ren@example.org",
                          seats: seats, owner: SecureRandom.hex(24)).reserve!
  end
end
