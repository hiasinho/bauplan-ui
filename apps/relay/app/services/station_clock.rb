# A fixed demonstration broadcast day, in the station's local time zone.
module StationClock
  def self.now
    Time.zone.local(2026, 12, 29, 10, 20)
  end

  def self.today
    now.to_date
  end
end
