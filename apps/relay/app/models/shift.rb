class Shift < ApplicationRecord
  belongs_to :staffer
  has_many :offers, dependent: :restrict_with_exception
  has_one :open_offer, -> { where(status: "open") }, class_name: "Offer"
  has_one :claimed_offer, -> { where(status: "claimed").order(closed_at: :desc, id: :desc) }, class_name: "Offer"

  scope :chronological, -> { order(:starts_at, :id) }
  scope :during, ->(range) { where("starts_at < ? AND ends_at > ?", range.end, range.begin) }

  def upcoming?
    starts_at > StationClock.now
  end

  def conflict_for(staffer)
    staffer.shifts.during(starts_at...ends_at).where.not(id: id).chronological.first
  end
end
