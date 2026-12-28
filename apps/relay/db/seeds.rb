nina, omar, jules = [
  ["nina", "Nina Santos", "Host & producer"],
  ["omar", "Omar Reed", "Music host"],
  ["jules", "Jules Park", "Host & studio tech"]
].map do |slug, name, role|
  Staffer.find_or_create_by!(slug: slug) { |staffer| staffer.assign_attributes(name:, role:) }
end

def station_shift(slug, day, start_minute, end_minute, programme, format, staffer, broadcast: true)
  midnight = Time.zone.local(2026, 12, day)
  Shift.find_or_create_by!(slug:) do |shift|
    shift.assign_attributes(programme:, format:, staffer:, broadcast:,
      studio: broadcast ? "Studio A" : "Studio B",
      starts_at: midnight + start_minute.minutes, ends_at: midnight + end_minute.minutes)
  end
end

station_shift("monday-street", 28, 480, 540, "Sidewalk Almanac", "Neighborhood stories", nina)
station_shift("monday-tape", 28, 600, 660, "Tape Loop", "Found sound", jules)
station_shift("tuesday-dawn", 29, 420, 540, "First Light Frequency", "Daybreak radio", nina)
station_shift("tuesday-river", 29, 540, 660, "River Static", "Soul & field recordings", omar)
station_shift("tuesday-late", 29, 660, 720, "Kitchen Table Dispatch", "Local news", jules)
station_shift("tuesday-market", 29, 840, 960, "After the Market", "Local music & conversations", nina)
station_shift("tuesday-night", 29, 1110, 1200, "Porchlight Requests", "Listener dedications", jules)
station_shift("wednesday-prep", 30, 1020, 1110, "Youth Radio Soundcheck", "Off-air studio duty", nina, broadcast: false)
long = station_shift("wednesday-open", 30, 1080, 1200, "The Long Way Home: Dispatches from the Last Bus on the South Loop", "After-hours stories", omar)
lunch = station_shift("thursday-open", 31, 720, 840, "Lunch on the Dial", "Live music & station news", jules)
station_shift("thursday-quiet", 31, 840, 900, "The Quiet Hour", "Ambient & spoken word", nina)
contest = Shift.find_or_create_by!(slug: "friday-open") do |shift|
  shift.assign_attributes(programme: "Midnight Library", format: "Poetry & records", staffer: omar,
    studio: "Studio A", starts_at: Time.zone.local(2027, 1, 1, 19), ends_at: Time.zone.local(2027, 1, 1, 21))
end

[
  [long, omar, "The final segment is a fifteen-minute interview with a night bus driver. The printed cue sheet is in the violet binder beside the desk. Please leave the last two minutes clear for the station ID and weather."],
  [lunch, jules, "The live duo arrives at 11:40. Check the two vocal mics before opening. The running order is in the Studio A binder."],
  [contest, omar, "Poems are filed by running order in the blue folder. Keep the final track low under the credits."]
].each do |shift, host, note|
  # Rerunning setup must never reopen a closed offer or undo an assignment.
  next if shift.offers.exists? || shift.staffer_id != host.id

  shift.offers.create!(offered_by: host, note:)
end
