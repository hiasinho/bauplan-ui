require_relative "../../lib/auditorium"

class Screening < ApplicationRecord
  FILMS = {
    "tide" => {
      title: "Signal at Low Tide", genre: "Mystery", minutes: 91,
      synopsis: "A radio operator hears her own voice from a lighthouse that vanished in 1962."
    },
    "fig" => {
      title: "A Fig in Winter", genre: "Comedy", minutes: 82,
      synopsis: "Two sisters inherit a seaside orchard, a runaway goat and exactly one ripe fig."
    },
    "bus" => {
      title: "The Night Bus to Elsewhere", genre: "Fantasy", minutes: 96,
      synopsis: "Every midnight, a city bus makes one extra stop in a passenger’s forgotten dream."
    }
  }.freeze

  has_many :admissions
  has_many :bookings
  scope :upcoming, -> { where(starts_at: Time.current..).order(:starts_at) }

  def feature = FILMS.fetch(film)
  def title = feature[:title]
  def showtime = starts_at.strftime("%-I:%M %p")
  def date_label = starts_at.strftime("%A, %B %-d")
  def schedule = "#{date_label} · #{showtime} ET"
  def closed? = starts_at <= Time.current
  def occupied = admissions.map(&:seat)
  def full? = occupied.size == Auditorium::SEATS.size
end
