class Booking < ApplicationRecord
  class ScreeningClosed < StandardError; end

  belongs_to :screening
  has_many :admissions, dependent: :delete_all

  normalizes :name, :email, with: ->(value) { value.strip }
  validates :owner, :name, :email, presence: true
  validates :name, length: { maximum: 80 },
                   format: { with: /\p{L}/, message: "must include a letter", allow_blank: true }
  validates :email, length: { maximum: 254 }
  validate :check_email, if: -> { email.present? }
  validate :check_seats

  scope :reserved, -> { where.not(reserved_at: nil) }

  def total = seats.size * screening.price

  # Review is not a hold. Claim the whole party atomically, even when two
  # reviews found the same seats available. The unique index is authoritative.
  def reserve!
    before_showtime do
      update!(reserved_at: Time.current)
      seats.each { |seat| admissions.create!(screening_id: screening_id, seat: seat) }
    end
  end

  def cancel!
    before_showtime { destroy! }
  end

  private

  def before_showtime
    # Rails starts SQLite transactions lazily. The locking reload forces
    # BEGIN IMMEDIATE before we read the clock, even if another writer queues us.
    screening.with_lock do
      raise ScreeningClosed if screening.closed?

      yield
    end
  end

  def check_email
    return if email.match?(URI::MailTo::EMAIL_REGEXP) && email.split("@").last.include?(".") && !email.include?("..")

    errors.add(:email, "needs a full address, like jo@example.org")
  end

  def check_seats
    if !seats.is_a?(Array) || !(1..4).cover?(seats.size)
      errors.add(:base, "Choose between 1 and 4 seats.")
    elsif seats.uniq != seats || (seats - Auditorium::SEATS).any?
      errors.add(:base, "Choose distinct seats from the map.")
    end
  end
end
